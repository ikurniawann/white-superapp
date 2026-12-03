/** Deterministic TikTok Ads mock: auction campaigns plus a GMV Max campaign. Never touches the network. */
import { createMockAdsAdapter, type MockBlueprint } from "@/lib/providers/ads-platform/mock-kit";

export const TIKTOK_ADS_BLUEPRINT: MockBlueprint = {
  platform: "TIKTOK",
  deepestLevel: "ad",
  idBase: 1_800_000_000_000_000,
  reportsReach: true,
  campaigns: [
    {
      name: "GMV Max - Toko Utama - Demo",
      objective: "GMV_MAX",
      subtype: "GMV_MAX",
      status: "ACTIVE",
      dailyBudget: 600_000,
      resultType: "order",
      cpr: 32_000,
      ctr: 1.9,
      cpm: 12_000,
      valuePerResult: 145_000,
      adGroups: [],
    },
    {
      name: "Traffic - Video UGC - Demo",
      objective: "TRAFFIC",
      subtype: null,
      status: "ACTIVE",
      dailyBudget: 250_000,
      resultType: "conversion",
      cpr: 1_200,
      ctr: 1.3,
      cpm: 9_000,
      valuePerResult: 0,
      adGroups: [
        { name: "Broad 18-34", ads: ["UGC Review 20s", "Unboxing 15s"] },
        { name: "Interest Kecantikan", ads: ["Before After 12s"] },
      ],
    },
    {
      name: "Conversions - Promo Payday - Demo",
      objective: "WEB_CONVERSIONS",
      subtype: null,
      status: "ACTIVE",
      dailyBudget: 350_000,
      resultType: "conversion",
      cpr: 38_000,
      ctr: 1.6,
      cpm: 14_000,
      valuePerResult: 160_000,
      adGroups: [{ name: "Retargeting 30D", ads: ["Promo Payday 9s", "Testimoni 15s"] }],
    },
    {
      name: "Reach - Spark Ads - Demo",
      objective: "REACH",
      subtype: null,
      status: "PAUSED",
      dailyBudget: 150_000,
      resultType: "conversion",
      cpr: 900,
      ctr: 0.8,
      cpm: 6_000,
      valuePerResult: 0,
      adGroups: [{ name: "Spark Kreator", ads: ["Spark Post Kreator"] }],
    },
  ],
};

export const mockTikTokAds = createMockAdsAdapter(TIKTOK_ADS_BLUEPRINT);
