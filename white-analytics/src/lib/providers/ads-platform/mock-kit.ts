/**
 * Shared engine for the deterministic ads mocks (Google Ads, TikTok Ads,
 * Shopee Ads). Same idea as meta-marketing/mock.ts: a seeded PRNG per account
 * id, so the same account always shows the same numbers and nothing touches
 * the network. Each provider supplies a blueprint with its own flavour.
 */
import type { AdPlatform } from "@/generated/prisma/client";
import type {
  AdsAd,
  AdsAdGroup,
  AdsCampaign,
  AdsInsightRow,
  AdsLevel,
  AdsPlatformAdapter,
  AdsStatus,
} from "./types";

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function eachIsoDay(since: string, until: string, max = 400): string[] {
  const out: string[] = [];
  const from = new Date(`${since}T00:00:00Z`);
  const to = new Date(`${until}T00:00:00Z`);
  for (let d = from; d <= to && out.length < max; d = new Date(d.getTime() + 86_400_000)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export type MockCampaignBlueprint = {
  name: string;
  objective: string;
  subtype: string | null;
  status: AdsStatus;
  dailyBudget: number;
  /** what one "result" is on this campaign */
  resultType: string;
  /** cost per result in IDR */
  cpr: number;
  /** click-through rate, percent */
  ctr: number;
  /** cost per 1000 impressions in IDR */
  cpm: number;
  /** revenue per result (purchase value / GMV); 0 = none reported */
  valuePerResult: number;
  /** ad groups with their ads; empty for campaign-only platforms */
  adGroups: { name: string; ads: string[] }[];
};

export type MockBlueprint = {
  platform: AdPlatform;
  deepestLevel: AdsLevel;
  /** numeric id prefix so ids look native (Google 11 digits, TikTok 16+, Shopee 9) */
  idBase: number;
  /** pick 2–4 campaigns for an account from this pool */
  campaigns: readonly MockCampaignBlueprint[];
  /** whether daily reach is reported */
  reportsReach: boolean;
};

type Built = {
  campaigns: (AdsCampaign & { bp: MockCampaignBlueprint })[];
  adGroups: AdsAdGroup[];
  ads: AdsAd[];
};

function build(bp: MockBlueprint, accountId: string): Built {
  const seed = hashString(`${bp.platform}|${accountId}`);
  const count = Math.min(bp.campaigns.length, 2 + (seed % 3)); // 2..4
  const offset = seed % bp.campaigns.length;
  const campaigns: Built["campaigns"] = [];
  const adGroups: AdsAdGroup[] = [];
  const ads: AdsAd[] = [];
  for (let i = 0; i < count; i++) {
    const c = bp.campaigns[(offset + i) % bp.campaigns.length]!;
    const id = String(bp.idBase + (seed % 900_000) * 100 + i * 10);
    campaigns.push({
      id,
      name: c.name,
      objective: c.objective,
      status: c.status,
      dailyBudget: c.dailyBudget,
      startTime: "2026-01-05T00:00:00+0700",
      subtype: c.subtype,
      bp: c,
    });
    for (const [j, g] of c.adGroups.entries()) {
      const gid = `${id}${j + 1}`;
      adGroups.push({ id: gid, campaignId: id, name: g.name, status: c.status, dailyBudget: null });
      for (const [k, adName] of g.ads.entries()) {
        ads.push({
          id: `${gid}${k + 1}`,
          adGroupId: gid,
          campaignId: id,
          name: adName,
          status: c.status,
          thumbnailUrl: null,
        });
      }
    }
  }
  return { campaigns, adGroups, ads };
}

/** Builds a mock adapter from a blueprint. Pure and deterministic. */
export function createMockAdsAdapter(bp: MockBlueprint): AdsPlatformAdapter {
  const clampLevel = (level: AdsLevel | undefined): AdsLevel => {
    const order: AdsLevel[] = ["campaign", "adgroup", "ad"];
    const want = level ?? bp.deepestLevel;
    return order.indexOf(want) > order.indexOf(bp.deepestLevel) ? bp.deepestLevel : want;
  };

  return {
    platform: bp.platform,
    live: false,
    deepestLevel: bp.deepestLevel,
    async listCampaigns(accountId) {
      return build(bp, accountId).campaigns.map((c) => ({
        id: c.id,
        name: c.name,
        objective: c.objective,
        status: c.status,
        dailyBudget: c.dailyBudget,
        startTime: c.startTime,
        subtype: c.subtype,
      }));
    },
    async listAdGroups(accountId) {
      return build(bp, accountId).adGroups;
    },
    async listAds(accountId) {
      return build(bp, accountId).ads;
    },
    async getInsights(accountId, query) {
      const level = clampLevel(query.level);
      const built = build(bp, accountId);
      const rows: AdsInsightRow[] = [];
      for (const day of eachIsoDay(query.since, query.until)) {
        for (const c of built.campaigns) {
          const rnd = mulberry32(hashString(`${bp.platform}|${accountId}|${c.id}|${day}`));
          const paused = c.status !== "ACTIVE";
          const spend = paused ? 0 : Math.round(c.bp.dailyBudget * (0.65 + rnd() * 0.45));
          const impressions = Math.round((spend / (c.bp.cpm * (0.85 + rnd() * 0.3))) * 1000);
          const clicks = Math.round(impressions * (c.bp.ctr / 100) * (0.8 + rnd() * 0.4));
          const results = spend > 0 ? Math.max(0, Math.round(spend / (c.bp.cpr * (0.8 + rnd() * 0.4)))) : 0;
          const value =
            c.bp.valuePerResult > 0 ? Math.round(results * c.bp.valuePerResult * (0.85 + rnd() * 0.3)) : null;
          const reach = bp.reportsReach ? Math.round(impressions / (1.4 + rnd() * 0.8)) : null;
          const total = { spend, impressions, clicks, results, value, reach };

          const parts: { adGroupId: string | null; adId: string | null }[] =
            level === "campaign"
              ? [{ adGroupId: null, adId: null }]
              : level === "adgroup"
                ? built.adGroups
                    .filter((g) => g.campaignId === c.id)
                    .map((g) => ({ adGroupId: g.id, adId: null }))
                : built.ads
                    .filter((a) => a.campaignId === c.id)
                    .map((a) => ({ adGroupId: a.adGroupId, adId: a.id }));
          const n = Math.max(1, parts.length);
          for (const [pi, p] of (parts.length ? parts : [{ adGroupId: null, adId: null }]).entries()) {
            // Uneven but stable split: earlier ads get a little more.
            const w = parts.length <= 1 ? 1 : (n - pi + 1) / ((n * (n + 1)) / 2 + n);
            const share = (v: number) => Math.round(v * w);
            rows.push({
              campaignId: c.id,
              adGroupId: p.adGroupId,
              adId: p.adId,
              date: day,
              spend: share(total.spend),
              impressions: share(total.impressions),
              reach: total.reach == null ? null : share(total.reach),
              clicks: share(total.clicks),
              linkClicks: share(total.clicks),
              results: share(total.results),
              resultType: c.bp.resultType,
              purchaseValue: total.value == null ? null : share(total.value),
            });
          }
        }
      }
      return rows;
    },
  };
}
