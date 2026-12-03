/**
 * Writer for the platform-neutral ads channels (Google Ads, TikTok Ads, Shopee
 * Ads): adapter → AdCampaign / AdSet / Ad / AdDailyInsight. Shared by the sync
 * (`features/ads/sync.ts`) and the seed, so seeded demo data is exactly what a
 * sync with the mock adapter would write.
 *
 * No `server-only` and the Prisma client is passed in, so `prisma/seed.ts`
 * (plain tsx) can call it. Insight rows of the window are replaced on each run:
 * idempotent, and a campaign that moved from campaign-level to ad-level
 * reporting never leaves stale rows behind.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import type { AdPlatform, AdsPlatformAdapter } from "@/lib/providers/ads-platform/types";
import { mockGoogleAds } from "@/lib/providers/google-ads/mock";
import { mockShopeeAds } from "@/lib/providers/shopee-ads/mock";
import { mockTikTokAds } from "@/lib/providers/tiktok-ads/mock";
import { aggregateNeutralInsights, mapNeutralCampaign, toInsightRows } from "./sync-map-neutral";

/** Deterministic mock per neutral channel (Meta has its own pipeline). */
export const NEUTRAL_MOCK_ADAPTERS: Record<Exclude<AdPlatform, "META">, AdsPlatformAdapter> = {
  GOOGLE: mockGoogleAds,
  TIKTOK: mockTikTokAds,
  SHOPEE: mockShopeeAds,
};

export type NeutralWriteResult = {
  campaigns: number;
  adSets: number;
  ads: number;
  days: number;
  rows: number;
};

type Db = Pick<PrismaClient, "adCampaign" | "adSet" | "ad" | "adDailyInsight" | "adAccount" | "$transaction">;

const isoDate = (d: string) => new Date(`${d}T00:00:00.000Z`);

export async function writeNeutralAdsData(
  db: Db,
  account: { id: string; externalId: string },
  adapter: AdsPlatformAdapter,
  window: { since: string; until: string },
): Promise<NeutralWriteResult> {
  const accountId = account.externalId;
  const [campaigns, adGroups, ads, insights] = await Promise.all([
    adapter.listCampaigns(accountId),
    adapter.deepestLevel === "campaign" ? Promise.resolve([]) : adapter.listAdGroups(accountId),
    adapter.deepestLevel === "ad" ? adapter.listAds(accountId) : Promise.resolve([]),
    adapter.getInsights(accountId, { ...window, level: adapter.deepestLevel }),
  ]);

  // ── hierarchy ──
  const campaignIds = new Map<string, string>();
  for (const c of campaigns) {
    const data = mapNeutralCampaign(c);
    const row = await db.adCampaign.upsert({
      where: { adAccountId_externalId: { adAccountId: account.id, externalId: c.id } },
      create: { adAccountId: account.id, externalId: c.id, ...data },
      update: data,
      select: { id: true },
    });
    campaignIds.set(c.id, row.id);
  }
  const adSetIds = new Map<string, string>();
  for (const g of adGroups) {
    const campaignId = campaignIds.get(g.campaignId);
    if (!campaignId) continue;
    const data = { name: g.name, status: g.status, dailyBudget: g.dailyBudget };
    const row = await db.adSet.upsert({
      where: { campaignId_externalId: { campaignId, externalId: g.id } },
      create: { campaignId, externalId: g.id, ...data },
      update: data,
      select: { id: true },
    });
    adSetIds.set(g.id, row.id);
  }
  const adIds = new Map<string, string>();
  for (const a of ads) {
    const adSetId = adSetIds.get(a.adGroupId);
    if (!adSetId) continue;
    const data = { name: a.name, status: a.status, thumbnailUrl: a.thumbnailUrl };
    const row = await db.ad.upsert({
      where: { adSetId_externalId: { adSetId, externalId: a.id } },
      create: { adSetId, externalId: a.id, ...data },
      update: data,
      select: { id: true },
    });
    adIds.set(a.id, row.id);
  }

  // ── daily insights: replace the window ──
  const rows = toInsightRows(account.id, aggregateNeutralInsights(insights), {
    campaigns: campaignIds,
    adSets: adSetIds,
    ads: adIds,
  });
  const chunks: (typeof rows)[] = [];
  for (let i = 0; i < rows.length; i += 1000) chunks.push(rows.slice(i, i + 1000));
  await db.$transaction([
    db.adDailyInsight.deleteMany({
      where: { adAccountId: account.id, date: { gte: isoDate(window.since), lte: isoDate(window.until) } },
    }),
    ...chunks.map((part) =>
      db.adDailyInsight.createMany({ data: part.map((r) => ({ ...r, date: isoDate(r.date) })) }),
    ),
  ]);

  await db.adAccount.update({ where: { id: account.id }, data: { lastSyncedAt: new Date() } });
  return {
    campaigns: campaigns.length,
    adSets: adSetIds.size,
    ads: adIds.size,
    days: new Set(rows.map((r) => r.date)).size,
    rows: rows.length,
  };
}
