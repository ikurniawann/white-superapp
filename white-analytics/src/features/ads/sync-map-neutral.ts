/**
 * Pure mappers from the platform-neutral ads contract (Google Ads, TikTok Ads,
 * Shopee Ads) to AdCampaign / AdDailyInsight rows. Tested in
 * tests/ads-sync-mapping.test.ts. Meta keeps its own mapper (sync-map.ts).
 *
 * Insight rows land at the deepest level the platform reported for that
 * campaign and day: ad rows when there are any, otherwise ad group rows,
 * otherwise one campaign row (Shopee, TikTok GMV Max). Readers count every
 * non-Meta row with a campaign as a leaf (see `LEAF_INSIGHT_WHERE`), so this
 * one-level-per-campaign-day rule is what keeps totals from double counting.
 */
import type { AdsCampaign, AdsInsightRow } from "@/lib/providers/ads-platform/types";
import { GMV_MAX_OBJECTIVE } from "./channels";

export type NeutralCampaignData = {
  name: string;
  objective: string;
  status: string;
  dailyBudget: number | null;
  startTime: Date | null;
};

/**
 * AdCampaign fields for a neutral campaign. GMV Max has no column of its own,
 * so it is stored as the objective; readers use it to label value as GMV.
 */
export function mapNeutralCampaign(c: AdsCampaign): NeutralCampaignData {
  const start = c.startTime ? new Date(c.startTime) : null;
  return {
    name: c.name,
    objective: c.subtype === GMV_MAX_OBJECTIVE ? GMV_MAX_OBJECTIVE : c.objective || "UNKNOWN",
    status: c.status,
    dailyBudget: c.dailyBudget,
    startTime: start && !Number.isNaN(start.getTime()) ? start : null,
  };
}

export type NeutralDailyAgg = {
  date: string;
  campaignExternalId: string;
  adGroupExternalId: string | null;
  adExternalId: string | null;
  spend: number;
  impressions: number;
  /** 0 when the platform does not report reach */
  reach: number;
  clicks: number;
  linkClicks: number;
  results: number;
  resultType: string | null;
  purchaseValue: number | null;
};

const levelOf = (r: AdsInsightRow): number => (r.adId ? 2 : r.adGroupId ? 1 : 0);

/**
 * Neutral insight rows → one aggregate per (date, campaign, ad group, ad),
 * keeping only the deepest level per campaign and day. Rows without a
 * campaign (account totals) and malformed dates are dropped.
 */
export function aggregateNeutralInsights(rows: readonly AdsInsightRow[]): NeutralDailyAgg[] {
  const deepest = new Map<string, number>();
  for (const r of rows) {
    if (!r.campaignId || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    const k = `${r.date}|${r.campaignId}`;
    deepest.set(k, Math.max(deepest.get(k) ?? 0, levelOf(r)));
  }
  const by = new Map<string, NeutralDailyAgg>();
  for (const r of rows) {
    if (!r.campaignId || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    const level = levelOf(r);
    if (level !== deepest.get(`${r.date}|${r.campaignId}`)) continue;
    const adGroup = level >= 1 ? r.adGroupId : null;
    const ad = level === 2 ? r.adId : null;
    const key = `${r.date}|${r.campaignId}|${adGroup}|${ad}`;
    const acc = by.get(key) ?? {
      date: r.date,
      campaignExternalId: r.campaignId,
      adGroupExternalId: adGroup,
      adExternalId: ad,
      spend: 0,
      impressions: 0,
      reach: 0,
      clicks: 0,
      linkClicks: 0,
      results: 0,
      resultType: null,
      purchaseValue: null,
    };
    acc.spend += r.spend;
    acc.impressions += r.impressions;
    acc.reach += r.reach ?? 0;
    acc.clicks += r.clicks;
    acc.linkClicks += r.linkClicks;
    acc.results += r.results;
    if (r.resultType) acc.resultType = r.resultType;
    if (r.purchaseValue != null) acc.purchaseValue = (acc.purchaseValue ?? 0) + r.purchaseValue;
    by.set(key, acc);
  }
  return [...by.values()];
}

export type InsightDbIds = {
  campaigns: ReadonlyMap<string, string>;
  adSets: ReadonlyMap<string, string>;
  ads: ReadonlyMap<string, string>;
};

export type InsightCreateRow = {
  adAccountId: string;
  date: string;
  campaignId: string;
  adSetId: string | null;
  adId: string | null;
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  linkClicks: number;
  results: number;
  resultType: string | null;
  purchaseValue: number | null;
};

/**
 * Aggregates → AdDailyInsight rows with DB ids. A row whose campaign is
 * unknown is dropped; an ad group or ad that was not stored falls back to the
 * level above, so its spend is never lost.
 */
export function toInsightRows(
  adAccountId: string,
  aggs: readonly NeutralDailyAgg[],
  ids: InsightDbIds,
): InsightCreateRow[] {
  const by = new Map<string, InsightCreateRow>();
  for (const a of aggs) {
    const campaignId = ids.campaigns.get(a.campaignExternalId);
    if (!campaignId) continue;
    const adSetId = a.adGroupExternalId ? (ids.adSets.get(a.adGroupExternalId) ?? null) : null;
    const adId = adSetId && a.adExternalId ? (ids.ads.get(a.adExternalId) ?? null) : null;
    const key = `${a.date}|${campaignId}|${adSetId}|${adId}`;
    const row = by.get(key);
    if (!row) {
      by.set(key, {
        adAccountId,
        date: a.date,
        campaignId,
        adSetId,
        adId,
        spend: a.spend,
        impressions: a.impressions,
        reach: a.reach,
        clicks: a.clicks,
        linkClicks: a.linkClicks,
        results: a.results,
        resultType: a.resultType,
        purchaseValue: a.purchaseValue,
      });
      continue;
    }
    row.spend += a.spend;
    row.impressions += a.impressions;
    row.reach += a.reach;
    row.clicks += a.clicks;
    row.linkClicks += a.linkClicks;
    row.results += a.results;
    row.resultType = row.resultType ?? a.resultType;
    if (a.purchaseValue != null) row.purchaseValue = (row.purchaseValue ?? 0) + a.purchaseValue;
  }
  return [...by.values()];
}
