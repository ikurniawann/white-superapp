"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import {
  AD_PLATFORMS,
  OBJECTIVES,
  PLACEMENTS,
  dateFromKey,
  dateKeyOf,
  isDateKey,
  parseAudience,
  parseCreatives,
  todayKey,
} from "./lib";
import { adSetsFromDraft, normalizeShares } from "./adsets";
import {
  TEMPLATE_NAME_MAX,
  applyTemplatePayload,
  parseTemplatePayload,
  toTemplatePayload,
} from "./templates";
import { exportCampaignCsv, toPlatformDraft } from "./writers";
import { audienceSchema, creativeSchema, requireManager } from "./access";
import { c } from "./strings";

const listPath = (slug: string) => `/clients/${slug}/ads/campaigns`;

const templateSchema = z.object({
  clientId: z.string().min(1),
  name: z.string().trim().min(1).max(TEMPLATE_NAME_MAX),
  draft: z.object({
    platform: z.enum(AD_PLATFORMS),
    objective: z.enum(OBJECTIVES),
    dailyBudget: z.number().finite().min(0).max(1e12),
    startDate: z.string().refine(isDateKey),
    endDate: z.string().refine(isDateKey).nullable(),
    placements: z.array(z.enum(PLACEMENTS)),
    adSets: z
      .array(
        z.object({
          name: z.string().max(160),
          audience: audienceSchema,
          budgetShare: z.number().min(0).max(1),
          creatives: z.array(creativeSchema).length(3),
        }),
      )
      .min(1)
      .max(3),
    aiNotes: z.string().max(4000),
  }),
});

/** Save the builder's current setup as a template (unsaved edits included). */
export async function saveCampaignTemplate(
  raw: z.infer<typeof templateSchema>,
): Promise<ActionResult<{ id: string }>> {
  const parsed = templateSchema.safeParse(raw);
  if (!parsed.success) return fail(c.errors.invalid, "VALIDATION");
  const { clientId, name, draft } = parsed.data;
  const access = await requireManager(clientId);
  if (!access) return fail(c.errors.forbidden, "UNAUTHORIZED");
  const shares = normalizeShares(draft.adSets.map((a) => a.budgetShare));
  const adSets = draft.adSets.map((a, i) => ({ ...a, budgetShare: shares[i]! }));
  const payload = toTemplatePayload({
    ...draft,
    audience: adSets[0]!.audience,
    creatives: adSets[0]!.creatives,
    adSets,
  });
  const row = await db.campaignTemplate.create({
    data: {
      clientId,
      name,
      platform: draft.platform,
      payload: payload as unknown as Prisma.InputJsonValue,
      createdById: access.userId,
    },
  });
  revalidatePath(listPath(access.client.slug));
  return ok({ id: row.id });
}

async function loadTemplate(id: string) {
  if (!id || typeof id !== "string") return null;
  const row = await db.campaignTemplate.findUnique({ where: { id } });
  if (!row) return null;
  const access = await requireManager(row.clientId);
  return access ? { row, access } : null;
}

export async function deleteCampaignTemplate(id: string): Promise<ActionResult<null>> {
  const loaded = await loadTemplate(id);
  if (!loaded) return fail(c.errors.templateNotFound, "NOT_FOUND");
  await db.campaignTemplate.delete({ where: { id: loaded.row.id } });
  revalidatePath(listPath(loaded.access.client.slug));
  return ok(null);
}

/** New DRAFT from a template, starting today with the template's duration. */
export async function createDraftFromTemplate(
  id: string,
): Promise<ActionResult<{ id: string; slug: string }>> {
  const loaded = await loadTemplate(id);
  if (!loaded) return fail(c.errors.templateNotFound, "NOT_FOUND");
  const { row, access } = loaded;
  const today = todayKey(new Date(), access.client.timezone);
  const d = applyTemplatePayload(parseTemplatePayload(row.payload), { today, name: row.name });
  const draft = await db.campaignDraft.create({
    data: {
      clientId: access.client.id,
      platform: d.platform,
      name: d.name,
      objective: d.objective,
      dailyBudget: d.dailyBudget,
      startDate: dateFromKey(d.startDate),
      endDate: d.endDate ? dateFromKey(d.endDate) : null,
      audience: d.audience,
      placements: d.placements,
      creatives: d.creatives,
      variants: d.variants ?? Prisma.JsonNull,
      aiNotes: d.aiNotes,
      templateId: row.id,
      status: "DRAFT",
      createdById: access.userId,
    },
  });
  revalidatePath(listPath(access.client.slug));
  return ok({ id: draft.id, slug: access.client.slug });
}

/** Bulk-upload CSV for the saved draft's platform (Google Ads Editor, TikTok bulk, Shopee, Meta). */
export async function exportCampaignCsvAction(
  id: string,
): Promise<ActionResult<{ filename: string; content: string }>> {
  if (!id || typeof id !== "string") return fail(c.errors.notFound, "NOT_FOUND");
  const row = await db.campaignDraft.findUnique({ where: { id } });
  if (!row) return fail(c.errors.notFound, "NOT_FOUND");
  const access = await requireManager(row.clientId);
  if (!access) return fail(c.errors.forbidden, "UNAUTHORIZED");
  const account = row.adAccountId
    ? await db.adAccount.findFirst({
        where: { id: row.adAccountId, clientId: row.clientId },
        select: { currency: true },
      })
    : null;
  const audience = parseAudience(row.audience);
  const creatives = parseCreatives(row.creatives);
  const draft = toPlatformDraft({
    id: row.id,
    platform: row.platform,
    name: row.name,
    objective: row.objective,
    dailyBudget: row.dailyBudget,
    currency: account?.currency ?? access.client.currency,
    startDate: dateKeyOf(row.startDate),
    endDate: row.endDate ? dateKeyOf(row.endDate) : null,
    placements: row.placements,
    adSets: adSetsFromDraft({ name: row.name, audience, creatives, variants: row.variants }),
    websiteUrl: access.client.websiteUrl,
  });
  return ok(exportCampaignCsv(draft));
}
