import { describe, expect, it } from "vitest";
import { mockGoogleAds } from "@/lib/providers/google-ads/mock";
import { mockTikTokAds } from "@/lib/providers/tiktok-ads/mock";
import { mockShopeeAds } from "@/lib/providers/shopee-ads/mock";
import { wrapMetaMarketing } from "@/lib/providers/ads-platform/meta";
import { mockMetaMarketing } from "@/lib/providers/meta-marketing/mock";
import type { AdsInsightRow, AdsPlatformAdapter } from "@/lib/providers/ads-platform/types";

const RANGE = { since: "2026-11-01", until: "2026-11-07" };
const MOCKS: AdsPlatformAdapter[] = [mockGoogleAds, mockTikTokAds, mockShopeeAds];

function sum(rows: AdsInsightRow[], key: "spend" | "impressions" | "clicks" | "results"): number {
  return rows.reduce((s, r) => s + r[key], 0);
}

describe("ads mocks — shape and determinism", () => {
  for (const adapter of MOCKS) {
    describe(adapter.platform, () => {
      it("is a mock and returns the same data for the same account", async () => {
        expect(adapter.live).toBe(false);
        const a = await adapter.getInsights("acc-1", RANGE);
        const b = await adapter.getInsights("acc-1", RANGE);
        expect(a).toEqual(b);
        expect(await adapter.listCampaigns("acc-1")).toEqual(await adapter.listCampaigns("acc-1"));
      });

      it("differs between accounts", async () => {
        const a = await adapter.getInsights("acc-1", RANGE);
        const b = await adapter.getInsights("acc-2", RANGE);
        expect(a).not.toEqual(b);
      });

      it("has 2–4 campaigns with valid fields", async () => {
        const campaigns = await adapter.listCampaigns("acc-1");
        expect(campaigns.length).toBeGreaterThanOrEqual(2);
        expect(campaigns.length).toBeLessThanOrEqual(4);
        for (const c of campaigns) {
          expect(c.id).toMatch(/^\d+$/);
          expect(c.name.length).toBeGreaterThan(0);
          expect(["ACTIVE", "PAUSED", "ARCHIVED"]).toContain(c.status);
        }
      });

      it("emits one row per day per entity with realistic IDR magnitudes", async () => {
        const rows = await adapter.getInsights("acc-1", { ...RANGE, level: "campaign" });
        const campaigns = await adapter.listCampaigns("acc-1");
        expect(rows.length).toBe(7 * campaigns.length);
        for (const r of rows) {
          expect(r.date >= RANGE.since && r.date <= RANGE.until).toBe(true);
          expect(r.adGroupId).toBeNull();
          expect(r.adId).toBeNull();
          expect(r.spend).toBeGreaterThanOrEqual(0);
          expect(r.clicks).toBeLessThanOrEqual(r.impressions);
        }
        const daily = sum(rows, "spend") / 7;
        expect(daily).toBeGreaterThan(100_000);
        expect(daily).toBeLessThan(5_000_000);
      });

      it("keeps totals when drilling down a level", async () => {
        if (adapter.deepestLevel === "campaign") return;
        const camp = await adapter.getInsights("acc-1", { ...RANGE, level: "campaign" });
        const ad = await adapter.getInsights("acc-1", { ...RANGE, level: "ad" });
        // Rounding per split can drift a few rupiah, never more than one per row.
        expect(Math.abs(sum(ad, "spend") - sum(camp, "spend"))).toBeLessThanOrEqual(ad.length);
      });
    });
  }

  it("Shopee is campaign level only", async () => {
    expect(mockShopeeAds.deepestLevel).toBe("campaign");
    expect(await mockShopeeAds.listAdGroups("shop-1")).toEqual([]);
    expect(await mockShopeeAds.listAds("shop-1")).toEqual([]);
    const rows = await mockShopeeAds.getInsights("shop-1", { ...RANGE, level: "ad" });
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.adGroupId).toBeNull();
      expect(r.adId).toBeNull();
      expect(r.resultType).toBe("order");
    }
    expect(rows.some((r) => (r.purchaseValue ?? 0) > 0)).toBe(true);
  });

  it("TikTok includes a GMV Max campaign whose value is GMV, without ad groups", async () => {
    // Find an account whose 2–4 campaign pick includes GMV Max.
    let found = false;
    for (let i = 0; i < 20 && !found; i++) {
      const id = `adv-${i}`;
      const gmv = (await mockTikTokAds.listCampaigns(id)).find((c) => c.subtype === "GMV_MAX");
      if (!gmv) continue;
      found = true;
      const rows = (await mockTikTokAds.getInsights(id, { ...RANGE, level: "ad" })).filter(
        (r) => r.campaignId === gmv.id,
      );
      expect(rows.length).toBe(7);
      expect(rows.every((r) => r.adId === null && r.resultType === "order")).toBe(true);
      expect(rows.some((r) => (r.purchaseValue ?? 0) > 0)).toBe(true);
    }
    expect(found).toBe(true);
  });
});

describe("Meta wrapper", () => {
  it("maps ad sets to ad groups and keeps the Meta numbers", async () => {
    const wrapped = wrapMetaMarketing(mockMetaMarketing, false);
    expect(wrapped.platform).toBe("META");
    const groups = await wrapped.listAdGroups("act_1");
    const sets = await mockMetaMarketing.listAdSets("act_1");
    expect(groups.map((g) => g.id)).toEqual(sets.map((s) => s.id));
    const rows = await wrapped.getInsights("act_1", RANGE);
    const raw = await mockMetaMarketing.getInsights("act_1", { ...RANGE, level: "ad", timeIncrement: 1 });
    expect(rows.length).toBe(raw.length);
    expect(rows[0]!.adGroupId).toBe(raw[0]!.adSetId);
    expect(sum(rows, "spend")).toBe(raw.reduce((s, r) => s + r.spend, 0));
  });
});
