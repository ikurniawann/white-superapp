"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { fail, isProviderError, ok, type ActionResult } from "@/lib/action-result";
import { withClientMode } from "@/lib/client-mode";
import { clientApprovers, notify } from "@/lib/notify";
import { aiStudio, isAiStudioConfigured } from "@/lib/providers/ai-studio";
import { getBrandContext } from "@/features/brand/context";
import {
  AD_PLATFORMS,
  OBJECTIVES,
  PLACEMENTS,
  canApproveDraft,
  canEditDraft,
  canSubmitDraft,
  dateFromKey,
  dateKeyOf,
  isDateKey,
  mergeSuggestion,
  parseAudience,
  parseCreatives,
  parsePlacements,
  scheduleDays,
  statusAfterSave,
  todayKey,
  type AdPlatformKey,
  type Audience,
  type Creative,
  type DraftInput,
  type DraftStatus,
  type Placement,
} from "./lib";
import {
  adSetDailyBudgets,
  adSetsFromDraft,
  normalizeShares,
  variantsForStorage,
  type AdSetVariant,
} from "./adsets";
import { allDraftIssues, applyUtm, preflightBlockers, preflightChecklist } from "./preflight";
import { applyFullSuggestion, briefDays } from "./brief";
import { forecastResults } from "./forecast";
import { getForecastHistory } from "./queries";
import { submitDraftToMeta, submitDraftToPlatform } from "./submit";
import { audienceSchema, creativeSchema, requireManager, type Access } from "./access";
import { c } from "./strings";

// ── helpers ──────────────────────────────────────────────────

async function loadOwned(id: string) {
  if (!id || typeof id !== "string") return null;
  const row = await db.campaignDraft.findUnique({ where: { id } });
  if (!row) return null;
  const access = await requireManager(row.clientId);
  return access ? { row, access } : null;
}

function revalidate(slug: string, id?: string) {
  const base = `/clients/${slug}/ads/campaigns`;
  revalidatePath(base);
  if (id) revalidatePath(`${base}/${id}`);
}

async function currencyFor(clientId: string, adAccountId: string | null, fallback: string) {
  if (!adAccountId) return fallback;
  const a = await db.adAccount.findFirst({
    where: { id: adAccountId, clientId },
    select: { currency: true },
  });
  return a?.currency ?? fallback;
}

/** JSON with sorted object keys: Postgres jsonb does not keep key order, so plain JSON.stringify would always differ. */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

const issueText = (issues: { message: string }[]) =>
  Array.from(new Set(issues.map((i) => i.message))).join(" ");
const draftHref = (slug: string, id: string) => `/clients/${slug}/ads/campaigns/${id}`;

// ── schemas ──────────────────────────────────────────────────

const adSetSchema = z.object({
  name: z.string().trim().max(160),
  audience: audienceSchema,
  budgetShare: z.number().finite().min(0).max(1),
  creatives: z.array(creativeSchema).length(3),
});

const draftSchema = z.object({
  clientId: z.string().min(1),
  id: z.string().min(1).optional(),
  platform: z.enum(AD_PLATFORMS),
  name: z.string().trim().max(160),
  objective: z.enum(OBJECTIVES),
  dailyBudget: z.number().finite().min(0).max(1e12),
  totalBudget: z.number().finite().min(0).max(1e13).nullable(),
  startDate: z.string().refine(isDateKey),
  endDate: z.string().refine(isDateKey).nullable(),
  adAccountId: z.string().min(1).nullable(),
  placements: z.array(z.enum(PLACEMENTS)).max(PLACEMENTS.length),
  adSets: z.array(adSetSchema).min(1).max(3),
  aiNotes: z.string().max(4000),
});
export type SaveDraftInput = z.infer<typeof draftSchema>;

type DraftCtx = {
  requireAdAccount: boolean;
  today: string;
  currency: string;
  namingPattern: string | null;
  websiteUrl: string | null;
};

async function draftContext(
  access: Access,
  adAccountId: string | null,
  platform: AdPlatformKey,
): Promise<DraftCtx> {
  const [accountCount, currency] = await Promise.all([
    db.adAccount.count({ where: { clientId: access.client.id, platform } }),
    currencyFor(access.client.id, adAccountId, access.client.currency),
  ]);
  return {
    requireAdAccount: accountCount > 0,
    today: todayKey(new Date(), access.client.timezone),
    currency,
    namingPattern: access.client.adNamingPattern,
    websiteUrl: access.client.websiteUrl,
  };
}

function checklistFor(
  d: Omit<DraftInput, "currency"> & { platform: AdPlatformKey; adSets: AdSetVariant[] },
  ctx: DraftCtx,
) {
  return preflightChecklist(
    { ...d, currency: ctx.currency, namingPattern: ctx.namingPattern, websiteUrl: ctx.websiteUrl },
    { today: ctx.today, requireAdAccount: ctx.requireAdAccount },
  );
}

/** Draft row → the shape the checklist reads. */
function rowInput(row: {
  platform: AdPlatformKey;
  name: string;
  objective: string;
  dailyBudget: number;
  startDate: Date;
  endDate: Date | null;
  adAccountId: string | null;
  audience: unknown;
  placements: string[];
  creatives: unknown;
  variants: unknown;
}) {
  const audience = parseAudience(row.audience);
  const creatives = parseCreatives(row.creatives);
  return {
    platform: row.platform,
    name: row.name,
    objective: row.objective,
    dailyBudget: row.dailyBudget,
    startDate: dateKeyOf(row.startDate),
    endDate: row.endDate ? dateKeyOf(row.endDate) : null,
    adAccountId: row.adAccountId,
    audience,
    placements: parsePlacements(row.placements),
    creatives,
    adSets: adSetsFromDraft({ name: row.name, audience, creatives, variants: row.variants }),
  };
}

// ── save (create / update) ───────────────────────────────────

export async function saveCampaignDraft(
  raw: SaveDraftInput,
): Promise<ActionResult<{ id: string; status: DraftStatus; created: boolean }>> {
  const parsed = draftSchema.safeParse(raw);
  if (!parsed.success) return fail(c.errors.invalid, "VALIDATION");
  const input = parsed.data;
  const access = await requireManager(input.clientId);
  if (!access) return fail(c.errors.forbidden, "UNAUTHORIZED");

  if (input.adAccountId) {
    const account = await db.adAccount.findFirst({
      where: { id: input.adAccountId, clientId: input.clientId },
      select: { platform: true },
    });
    if (!account) return fail(c.errors.adAccount, "VALIDATION");
    if (account.platform !== input.platform) return fail(c.errors.platformAccount, "VALIDATION");
  }
  const existing = input.id
    ? await db.campaignDraft.findFirst({ where: { id: input.id, clientId: input.clientId } })
    : null;
  if (input.id && !existing) return fail(c.errors.notFound, "NOT_FOUND");
  if (existing && !canEditDraft(existing.status)) return fail(c.errors.locked, "VALIDATION");

  const ctx = await draftContext(access, input.adAccountId, input.platform);
  const shares = normalizeShares(input.adSets.map((a) => a.budgetShare));
  const adSets: AdSetVariant[] = input.adSets.map((a, i) => ({
    ...a,
    budgetShare: shares[i]!,
    creatives: applyUtm(a.creatives, {
      platform: input.platform,
      campaignName: input.name,
      websiteUrl: ctx.websiteUrl,
    }),
  }));
  const placements = input.platform === "META" ? input.placements : [];
  const first = adSets[0]!;
  const checklist = checklistFor(
    { ...input, placements, audience: first.audience, creatives: first.creatives, adSets },
    ctx,
  );
  const complete = preflightBlockers(checklist).length === 0;

  const days = scheduleDays(input.startDate, input.endDate);
  const history = await getForecastHistory(input.clientId);
  const fc = forecastResults({
    history,
    platform: input.platform,
    objective: input.objective,
    dailyBudget: input.dailyBudget,
    days,
    currency: ctx.currency,
    adSetBudgets: adSetDailyBudgets(input.dailyBudget, adSets),
  });
  const budgetPlan = {
    totalBudget: input.totalBudget,
    days,
    shares,
    forecast: fc.results
      ? {
          basis: fc.basis,
          cpr: fc.cpr,
          roas: fc.roas,
          results: fc.results,
          revenue: fc.revenue,
          at: new Date().toISOString(),
        }
      : null,
  };

  const content = {
    platform: input.platform,
    name: input.name,
    objective: input.objective,
    dailyBudget: input.dailyBudget,
    startDate: dateFromKey(input.startDate),
    endDate: input.endDate ? dateFromKey(input.endDate) : null,
    adAccountId: input.adAccountId,
    audience: first.audience,
    placements,
    creatives: first.creatives,
    variants: variantsForStorage(adSets) ?? Prisma.JsonNull,
    aiNotes: input.aiNotes,
  };
  const fingerprint = (r: {
    platform: string;
    name: string;
    objective: string;
    dailyBudget: number;
    startDate: Date;
    endDate: Date | null;
    adAccountId: string | null;
    audience: unknown;
    placements: string[];
    creatives: unknown;
    variants: unknown;
  }) =>
    stableJson([
      r.platform,
      r.name,
      r.objective,
      r.dailyBudget,
      dateKeyOf(r.startDate),
      r.endDate ? dateKeyOf(r.endDate) : null,
      r.adAccountId,
      r.audience,
      r.placements,
      r.creatives,
      r.variants ?? null,
    ]);
  const changed =
    !existing || fingerprint(existing) !== fingerprint({ ...content, variants: variantsForStorage(adSets) });
  const status = statusAfterSave(existing?.status ?? null, complete, changed);
  const clearApproval =
    status !== "APPROVED" && existing?.approvedById ? { approvedById: null, approvedAt: null } : {};

  const data = { ...content, budgetPlan, status, ...clearApproval };
  const row = existing
    ? await db.campaignDraft.update({ where: { id: existing.id }, data })
    : await db.campaignDraft.create({
        data: { ...data, clientId: input.clientId, createdById: access.userId },
      });
  revalidate(access.client.slug, row.id);
  return ok({ id: row.id, status: row.status, created: !existing });
}

// ── mark ready (submit for approval) ─────────────────────────

export async function markCampaignReady(id: string): Promise<ActionResult<{ status: DraftStatus }>> {
  const loaded = await loadOwned(id);
  if (!loaded) return fail(c.errors.notFound, "NOT_FOUND");
  const { row, access } = loaded;
  if (!canEditDraft(row.status)) return fail(c.errors.locked, "VALIDATION");
  if (row.status === "APPROVED" || row.status === "READY") return ok({ status: row.status });
  const input = rowInput(row);
  const ctx = await draftContext(access, row.adAccountId, row.platform);
  const issues = allDraftIssues({ ...input, currency: ctx.currency }, input.adSets, {
    today: ctx.today,
    requireAdAccount: ctx.requireAdAccount,
  });
  if (issues.length) return fail(issueText(issues), "VALIDATION");
  const blockers = preflightBlockers(checklistFor(input, ctx));
  if (blockers.length) return fail(blockers.map((b) => b.detail ?? b.label).join(" "), "VALIDATION");
  await db.campaignDraft.update({
    where: { id: row.id },
    data: { status: "READY", approvedById: null, approvedAt: null },
  });
  await notify(await clientApprovers(row.clientId, access.userId), {
    type: "CAMPAIGN_REVIEW",
    title: c.notif.review(row.name),
    href: draftHref(access.client.slug, row.id),
    clientId: row.clientId,
  });
  revalidate(access.client.slug, row.id);
  return ok({ status: "READY" });
}

// ── approve ──────────────────────────────────────────────────

export async function approveCampaignDraft(
  id: string,
): Promise<ActionResult<{ status: DraftStatus; approvedAt: string }>> {
  const loaded = await loadOwned(id);
  if (!loaded) return fail(c.errors.notFound, "NOT_FOUND");
  const { row, access } = loaded;
  const isCreator = row.createdById === access.userId;
  if (row.status !== "READY") return fail(c.errors.notApprovable, "VALIDATION");
  if (!canApproveDraft({ status: row.status, role: access.role, isCreator }))
    return fail(c.errors.selfApprove, "UNAUTHORIZED");
  const approvedAt = new Date();
  // Conditional update: an edit in between (status back to DRAFT) wins.
  const updated = await db.campaignDraft.updateMany({
    where: { id: row.id, status: "READY", updatedAt: row.updatedAt },
    data: { status: "APPROVED", approvedById: access.userId, approvedAt },
  });
  if (!updated.count) return fail(c.errors.notApprovable, "VALIDATION");
  if (row.createdById && !isCreator) {
    await notify([row.createdById], {
      type: "CAMPAIGN_APPROVED",
      title: c.notif.approved(row.name),
      href: draftHref(access.client.slug, row.id),
      clientId: row.clientId,
    });
  }
  revalidate(access.client.slug, row.id);
  return ok({ status: "APPROVED", approvedAt: approvedAt.toISOString() });
}

// ── delete ───────────────────────────────────────────────────

export async function deleteCampaignDraft(id: string): Promise<ActionResult<{ slug: string }>> {
  const loaded = await loadOwned(id);
  if (!loaded) return fail(c.errors.notFound, "NOT_FOUND");
  await db.campaignDraft.delete({ where: { id: loaded.row.id } });
  revalidate(loaded.access.client.slug);
  return ok({ slug: loaded.access.client.slug });
}

// ── AI: fill empty fields of one ad set ──────────────────────

const suggestSchema = z.object({
  clientId: z.string().min(1),
  objective: z.enum(OBJECTIVES),
  brief: z.string().max(1000),
  dailyBudget: z.number().finite().min(0).max(1e12),
  adAccountId: z.string().min(1).nullable(),
  audience: audienceSchema,
  placements: z.array(z.enum(PLACEMENTS)),
  creatives: z.array(creativeSchema).length(3),
});

export type SuggestResult = {
  audience: Audience;
  placements: Placement[];
  creatives: Creative[];
  aiNotes: string;
  mock: boolean;
};

/**
 * Ask the AI studio for audience/placements/3 creatives/notes, then merge into
 * what the user already typed (nothing they wrote is overwritten). Not
 * persisted: the builder marks itself dirty and the user saves.
 */
export async function suggestCampaignWithAi(
  raw: z.infer<typeof suggestSchema>,
): Promise<ActionResult<SuggestResult>> {
  const parsed = suggestSchema.safeParse(raw);
  if (!parsed.success) return fail(c.errors.invalid, "VALIDATION");
  const input = parsed.data;
  const access = await requireManager(input.clientId);
  if (!access) return fail(c.errors.forbidden, "UNAUTHORIZED");
  try {
    return await withClientMode({ id: input.clientId }, async () => {
      const [brand, currency] = await Promise.all([
        getBrandContext(input.clientId),
        currencyFor(input.clientId, input.adAccountId, access.client.currency),
      ]);
      const suggestion = await aiStudio.suggestCampaign({
        brand,
        objective: input.objective,
        offer: input.brief,
        dailyBudget: input.dailyBudget,
        currency,
      });
      const merged = mergeSuggestion(
        { audience: input.audience, placements: input.placements, creatives: input.creatives },
        suggestion,
        input.objective,
      );
      return ok({ ...merged, mock: !isAiStudioConfigured() });
    });
  } catch (e) {
    if (isProviderError(e)) return fail(e.message, e.code);
    console.error("[campaigns] AI suggest failed", e);
    return fail(c.errors.ai);
  }
}

// ── AI: full draft from a brief ──────────────────────────────

const fullSchema = z.object({
  clientId: z.string().min(1),
  adAccountId: z.string().min(1).nullable(),
  brief: z.object({
    offer: z.string().trim().min(1).max(1000),
    audienceNotes: z.string().trim().max(500),
    totalBudget: z.number().finite().positive().max(1e13),
    startDate: z.string().refine(isDateKey),
    endDate: z.union([z.literal(""), z.string().refine(isDateKey)]),
    platform: z.enum(AD_PLATFORMS),
    objective: z.enum(OBJECTIVES).nullable(),
  }),
  current: z.object({
    name: z.string().max(160),
    placements: z.array(z.enum(PLACEMENTS)),
    adSets: z.array(adSetSchema).min(1).max(3),
    aiNotes: z.string().max(4000),
  }),
});

export type FullSuggestResult = ReturnType<typeof applyFullSuggestion> & { mock: boolean };

/** Whole campaign from one brief, merged into what is already typed. Not persisted. */
export async function suggestFullCampaignWithAi(
  raw: z.infer<typeof fullSchema>,
): Promise<ActionResult<FullSuggestResult>> {
  const parsed = fullSchema.safeParse(raw);
  if (!parsed.success) return fail(c.errors.briefInvalid, "VALIDATION");
  const { clientId, adAccountId, brief, current } = parsed.data;
  const access = await requireManager(clientId);
  if (!access) return fail(c.errors.forbidden, "UNAUTHORIZED");
  try {
    return await withClientMode({ id: clientId }, async () => {
      const [brand, currency] = await Promise.all([
        getBrandContext(clientId),
        currencyFor(clientId, adAccountId, access.client.currency),
      ]);
      const suggestion = await aiStudio.suggestFullCampaign({
        brand,
        platform: brief.platform,
        objective: brief.objective,
        offer: brief.offer,
        audienceNotes: brief.audienceNotes,
        totalBudget: brief.totalBudget,
        days: briefDays(brief),
        currency,
      });
      const result = applyFullSuggestion(current, suggestion, {
        brief,
        namingPattern: access.client.adNamingPattern,
        currency,
      });
      return ok({ ...result, mock: !isAiStudioConfigured() });
    });
  } catch (e) {
    if (isProviderError(e)) return fail(e.message, e.code);
    console.error("[campaigns] AI full draft failed", e);
    return fail(c.errors.ai);
  }
}

// ── submit ───────────────────────────────────────────────────

export async function submitCampaignDraft(
  id: string,
): Promise<ActionResult<{ externalId: string; simulated: boolean }>> {
  const loaded = await loadOwned(id);
  if (!loaded) return fail(c.errors.notFound, "NOT_FOUND");
  const { row, access } = loaded;
  if (!canSubmitDraft(row.status)) return fail(c.errors.notReady, "VALIDATION");
  try {
    const result = await withClientMode({ id: row.clientId }, async () =>
      row.platform === "META"
        ? submitDraftToMeta(row, access.client)
        : submitDraftToPlatform(row, access.client),
    );
    // Conditional update: a double click cannot submit twice.
    const updated = await db.campaignDraft.updateMany({
      where: { id: row.id, status: "APPROVED" },
      data: {
        status: "SUBMITTED",
        externalId: result.externalId,
        simulated: result.simulated,
        submittedAt: new Date(),
      },
    });
    if (!updated.count) return fail(c.errors.notReady, "VALIDATION");
    revalidate(access.client.slug, row.id);
    return ok({ externalId: result.externalId, simulated: result.simulated });
  } catch (e) {
    if (isProviderError(e)) return fail(`${c.errors.submit} ${e.message}`, e.code);
    console.error("[campaigns] submit failed", e);
    return fail(c.errors.submit);
  }
}
