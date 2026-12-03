import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildShopeeAuthUrl,
  buildShopeeUrl,
  fromShopeeDate,
  parseShopeePerformance,
  shopeeBaseUrl,
  shopeeRanges,
  shopeeSign,
  toShopeeDate,
} from "@/lib/providers/shopee-ads/request";
import {
  buildGmvMaxReportParams,
  buildReportParams,
  buildTikTokAdsAuthUrl,
  mapTikTokStatus,
  parseGmvMaxRows,
  parseReportRows,
  splitDateRange,
} from "@/lib/providers/tiktok-ads/request";
import {
  GOOGLE_ADS_API_VERSION,
  buildInsightsGaql,
  customerIdFromResourceName,
  googleAdsHeaders,
  normalizeCustomerId,
  parseCampaigns,
  parseInsights,
  searchStreamUrl,
} from "@/lib/providers/google-ads/request";
import { parseAdConnectionMeta } from "@/lib/providers/ads-platform/connection-meta";

describe("Shopee signing", () => {
  const partnerKey = "test-partner-key";

  it("signs public calls over partner_id + path + timestamp", () => {
    const sign = shopeeSign({
      partnerKey,
      partnerId: 2001234,
      path: "/api/v2/shop/auth_partner",
      timestamp: 1_700_000_000,
    });
    const expected = createHmac("sha256", partnerKey)
      .update("2001234/api/v2/shop/auth_partner1700000000")
      .digest("hex");
    expect(sign).toBe(expected);
    expect(sign).toMatch(/^[0-9a-f]{64}$/);
  });

  it("adds access_token + shop_id for shop-level calls", () => {
    const sign = shopeeSign({
      partnerKey,
      partnerId: "2001234",
      path: "/api/v2/ads/get_product_campaign_daily_performance",
      timestamp: 1_700_000_000,
      accessToken: "tok",
      shopId: "555",
    });
    const expected = createHmac("sha256", partnerKey)
      .update("2001234/api/v2/ads/get_product_campaign_daily_performance1700000000tok555")
      .digest("hex");
    expect(sign).toBe(expected);
  });

  it("builds signed URLs with the common parameters", () => {
    const url = new URL(
      buildShopeeUrl({
        baseUrl: shopeeBaseUrl("global"),
        path: "/api/v2/ads/get_product_level_campaign_id_list",
        partnerId: "2001234",
        partnerKey,
        timestamp: 1_700_000_000,
        accessToken: "tok",
        shopId: "555",
        params: { offset: 0, limit: 100 },
      }),
    );
    expect(url.origin).toBe("https://partner.shopeemobile.com");
    expect(url.searchParams.get("partner_id")).toBe("2001234");
    expect(url.searchParams.get("shop_id")).toBe("555");
    expect(url.searchParams.get("access_token")).toBe("tok");
    expect(url.searchParams.get("limit")).toBe("100");
    expect(url.searchParams.get("sign")).toHaveLength(64);
  });

  it("auth link carries the redirect and no token", () => {
    const url = new URL(
      buildShopeeAuthUrl({
        baseUrl: shopeeBaseUrl("test"),
        partnerId: "1",
        partnerKey,
        redirect: "https://app.test/cb?state=abc",
        timestamp: 1,
      }),
    );
    expect(url.pathname).toBe("/api/v2/shop/auth_partner");
    expect(url.searchParams.get("redirect")).toBe("https://app.test/cb?state=abc");
    expect(url.searchParams.has("access_token")).toBe(false);
  });

  it("falls back to the global host for an unknown region", () => {
    expect(shopeeBaseUrl("mars")).toBe("https://partner.shopeemobile.com");
    expect(shopeeBaseUrl(null)).toBe("https://partner.shopeemobile.com");
  });

  it("converts dates and splits long ranges", () => {
    expect(toShopeeDate("2026-01-05")).toBe("05-01-2026");
    expect(fromShopeeDate("05-01-2026")).toBe("2026-01-05");
    expect(fromShopeeDate("2026-01-05")).toBeNull();
    expect(shopeeRanges("2026-01-01", "2026-02-15")).toEqual([
      { start_date: "01-01-2026", end_date: "30-01-2026" },
      { start_date: "31-01-2026", end_date: "15-02-2026" },
    ]);
  });

  it("parses campaign rows with GMV as purchase value", () => {
    const rows = parseShopeePerformance([
      {
        campaign_list: [
          {
            campaign_id: 99,
            metrics_list: [
              {
                date: "02-11-2026",
                impression: 1000,
                clicks: 30,
                expense: 45_000,
                broad_gmv: 300_000,
                broad_order: 3,
              },
            ],
          },
        ],
      },
    ]);
    expect(rows).toEqual([
      {
        campaignId: "99",
        adGroupId: null,
        adId: null,
        date: "2026-11-02",
        spend: 45_000,
        impressions: 1000,
        reach: null,
        clicks: 30,
        linkClicks: 30,
        results: 3,
        resultType: "order",
        purchaseValue: 300_000,
      },
    ]);
  });
});

describe("TikTok request builders", () => {
  it("builds the advertiser auth link", () => {
    const url = new URL(
      buildTikTokAdsAuthUrl({ appId: "123", state: "s", redirectUri: "https://app.test/cb" }),
    );
    expect(url.origin + url.pathname).toBe("https://business-api.tiktok.com/portal/auth");
    expect(url.searchParams.get("app_id")).toBe("123");
    expect(url.searchParams.get("redirect_uri")).toBe("https://app.test/cb");
  });

  it("splits ranges into 30-day windows", () => {
    expect(splitDateRange("2026-01-01", "2026-01-30")).toEqual([
      { since: "2026-01-01", until: "2026-01-30" },
    ]);
    expect(splitDateRange("2026-01-01", "2026-01-31")).toHaveLength(2);
    expect(splitDateRange("2026-02-01", "2026-01-01")).toEqual([]);
  });

  it("builds integrated report params per level", () => {
    const p = buildReportParams("adv1", { since: "2026-11-01", until: "2026-11-07" }, "ad", 2);
    expect(p.report_type).toBe("BASIC");
    expect(p.data_level).toBe("AUCTION_AD");
    expect(JSON.parse(String(p.dimensions))).toEqual(["ad_id", "stat_time_day"]);
    expect(JSON.parse(String(p.metrics))).toEqual(
      expect.arrayContaining(["spend", "impressions", "clicks", "campaign_id", "adgroup_id"]),
    );
    expect(p.page).toBe(2);
    expect(buildReportParams("adv1", { since: "a", until: "b" }, "campaign").data_level).toBe(
      "AUCTION_CAMPAIGN",
    );
  });

  it("builds GMV Max params with store ids", () => {
    const p = buildGmvMaxReportParams("adv1", ["s1"], { since: "2026-11-01", until: "2026-11-07" });
    expect(JSON.parse(String(p.store_ids))).toEqual(["s1"]);
    expect(JSON.parse(String(p.metrics))).toEqual(["cost", "gross_revenue", "orders"]);
  });

  it("parses report rows", () => {
    const rows = parseReportRows(
      [
        {
          dimensions: { ad_id: "9", stat_time_day: "2026-11-02 00:00:00" },
          metrics: {
            spend: "12000.5",
            impressions: "800",
            reach: "600",
            clicks: "20",
            conversion: "2",
            campaign_id: "1",
            adgroup_id: "5",
            total_complete_payment_rate: "0",
          },
        },
      ],
      "ad",
    );
    expect(rows[0]).toMatchObject({
      campaignId: "1",
      adGroupId: "5",
      adId: "9",
      date: "2026-11-02",
      spend: 12000.5,
      reach: 600,
      results: 2,
      purchaseValue: null,
    });
    const gmv = parseGmvMaxRows([
      {
        dimensions: { campaign_id: "7", stat_time_day: "2026-11-02" },
        metrics: { cost: "50000", gross_revenue: "400000", orders: "4" },
      },
    ]);
    expect(gmv[0]).toMatchObject({
      campaignId: "7",
      adGroupId: null,
      spend: 50_000,
      purchaseValue: 400_000,
      results: 4,
      resultType: "order",
    });
  });

  it("maps statuses", () => {
    expect(mapTikTokStatus("ENABLE")).toBe("ACTIVE");
    expect(mapTikTokStatus("DISABLE")).toBe("PAUSED");
    expect(mapTikTokStatus("DELETE")).toBe("ARCHIVED");
  });
});

describe("Google Ads request builders", () => {
  it("normalises customer ids", () => {
    expect(normalizeCustomerId("123-456-7890")).toBe("1234567890");
    expect(normalizeCustomerId("12345")).toBeNull();
    expect(customerIdFromResourceName("customers/1234567890")).toBe("1234567890");
  });

  it("builds headers, with login-customer-id only when valid", () => {
    const h = googleAdsHeaders({ accessToken: "a", developerToken: "d", loginCustomerId: "111-222-3333" });
    expect(h.Authorization).toBe("Bearer a");
    expect(h["developer-token"]).toBe("d");
    expect(h["login-customer-id"]).toBe("1112223333");
    expect(googleAdsHeaders({ accessToken: "a", developerToken: "d" })["login-customer-id"]).toBeUndefined();
  });

  it("targets the versioned searchStream endpoint", () => {
    expect(searchStreamUrl("123-456-7890")).toBe(
      `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/1234567890/googleAds:searchStream`,
    );
    expect(() => searchStreamUrl("abc")).toThrow();
  });

  it("builds GAQL per level and rejects unsafe dates", () => {
    expect(buildInsightsGaql("campaign", "2026-11-01", "2026-11-07")).toContain(
      "FROM campaign WHERE segments.date BETWEEN '2026-11-01' AND '2026-11-07'",
    );
    expect(buildInsightsGaql("ad", "2026-11-01", "2026-11-07")).toContain("FROM ad_group_ad");
    expect(() => buildInsightsGaql("ad", "2026-11-01' OR 1=1", "2026-11-07")).toThrow();
  });

  it("parses searchStream batches", () => {
    const batches = [
      {
        results: [
          {
            campaign: { id: "1", name: "Brand", status: "ENABLED", advertisingChannelType: "SEARCH" },
            campaignBudget: { amountMicros: "250000000000" },
          },
        ],
      },
    ];
    expect(parseCampaigns(batches)[0]).toMatchObject({
      id: "1",
      status: "ACTIVE",
      dailyBudget: 250_000,
      objective: "SEARCH",
    });
    const rows = parseInsights(
      [
        {
          results: [
            {
              campaign: { id: "1" },
              segments: { date: "2026-11-02" },
              metrics: {
                costMicros: "45000000000",
                impressions: "1000",
                clicks: "50",
                conversions: 2.5,
                conversionsValue: 300000,
              },
            },
          ],
        },
      ],
      "campaign",
    );
    expect(rows[0]).toMatchObject({
      campaignId: "1",
      adGroupId: null,
      spend: 45_000,
      results: 2.5,
      purchaseValue: 300_000,
    });
  });
});

describe("ad connection meta", () => {
  it("parses tolerant of junk", () => {
    expect(parseAdConnectionMeta(null)).toBeNull();
    expect(parseAdConnectionMeta({ accounts: "x" })).toBeNull();
    const m = parseAdConnectionMeta({
      accounts: [{ id: "1", name: "A" }, { id: "" }, null, { id: "2" }],
      syncedAt: "t",
      region: "global",
    });
    expect(m?.accounts).toEqual([
      { id: "1", name: "A", note: null },
      { id: "2", name: "2", note: null },
    ]);
    expect(m?.region).toBe("global");
  });
});
