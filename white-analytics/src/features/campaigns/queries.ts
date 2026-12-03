import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { LEAF_INSIGHT_WHERE } from "@/features/ads/leaf";
import type { CampaignDraft } from "@/generated/prisma/client";
import { costPerResult, roas } from "@/lib/metrics/ads";
import {
  dateKeyOf,
  parseAudience,
  parseCreatives,
  parsePlacements,
  type AdPlatformKey,
  type Audience,
  type Creative,
  type DraftStatus,
  type Placement,
} from "./lib";
import { adSetsFromDraft, type AdSetVariant } from "./adsets";
import { FORECAST_WINDOW_DAYS, normalizeObjective, type HistoryRow } from "./forecast";
import { parseTemplatePayload } from "./templates";
import { writerTargetFor } from "./submit";
import { platformGate, type BuilderGate } from "./writers";

export type DraftDTO = {
  id: string;
  platform: AdPlatformKey;
  name: string;
  objective: string;
  dailyBudget: number;
  startDate: string;
  endDate: string | null;
  adAccountId: string | null;
  audience: Audience;
  placements: Placement[];
  creatives: Creative[];
  aiNotes: string;
  status: DraftStatus;
  externalId: string | null;
  simulated: boolean;
  submittedAt: string | null;
  updatedAt: string;
  /** Ad sets (1–3); the first equals the top-level audience/creatives. */
  adSets: AdSetVariant[];
  /** Total budget from the brief (budgetPlan), when one was entered. */
  totalBudget: number | null;
  createdById: string | null;
  approvedById: string | null;
  approvedAt: string | null;
  adCampaignId: string | null;
  templateId: string | null;
};

/** `budgetPlan` JSON: { totalBudget, days, shares, forecast? }. */
export function parseBudgetPlan(json: unknown): { totalBudget: number | null } {
  const o = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const t = o.totalBudget;
  return { totalBudget: typeof t === "number" && Number.isFinite(t) && t > 0 ? t : null };
}

export function toDraftDTO(row: CampaignDraft): DraftDTO {
  const audience = parseAudience(row.audience);
  const creatives = parseCreatives(row.creatives);
  return {
    id: row.id,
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
    aiNotes: row.aiNotes,
    status: row.status,
    externalId: row.externalId,
    simulated: row.simulated,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    adSets: adSetsFromDraft({ name: row.name, audience, creatives, variants: row.variants }),
    totalBudget: parseBudgetPlan(row.budgetPlan).totalBudget,
    createdById: row.createdById,
    approvedById: row.approvedById,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    adCampaignId: row.adCampaignId,
    templateId: row.templateId,
  };
}

export type DraftListRow = {
  id: string;
  platform: AdPlatformKey;
  name: string;
  objective: string;
  dailyBudget: number;
  currency: string;
  startDate: string;
  endDate: string | null;
  status: DraftStatus;
  simulated: boolean;
  creatives: number;
  updatedAt: string;
  submittedAt: string | null;
};

export const listDrafts = cache(async (clientId: string, fallbackCurrency: string): Promise<DraftListRow[]> => {
  const [rows, accounts] = await Promise.all([
    db.campaignDraft.findMany({ where: { clientId }, orderBy: { updatedAt: "desc" }, take: 200 }),
    db.adAccount.findMany({ where: { clientId }, select: { id: true, currency: true } }),
  ]);
  const currencyOf = new Map(accounts.map((a) => [a.id, a.currency]));
  return rows.map((r) => {
    const d = toDraftDTO(r);
    return {
      id: d.id,
      platform: d.platform,
      name: d.name,
      objective: d.objective,
      dailyBudget: d.dailyBudget,
      currency: (d.adAccountId && currencyOf.get(d.adAccountId)) || fallbackCurrency,
      startDate: d.startDate,
      endDate: d.endDate,
      status: d.status,
      simulated: d.simulated,
      creatives: d.adSets.reduce((n, a) => n + a.creatives.filter((cr) => cr.headline.trim() || cr.primaryText.trim()).length, 0),
      updatedAt: d.updatedAt,
      submittedAt: d.submittedAt,
    };
  });
});

export const getDraft = cache(async (clientId: string, id: string): Promise<DraftDTO | null> => {
  const row = await db.campaignDraft.findFirst({ where: { id, clientId } });
  return row ? toDraftDTO(row) : null;
});

export type BuilderAdAccount = { id: string; platform: AdPlatformKey; name: string; externalId: string; currency: string; gate: BuilderGate };
export type BuilderImage = { id: string; url: string; thumbnailUrl: string | null; filename: string; altText: string | null };
export type BuilderBrand = { clientName: string; primaryColor: string; secondaryColor: string; logoUrl: string | null };

/**
 * Everything the builder needs besides the draft. Must run inside
 * `withClientMode` so the per-account gate sees the right demo flag.
 */
export const getBuilderContext = cache(async (clientId: string) => {
  const [accounts, images, client, history] = await Promise.all([
    db.adAccount.findMany({
      where: { clientId },
      orderBy: { name: "asc" },
      select: { id: true, platform: true, name: true, externalId: true, currency: true },
    }),
    db.mediaAsset.findMany({
      where: { clientId, kind: "IMAGE" },
      orderBy: { createdAt: "desc" },
      take: 60,
      select: { id: true, url: true, thumbnailUrl: true, filename: true, altText: true },
    }),
    db.client.findUniqueOrThrow({
      where: { id: clientId },
      select: {
        name: true,
        websiteUrl: true,
        adNamingPattern: true,
        brandKit: { select: { primaryColor: true, secondaryColor: true, logoUrl: true } },
      },
    }),
    getForecastHistory(clientId),
  ]);
  const adAccounts: BuilderAdAccount[] = await Promise.all(
    accounts.map(async (a) => ({
      ...a,
      gate: a.platform === "META" ? (await writerTargetFor(clientId, a.id)).gate : platformGate(),
    })),
  );
  const noAccountGate: BuilderGate = (await writerTargetFor(clientId, null)).gate;
  const brand: BuilderBrand = {
    clientName: client.name,
    primaryColor: client.brandKit?.primaryColor ?? "#2b2265",
    secondaryColor: client.brandKit?.secondaryColor ?? "#fbeaf2",
    logoUrl: client.brandKit?.logoUrl ?? null,
  };
  return {
    adAccounts,
    images: images as BuilderImage[],
    brand,
    noAccountGate,
    history,
    namingPattern: client.adNamingPattern,
    websiteUrl: client.websiteUrl,
  };
});

// ── forecast history ─────────────────────────────────────────

/**
 * 90-day totals per platform + normalised objective for the forecast. Leaf rows
 * only (LEAF_INSIGHT_WHERE), so Shopee and TikTok GMV Max campaign rows count
 * without double counting Meta.
 */
export const getForecastHistory = cache(async (clientId: string): Promise<HistoryRow[]> => {
  const since = new Date(Date.now() - FORECAST_WINDOW_DAYS * 86_400_000);
  const rows = await db.adDailyInsight.groupBy({
    by: ["campaignId", "date"],
    where: {
      adAccount: { clientId },
      date: { gte: since },
      campaignId: { not: null },
      AND: [LEAF_INSIGHT_WHERE],
    },
    _sum: { spend: true, results: true, purchaseValue: true },
  });
  if (!rows.length) return [];
  const ids = Array.from(new Set(rows.map((r) => r.campaignId!)));
  const campaigns = await db.adCampaign.findMany({
    where: { id: { in: ids } },
    select: { id: true, objective: true, adAccount: { select: { platform: true } } },
  });
  const meta = new Map(campaigns.map((c) => [c.id, { platform: c.adAccount.platform as string, objective: normalizeObjective(c.objective, c.adAccount.platform) }]));
  const acc = new Map<string, HistoryRow & { dates: Set<string> }>();
  for (const r of rows) {
    const m = meta.get(r.campaignId!);
    if (!m) continue;
    const key = `${m.platform}|${m.objective ?? "-"}`;
    const cur = acc.get(key) ?? { platform: m.platform, objective: m.objective, spend: 0, results: 0, purchaseValue: 0, activeDays: 0, dates: new Set<string>() };
    const spend = r._sum.spend ?? 0;
    cur.spend += spend;
    cur.results += r._sum.results ?? 0;
    cur.purchaseValue += r._sum.purchaseValue ?? 0;
    if (spend > 0) cur.dates.add(dateKeyOf(r.date));
    acc.set(key, cur);
  }
  return Array.from(acc.values()).map(({ dates, ...h }) => ({ ...h, activeDays: dates.size }));
});

// ── templates ────────────────────────────────────────────────

export type TemplateRow = { id: string; name: string; platform: AdPlatformKey; objective: string; adSets: number; updatedAt: string };

export const listTemplates = cache(async (clientId: string): Promise<TemplateRow[]> => {
  const rows = await db.campaignTemplate.findMany({ where: { clientId }, orderBy: { updatedAt: "desc" }, take: 100 });
  return rows.map((r) => {
    const p = parseTemplatePayload(r.payload);
    return { id: r.id, name: r.name, platform: r.platform, objective: p.objective, adSets: p.adSets?.length ?? 1, updatedAt: r.updatedAt.toISOString() };
  });
});

// ── approval + performance ───────────────────────────────────

export const getUserName = cache(async (id: string | null): Promise<string | null> => {
  if (!id) return null;
  const u = await db.user.findUnique({ where: { id }, select: { name: true, email: true } });
  return u ? u.name || u.email : null;
});

export type DraftPerformance = {
  campaignName: string;
  status: string;
  spend: number;
  results: number;
  cpr: number;
  roas: number | null;
  impressions: number;
  linkClicks: number;
  firstDate: string | null;
  currency: string;
};

/** Lifetime totals of the linked `AdCampaign` (ad-level rows; campaign rows for Shopee). */
export const getDraftPerformance = cache(async (clientId: string, adCampaignId: string | null): Promise<DraftPerformance | null> => {
  if (!adCampaignId) return null;
  const campaign = await db.adCampaign.findFirst({
    where: { id: adCampaignId, adAccount: { clientId } },
    select: { name: true, status: true, adAccount: { select: { platform: true, currency: true } } },
  });
  if (!campaign) return null;
  const agg = await db.adDailyInsight.aggregate({
    where: { campaignId: adCampaignId, AND: [LEAF_INSIGHT_WHERE] },
    _sum: { spend: true, results: true, purchaseValue: true, impressions: true, linkClicks: true },
    _min: { date: true },
  });
  const spend = agg._sum.spend ?? 0;
  const results = agg._sum.results ?? 0;
  return {
    campaignName: campaign.name,
    status: campaign.status,
    spend,
    results,
    cpr: costPerResult(spend, results),
    roas: roas(agg._sum.purchaseValue, spend),
    impressions: agg._sum.impressions ?? 0,
    linkClicks: agg._sum.linkClicks ?? 0,
    firstDate: agg._min.date ? dateKeyOf(agg._min.date) : null,
    currency: campaign.adAccount.currency,
  };
});
