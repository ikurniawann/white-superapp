/**
 * Platform-neutral ads adapter contract. Every ads channel (Meta, Google Ads,
 * TikTok Ads, Shopee Ads) maps its own API onto these shapes so sync, the
 * dashboard and reports read one format. Dates are ISO YYYY-MM-DD; money is in
 * the account currency (major units, e.g. rupiah).
 */
import type { AdPlatform } from "@/generated/prisma/client";

export type { AdPlatform };

export const AD_PLATFORMS = ["META", "GOOGLE", "TIKTOK", "SHOPEE"] as const satisfies readonly AdPlatform[];

/** Normalised status, same vocabulary as Meta: ACTIVE | PAUSED | ARCHIVED. */
export type AdsStatus = "ACTIVE" | "PAUSED" | "ARCHIVED";

export type AdsCampaign = {
  id: string;
  name: string;
  /** platform objective / channel type, kept verbatim (e.g. OUTCOME_SALES, SEARCH, PRODUCT_SALES) */
  objective: string;
  status: AdsStatus;
  dailyBudget: number | null;
  /** ISO datetime, null when the platform does not report one */
  startTime: string | null;
  /** finer campaign kind when it changes how metrics read, e.g. "GMV_MAX", "PERFORMANCE_MAX", "SHOPEE_PRODUCT" */
  subtype: string | null;
};

/** Meta "ad set", Google "ad group", TikTok "ad group". Shopee has none. */
export type AdsAdGroup = {
  id: string;
  campaignId: string;
  name: string;
  status: AdsStatus;
  dailyBudget: number | null;
};

export type AdsAd = {
  id: string;
  adGroupId: string;
  campaignId: string;
  name: string;
  status: AdsStatus;
  thumbnailUrl: string | null;
};

export type AdsLevel = "campaign" | "adgroup" | "ad";

export type AdsInsightRow = {
  /** null only for account-level rows (e.g. Shopee shop totals) */
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
  date: string;
  spend: number;
  impressions: number;
  /** unique reach when the platform reports it per day; null otherwise */
  reach: number | null;
  clicks: number;
  /** outbound/link clicks; platforms without the split report clicks here too */
  linkClicks: number;
  results: number;
  /** what `results` counts: purchase, conversion, order, link_click, lead … */
  resultType: string | null;
  /** attributed revenue: purchase value, conversions value, or GMV */
  purchaseValue: number | null;
};

export type AdsInsightsQuery = {
  since: string;
  until: string;
  /** defaults to the deepest level the platform supports */
  level?: AdsLevel;
};

export interface AdsPlatformAdapter {
  readonly platform: AdPlatform;
  /** true when this adapter calls the real API (false = deterministic mock) */
  readonly live: boolean;
  /** deepest level the platform reports (Shopee: "campaign") */
  readonly deepestLevel: AdsLevel;
  listCampaigns(accountId: string): Promise<AdsCampaign[]>;
  listAdGroups(accountId: string): Promise<AdsAdGroup[]>;
  listAds(accountId: string): Promise<AdsAd[]>;
  getInsights(accountId: string, query: AdsInsightsQuery): Promise<AdsInsightRow[]>;
}

/** Per-account extras the registry may need (e.g. Google Ads manager id). */
export type AdsAccountMeta = {
  loginCustomerId?: string | null;
};
