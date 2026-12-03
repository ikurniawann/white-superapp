/** Deterministic Google Ads mock: Search, Performance Max, YouTube. Never touches the network. */
import { createMockAdsAdapter, type MockBlueprint } from "@/lib/providers/ads-platform/mock-kit";

export const GOOGLE_ADS_BLUEPRINT: MockBlueprint = {
  platform: "GOOGLE",
  deepestLevel: "ad",
  idBase: 20_000_000_000,
  reportsReach: false,
  campaigns: [
    {
      name: "Search - Brand - Demo",
      objective: "SEARCH",
      subtype: null,
      status: "ACTIVE",
      dailyBudget: 250_000,
      resultType: "conversion",
      cpr: 28_000,
      ctr: 7.5,
      cpm: 95_000,
      valuePerResult: 120_000,
      adGroups: [
        { name: "Brand Exact", ads: ["RSA Brand 1", "RSA Brand 2"] },
        { name: "Brand + Promo", ads: ["RSA Promo"] },
      ],
    },
    {
      name: "Search - Generic - Demo",
      objective: "SEARCH",
      subtype: null,
      status: "ACTIVE",
      dailyBudget: 400_000,
      resultType: "conversion",
      cpr: 65_000,
      ctr: 3.2,
      cpm: 70_000,
      valuePerResult: 150_000,
      adGroups: [{ name: "Kategori Produk", ads: ["RSA Kategori", "RSA Manfaat"] }],
    },
    {
      name: "PMax - Katalog - Demo",
      objective: "PERFORMANCE_MAX",
      subtype: "PERFORMANCE_MAX",
      status: "ACTIVE",
      dailyBudget: 500_000,
      resultType: "conversion",
      cpr: 48_000,
      ctr: 1.4,
      cpm: 22_000,
      valuePerResult: 210_000,
      adGroups: [{ name: "Asset Group Utama", ads: ["Asset Group Utama"] }],
    },
    {
      name: "YouTube - Awareness - Demo",
      objective: "VIDEO",
      subtype: null,
      status: "PAUSED",
      dailyBudget: 200_000,
      resultType: "conversion",
      cpr: 90_000,
      ctr: 0.6,
      cpm: 15_000,
      valuePerResult: 0,
      adGroups: [{ name: "In-stream 18-34", ads: ["Video 15s", "Bumper 6s"] }],
    },
  ],
};

export const mockGoogleAds = createMockAdsAdapter(GOOGLE_ADS_BLUEPRINT);
