/**
 * Thin wrapper that presents the existing Meta Marketing adapter through the
 * platform-neutral contract. Meta behaviour is unchanged: ad sets become ad
 * groups and the field names are renamed, nothing else.
 */
import type { MetaMarketingAdapter } from "@/lib/providers/meta-marketing/types";
import type { AdsPlatformAdapter, AdsStatus } from "./types";

function status(s: string): AdsStatus {
  return s === "ACTIVE" || s === "PAUSED" || s === "ARCHIVED" ? s : s === "DELETED" ? "ARCHIVED" : "PAUSED";
}

export function wrapMetaMarketing(meta: MetaMarketingAdapter, live: boolean): AdsPlatformAdapter {
  return {
    platform: "META",
    live,
    deepestLevel: "ad",
    async listCampaigns(actId) {
      return (await meta.listCampaigns(actId)).map((c) => ({
        ...c,
        status: status(c.status),
        subtype: null,
      }));
    },
    async listAdGroups(actId) {
      return (await meta.listAdSets(actId)).map((s) => ({
        id: s.id,
        campaignId: s.campaignId,
        name: s.name,
        status: status(s.status),
        dailyBudget: s.dailyBudget,
      }));
    },
    async listAds(actId) {
      return (await meta.listAds(actId)).map((a) => ({
        id: a.id,
        adGroupId: a.adSetId,
        campaignId: a.campaignId,
        name: a.name,
        status: status(a.status),
        thumbnailUrl: a.thumbnailUrl,
      }));
    },
    async getInsights(actId, query) {
      const level = query.level === "adgroup" ? "adset" : (query.level ?? "ad");
      const rows = await meta.getInsights(actId, {
        since: query.since,
        until: query.until,
        level,
        timeIncrement: 1,
      });
      return rows.map((r) => ({
        campaignId: r.campaignId || null,
        adGroupId: r.adSetId || null,
        adId: r.adId || null,
        date: r.date,
        spend: r.spend,
        impressions: r.impressions,
        reach: r.reach,
        clicks: r.clicks,
        linkClicks: r.linkClicks,
        results: r.results,
        resultType: r.resultType,
        purchaseValue: r.purchaseValue,
      }));
    },
  };
}
