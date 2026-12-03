import { describe, expect, it } from "vitest";
import {
  DEFAULT_SEO_PRICES,
  EMPTY_META_REVIEW,
  INTEGRATIONS,
  INTEGRATION_KEYS,
  SHOPEE_REGION_OPTIONS,
  estimateSeoCost,
  extraEnvFromMeta,
  sanitizeExtra,
  isConfiguredPair,
  maskSecret,
  parseMetaReview,
  reviewProgress,
} from "@/features/setup/integrations";
import { SETUP_STEPS, nextSetupStep, prevSetupStep, resolveSetupStep, setupHref } from "@/features/setup/steps";
import { estimateApifyCost } from "@/features/setup/integrations";
import { SHOPEE_REGION_KEYS } from "@/lib/providers/shopee-ads/request";

describe("setup wizard — steps", () => {
  it("resolves unknown steps to the first one and links deterministically", () => {
    expect(resolveSetupStep(undefined)).toBe("meta");
    expect(resolveSetupStep("nope")).toBe("meta");
    expect(resolveSetupStep("seo-data")).toBe("seo-data");
    expect(setupHref("meta")).toBe("/setup");
    expect(setupHref("ai")).toBe("/setup?step=ai");
    expect(nextSetupStep("seo-data")).toBe("apify");
    expect(nextSetupStep("google")).toBe("iklan");
    expect(nextSetupStep("iklan")).toBe("seo-data");
    expect(resolveSetupStep("iklan")).toBe("iklan");
    expect(SETUP_STEPS.length).toBe(7);
    expect(nextSetupStep("selesai")).toBeNull();
    expect(prevSetupStep("meta")).toBeNull();
    expect(SETUP_STEPS.at(-1)).toBe("selesai");
  });
});

describe("integrations — configured & masking", () => {
  it("needs both halves unless the provider is secret-only", () => {
    expect(isConfiguredPair(INTEGRATIONS.META, "id", "secret")).toBe(true);
    expect(isConfiguredPair(INTEGRATIONS.META, null, "secret")).toBe(false);
    expect(isConfiguredPair(INTEGRATIONS.META, "id", null)).toBe(false);
    expect(isConfiguredPair(INTEGRATIONS.OPENROUTER, null, "sk-or")).toBe(true);
  });
  it("masks secrets without leaking the middle", () => {
    expect(maskSecret("short")).toBe("••••");
    expect(maskSecret("sk-or-v1-abcdefghijklmnop")).toBe("sk-o••••mnop");
  });
});

describe("integrations — ad channels", () => {
  it("uses the same env names as the Go registry", () => {
    expect(INTEGRATION_KEYS).toEqual(expect.arrayContaining(["GOOGLE_ADS", "TIKTOK_ADS", "SHOPEE", "TIKTOK"]));
    expect(INTEGRATIONS.GOOGLE_ADS).toMatchObject({ publicEnv: "GOOGLE_ADS_LOGIN_CUSTOMER_ID", secretEnv: "GOOGLE_ADS_DEVELOPER_TOKEN", publicRequired: false });
    expect(INTEGRATIONS.TIKTOK_ADS).toMatchObject({ publicEnv: "TIKTOK_ADS_APP_ID", secretEnv: "TIKTOK_ADS_APP_SECRET", publicRequired: true });
    expect(INTEGRATIONS.SHOPEE).toMatchObject({ publicEnv: "SHOPEE_PARTNER_ID", secretEnv: "SHOPEE_PARTNER_KEY", publicRequired: true });
    expect(INTEGRATIONS.TIKTOK).toMatchObject({ publicEnv: "TIKTOK_CLIENT_KEY", secretEnv: "TIKTOK_CLIENT_SECRET", publicRequired: true });
  });

  it("Google Ads is configured by the developer token alone", () => {
    expect(isConfiguredPair(INTEGRATIONS.GOOGLE_ADS, null, "dev-token")).toBe(true);
    expect(isConfiguredPair(INTEGRATIONS.SHOPEE, null, "key")).toBe(false);
  });

  it("keeps only declared extra fields with allowed values", () => {
    expect(sanitizeExtra(INTEGRATIONS.SHOPEE, { region: "br", junk: "x" })).toEqual({ region: "br" });
    expect(sanitizeExtra(INTEGRATIONS.SHOPEE, { region: "mars" })).toBeNull();
    expect(sanitizeExtra(INTEGRATIONS.META, { region: "br" })).toBeNull();
    expect(sanitizeExtra(INTEGRATIONS.SHOPEE, undefined)).toBeNull();
  });

  it("copies stored extras into env names", () => {
    expect(extraEnvFromMeta(INTEGRATIONS.SHOPEE, { region: "cn", other: 1 })).toEqual({ SHOPEE_REGION: "cn" });
    expect(extraEnvFromMeta(INTEGRATIONS.SHOPEE, { region: "mars" })).toEqual({});
    expect(extraEnvFromMeta(INTEGRATIONS.META, { region: "cn" })).toEqual({});
  });

  it("offers exactly the Shopee regions the adapter knows", () => {
    expect([...SHOPEE_REGION_OPTIONS].sort()).toEqual([...SHOPEE_REGION_KEYS].sort());
  });
});

describe("meta app review", () => {
  it("parses tolerant of garbage and reports publish readiness only when live + approved", () => {
    expect(parseMetaReview(null)).toEqual(EMPTY_META_REVIEW);
    const st = parseMetaReview({ permissions: { instagram_content_publish: "APPROVED", pages_manage_posts: "WHAT" }, appLive: 1 });
    expect(st.permissions).toEqual({ instagram_content_publish: "APPROVED" });
    expect(st.appLive).toBe(true);
    expect(reviewProgress(st).publishReady).toBe(false);
    const ready = parseMetaReview({ permissions: { instagram_content_publish: "APPROVED", pages_manage_posts: "APPROVED" }, appLive: true });
    expect(reviewProgress(ready).publishReady).toBe(true);
    expect(reviewProgress({ ...ready, appLive: false }).publishReady).toBe(false);
    expect(reviewProgress(ready).total).toBe(9);
  });
});

describe("dataforseo cost estimate", () => {
  it("scales with keywords and converts to IDR", () => {
    const e = estimateSeoCost({ trackedKeywords: 100, competitorDomains: 3, researchRunsPerMonth: 10, usdIdr: 16_000 });
    expect(e.rankUsd).toBeCloseTo(100 * 30 * DEFAULT_SEO_PRICES.serpPerKeyword);
    expect(e.domainsUsd).toBeCloseTo(4 * 30 * DEFAULT_SEO_PRICES.domainOverviewPerDomainPerDay);
    expect(e.totalUsd).toBeCloseTo(e.rankUsd + e.backlinksUsd + e.domainsUsd + e.researchUsd);
    expect(e.totalIdr).toBeCloseTo(e.totalUsd * 16_000);
    expect(estimateSeoCost({ trackedKeywords: -5, competitorDomains: 0, researchRunsPerMonth: 0, usdIdr: 1 }).rankUsd).toBe(0);
  });
});

describe("apify cost estimate", () => {
  it("adds SERP and social parts and never goes negative", () => {
    const e = estimateApifyCost({ trackedKeywords: 100, socialAccounts: 10, postsPerAccount: 30, usdIdr: 16_000 });
    expect(e.serpUsd).toBeCloseTo(100 * 30 * 0.0035);
    expect(e.socialUsd).toBeGreaterThan(0);
    expect(e.totalUsd).toBeCloseTo(e.serpUsd + e.socialUsd);
    expect(e.totalIdr).toBeCloseTo(e.totalUsd * 16_000);
    expect(estimateApifyCost({ trackedKeywords: -1, socialAccounts: -1, postsPerAccount: -1, usdIdr: 1 }).totalUsd).toBe(0);
  });
});
