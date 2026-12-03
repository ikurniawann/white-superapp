import { describe, expect, it } from "vitest";
import { aggregateNeutralInsights, mapNeutralCampaign, toInsightRows } from "@/features/ads/sync-map-neutral";
import { mockGoogleAds } from "@/lib/providers/google-ads/mock";
import { mockShopeeAds } from "@/lib/providers/shopee-ads/mock";
import { mockTikTokAds } from "@/lib/providers/tiktok-ads/mock";
import type { AdsCampaign, AdsInsightRow } from "@/lib/providers/ads-platform/types";

const RANGE = { since: "2026-11-01", until: "2026-11-07" };

function row(over: Partial<AdsInsightRow>): AdsInsightRow {
  return {
    campaignId: "c1",
    adGroupId: null,
    adId: null,
    date: "2026-11-01",
    spend: 100,
    impressions: 1000,
    reach: null,
    clicks: 10,
    linkClicks: 10,
    results: 2,
    resultType: "order",
    purchaseValue: null,
    ...over,
  };
}

const campaign: AdsCampaign = {
  id: "1",
  name: "Kampanye",
  objective: "PRODUCT_SALES",
  status: "ACTIVE",
  dailyBudget: 100_000,
  startTime: "2026-01-05T00:00:00+0700",
  subtype: null,
};

describe("mapNeutralCampaign", () => {
  it("keeps the objective and parses the start time", () => {
    const m = mapNeutralCampaign(campaign);
    expect(m.objective).toBe("PRODUCT_SALES");
    expect(m.startTime?.toISOString()).toBe("2026-01-04T17:00:00.000Z");
    expect(m.dailyBudget).toBe(100_000);
  });

  it("stores GMV Max as its objective so readers can label value as GMV", () => {
    expect(mapNeutralCampaign({ ...campaign, subtype: "GMV_MAX" }).objective).toBe("GMV_MAX");
  });

  it("tolerates a missing or broken start time and empty objective", () => {
    const m = mapNeutralCampaign({ ...campaign, startTime: "not a date", objective: "" });
    expect(m.startTime).toBeNull();
    expect(m.objective).toBe("UNKNOWN");
    expect(mapNeutralCampaign({ ...campaign, startTime: null }).startTime).toBeNull();
  });
});

describe("aggregateNeutralInsights", () => {
  it("keeps campaign-level rows (Shopee) with null ad group and ad", () => {
    const out = aggregateNeutralInsights([row({}), row({ date: "2026-11-02" })]);
    expect(out).toHaveLength(2);
    expect(out.every((r) => r.adGroupExternalId === null && r.adExternalId === null)).toBe(true);
  });

  it("keeps only the deepest level per campaign and day", () => {
    const out = aggregateNeutralInsights([
      row({ spend: 300 }), // campaign total, dropped
      row({ adGroupId: "g1", adId: "a1", spend: 120 }),
      row({ adGroupId: "g1", adId: "a2", spend: 180 }),
      row({ campaignId: "c2", spend: 50 }), // campaign-only campaign, kept
    ]);
    expect(out.map((r) => [r.campaignExternalId, r.adExternalId, r.spend])).toEqual([
      ["c1", "a1", 120],
      ["c1", "a2", 180],
      ["c2", null, 50],
    ]);
  });

  it("sums duplicates, maps null reach to 0 and drops account rows and bad dates", () => {
    const out = aggregateNeutralInsights([
      row({ purchaseValue: 10, reach: null }),
      row({ purchaseValue: 5, reach: 7 }),
      row({ campaignId: null }),
      row({ date: "2026-11" }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      spend: 200,
      results: 4,
      reach: 7,
      purchaseValue: 15,
      resultType: "order",
    });
  });

  it("keeps purchase value null when no row reports one", () => {
    expect(aggregateNeutralInsights([row({})])[0]!.purchaseValue).toBeNull();
  });
});

describe("toInsightRows", () => {
  const ids = {
    campaigns: new Map([["c1", "db-c1"]]),
    adSets: new Map([["g1", "db-g1"]]),
    ads: new Map([["a1", "db-a1"]]),
  };

  it("maps external ids to DB ids, null adSet/ad for campaign-level rows", () => {
    const out = toInsightRows("acc", aggregateNeutralInsights([row({})]), ids);
    expect(out).toEqual([
      expect.objectContaining({
        adAccountId: "acc",
        campaignId: "db-c1",
        adSetId: null,
        adId: null,
        spend: 100,
      }),
    ]);
  });

  it("drops rows of unknown campaigns", () => {
    expect(toInsightRows("acc", aggregateNeutralInsights([row({ campaignId: "c9" })]), ids)).toEqual([]);
  });

  it("rolls an unknown ad up into its ad group so spend is never lost", () => {
    const out = toInsightRows(
      "acc",
      aggregateNeutralInsights([
        row({ adGroupId: "g1", adId: "a1", spend: 10 }),
        row({ adGroupId: "g1", adId: "a-unknown", spend: 20 }),
        row({ adGroupId: "g1", adId: "a-unknown-2", spend: 5 }),
      ]),
      ids,
    );
    expect(out.map((r) => [r.adSetId, r.adId, r.spend])).toEqual([
      ["db-g1", "db-a1", 10],
      ["db-g1", null, 25],
    ]);
    expect(out.reduce((s, r) => s + r.spend, 0)).toBe(35);
  });
});

describe("mock adapters through the mapper", () => {
  it("Shopee: every row is campaign level", async () => {
    const rows = await mockShopeeAds.getInsights("shop-1", { ...RANGE, level: mockShopeeAds.deepestLevel });
    const out = aggregateNeutralInsights(rows);
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((r) => r.adGroupExternalId === null && r.adExternalId === null)).toBe(true);
  });

  it("Google and TikTok: totals survive the mapping exactly", async () => {
    for (const adapter of [mockGoogleAds, mockTikTokAds]) {
      const rows = await adapter.getInsights("acc-1", { ...RANGE, level: adapter.deepestLevel });
      const out = aggregateNeutralInsights(rows);
      const sum = (xs: { spend: number }[]) => xs.reduce((s, r) => s + r.spend, 0);
      expect(sum(out)).toBe(sum(rows));
    }
  });
});
