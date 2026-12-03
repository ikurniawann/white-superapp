/**
 * End-to-end smoke for the real sync pipelines against the local DB using the
 * MOCK adapters (no credentials, no network). Creates a throwaway client with
 * one SEO property, one ad account per ads channel (Meta, Google Ads, TikTok
 * Ads, Shopee Ads) and one IG account, runs GSC/GA4, ads and Meta Insights sync
 * with injected providers, asserts row counts, and deletes the client
 * (cascade). Run: pnpm sync:smoke
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { mockGoogleSearchProvider } from "@/lib/providers/google-search/mock";
import { mockMetaMarketing } from "@/lib/providers/meta-marketing/mock";
import { mockMetaGraph } from "@/lib/providers/meta-graph/mock";
import { syncSeoProperty } from "@/features/seo/sync";
import { syncAdAccount, syncAdsForClient, syncNeutralAdAccount } from "@/features/ads/sync";
import { NEUTRAL_MOCK_ADAPTERS } from "@/features/ads/sync-neutral";
import { LEAF_INSIGHT_WHERE } from "@/features/ads/leaf";
import { runInDemoMode } from "@/lib/demo-mode";
import type { AdsPlatformAdapter } from "@/lib/providers/ads-platform/types";
import { syncSocialMeta } from "@/features/social/sync";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
let clientId = "";

beforeAll(async () => {
  const client = await db.client.create({ data: { name: "Smoke Sync", slug: `smoke-sync-${Date.now()}`, shareEnabled: false } });
  clientId = client.id;
});
afterAll(async () => {
  if (clientId) await db.client.delete({ where: { id: clientId } });
  await db.$disconnect();
});

describe("sync pipelines (mock adapters → DB)", () => {
  it("GSC + GA4 → SeoDailyMetric / SeoDimensionMetric / Ga4DailyMetric (idempotent)", async () => {
    const property = await db.seoProperty.create({ data: { clientId, siteUrl: "https://smoke.example/", ga4PropertyId: "properties/123" } });
    const r1 = await syncSeoProperty(property, { days: 14, provider: mockGoogleSearchProvider, token: "mock" });
    expect(r1.mode).toBe("real");
    expect(r1.daily).toBe(14);
    expect(r1.dimensions).toBeGreaterThan(0);
    expect(r1.ga4).toBe(14);
    const r2 = await syncSeoProperty(property, { days: 14, provider: mockGoogleSearchProvider, token: "mock" });
    expect(await db.seoDailyMetric.count({ where: { propertyId: property.id } })).toBe(14);
    expect(await db.seoDimensionMetric.count({ where: { propertyId: property.id } })).toBe(r2.dimensions);
    expect(await db.ga4DailyMetric.count({ where: { propertyId: property.id } })).toBe(14);
    const demo = await syncSeoProperty({ ...property, connectionId: null }, { days: 7 });
    expect(demo.mode).toBe("demo");
  });

  it("Meta Marketing API → hierarchy + AdDailyInsight + AdDemographic (idempotent)", async () => {
    const account = await db.adAccount.create({ data: { clientId, externalId: "act_smoke", name: "Smoke Ads" } });
    const r1 = await syncAdAccount(account, { days: 14, adapter: mockMetaMarketing });
    expect(r1.mode).toBe("real");
    expect(r1.campaigns).toBeGreaterThan(0);
    expect(r1.ads).toBeGreaterThan(0);
    expect(r1.days).toBeGreaterThan(0);
    const before = await db.adDailyInsight.count({ where: { adAccountId: account.id } });
    await syncAdAccount(account, { days: 14, adapter: mockMetaMarketing });
    expect(await db.adDailyInsight.count({ where: { adAccountId: account.id } })).toBe(before);
    expect(await db.adDemographic.count({ where: { adAccountId: account.id } })).toBe(r1.demographics);
    expect((await db.adAccount.findUnique({ where: { id: account.id } }))?.lastSyncedAt).not.toBeNull();
  });

  for (const platform of ["GOOGLE", "TIKTOK", "SHOPEE"] as const) {
    it(`${platform} (mock) → hierarchy + AdDailyInsight, window replaced (idempotent)`, async () => {
      const account = await db.adAccount.create({
        data: { clientId, platform, externalId: `smoke-${platform.toLowerCase()}`, name: `Smoke ${platform}` },
      });
      const adapter = NEUTRAL_MOCK_ADAPTERS[platform];
      const r1 = await syncNeutralAdAccount({ ...account, platform }, { days: 14, adapter });
      expect(r1.mode).toBe("mock");
      expect(r1.platform).toBe(platform);
      expect(r1.campaigns).toBeGreaterThan(0);
      expect(r1.days).toBe(14);
      const rows = await db.adDailyInsight.findMany({ where: { adAccountId: account.id } });
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.campaignId != null)).toBe(true);
      if (platform === "SHOPEE") {
        // campaign level only: no ad sets, no ads, rows carry null adSet/ad
        expect(r1.adSets).toBe(0);
        expect(r1.ads).toBe(0);
        expect(rows.every((r) => r.adSetId == null && r.adId == null)).toBe(true);
      } else {
        expect(r1.ads).toBeGreaterThan(0);
      }
      // no campaign/day mixes levels, so the leaf filter sums every row exactly once
      const leaf = await db.adDailyInsight.count({ where: { adAccountId: account.id, AND: [LEAF_INSIGHT_WHERE] } });
      expect(leaf).toBe(rows.length);
      await syncNeutralAdAccount({ ...account, platform }, { days: 14, adapter });
      expect(await db.adDailyInsight.count({ where: { adAccountId: account.id } })).toBe(rows.length);
      expect((await db.adAccount.findUnique({ where: { id: account.id } }))?.lastSyncedAt).not.toBeNull();
    });
  }

  it("syncAdsForClient: one channel failing does not stop the others; demo writes mock data", async () => {
    const failing: AdsPlatformAdapter = {
      ...NEUTRAL_MOCK_ADAPTERS.GOOGLE,
      listCampaigns: async () => {
        throw new Error("google down");
      },
    };
    const r = await syncAdsForClient(clientId, {
      days: 7,
      adapters: { GOOGLE: failing, TIKTOK: NEUTRAL_MOCK_ADAPTERS.TIKTOK, SHOPEE: NEUTRAL_MOCK_ADAPTERS.SHOPEE },
    });
    const byPlatform = new Map(r.results.map((x) => [x.platform, x]));
    expect(byPlatform.get("GOOGLE")?.error).toBe("google down");
    expect(byPlatform.get("TIKTOK")?.error).toBeUndefined();
    expect(byPlatform.get("SHOPEE")?.error).toBeUndefined();
    expect(byPlatform.get("TIKTOK")?.mode).toBe("mock");
    const jobs = await db.syncJob.findMany({ where: { clientId, kind: "ADS_INSIGHTS" } });
    expect(jobs.some((j) => j.status === "FAILED" && j.message?.startsWith("Google Ads"))).toBe(true);
    expect(jobs.some((j) => j.status === "SUCCESS" && j.message?.startsWith("Shopee Ads demo"))).toBe(true);

    // demo client mode: no adapters injected, no connections → Google/TikTok/Shopee still get mock data
    const demo = await runInDemoMode(true, () => syncAdsForClient(clientId, { days: 7 }));
    expect(demo.mock).toBe(3);
    expect(demo.results.find((x) => x.platform === "META")?.mode).toBe("demo");
    // outside demo mode, an account without a connection is left alone
    const live = await syncAdsForClient(clientId, { days: 7 });
    expect(live.mock).toBe(0);
  });

  it("Meta Insights → SocialSnapshot (reach/impressions) + SocialPost with per-post insights", async () => {
    await db.socialAccount.create({ data: { clientId, platform: "INSTAGRAM", externalId: "ig_smoke", username: "smoke", displayName: "Smoke" } });
    const r = await syncSocialMeta({ clientId, platform: "INSTAGRAM", days: 14, provider: mockMetaGraph, token: "mock" });
    expect(r.updated).toBe(1);
    expect(r.failed).toEqual([]);
    const snaps = await db.socialSnapshot.findMany({ where: { account: { clientId } } });
    expect(snaps.length).toBeGreaterThanOrEqual(14);
    expect(snaps.some((s) => (s.reach ?? 0) > 0)).toBe(true);
    const posts = await db.socialPost.findMany({ where: { account: { clientId } } });
    expect(posts.length).toBeGreaterThan(0);
    expect(posts.some((p) => p.reach > 0 || p.saves > 0)).toBe(true);
    // no connection + no injected token → skipped, nothing thrown
    const skipped = await syncSocialMeta({ clientId, platform: "INSTAGRAM", days: 7 });
    expect(skipped.skipped).toBe(1);
  });
});
