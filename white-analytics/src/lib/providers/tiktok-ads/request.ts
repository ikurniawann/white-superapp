/**
 * Pure request builders and parsers for the TikTok Marketing API v1.3. No
 * network, no env.
 *
 * Paths and parameter names checked on 2026-12-03 against TikTok's official
 * Business API SDK reference (github.com/tiktok/tiktok-business-api-sdk):
 * /campaign/get/, /adgroup/get/, /ad/get/, /report/integrated/get/,
 * /gmv_max/report/get/ (advertiser_id, store_ids, dimensions, metrics,
 * start_date, end_date, page, page_size), /gmv_max/store/list/,
 * /oauth2/access_token/ (app_id, secret, auth_code), /oauth2/advertiser/get/.
 * Unverified: metric names `total_complete_payment_rate` (purchase value) and
 * the GMV Max metrics `cost`/`gross_revenue`/`orders` (taken from connector
 * references, the portal docs could not be fetched), and the response field
 * names of /gmv_max/store/list/.
 */
import type { AdsInsightRow, AdsLevel, AdsStatus } from "@/lib/providers/ads-platform/types";
import { splitDateRange as splitRange } from "@/lib/providers/ads-platform/dates";
import type { TikTokReportRow } from "./types";

export const TIKTOK_ADS_BASE = "https://business-api.tiktok.com/open_api/v1.3";
export const TIKTOK_ADS_AUTH_URL = "https://business-api.tiktok.com/portal/auth";

/** Day-level reports accept at most 30 days per request. */
export const TIKTOK_MAX_DAYS = 30;
export const TIKTOK_PAGE_SIZE = 1000;

export function buildTikTokAdsAuthUrl(opts: { appId: string; state: string; redirectUri: string }): string {
  const url = new URL(TIKTOK_ADS_AUTH_URL);
  url.searchParams.set("app_id", opts.appId);
  url.searchParams.set("state", opts.state);
  url.searchParams.set("redirect_uri", opts.redirectUri);
  return url.toString();
}

export function tiktokUrl(path: string, params: Record<string, string | number>): string {
  const url = new URL(`${TIKTOK_ADS_BASE}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  return url.toString();
}

/** Split an inclusive ISO range into windows of at most `maxDays` days (default: TikTok's 30). */
export function splitDateRange(
  since: string,
  until: string,
  maxDays = TIKTOK_MAX_DAYS,
): { since: string; until: string }[] {
  return splitRange(since, until, maxDays);
}

const DATA_LEVEL: Record<AdsLevel, string> = {
  campaign: "AUCTION_CAMPAIGN",
  adgroup: "AUCTION_ADGROUP",
  ad: "AUCTION_AD",
};
const ID_DIMENSION: Record<AdsLevel, string> = {
  campaign: "campaign_id",
  adgroup: "adgroup_id",
  ad: "ad_id",
};

/** Metrics requested from /report/integrated/get/. Attribute fields carry the parent ids. */
export function reportMetrics(level: AdsLevel): string[] {
  const base = [
    "spend",
    "impressions",
    "reach",
    "clicks",
    "conversion",
    "complete_payment",
    "total_complete_payment_rate",
  ];
  if (level === "adgroup") return [...base, "campaign_id"];
  if (level === "ad") return [...base, "campaign_id", "adgroup_id"];
  return base;
}

export function buildReportParams(
  advertiserId: string,
  range: { since: string; until: string },
  level: AdsLevel,
  page = 1,
): Record<string, string | number> {
  return {
    advertiser_id: advertiserId,
    report_type: "BASIC",
    data_level: DATA_LEVEL[level],
    dimensions: JSON.stringify([ID_DIMENSION[level], "stat_time_day"]),
    metrics: JSON.stringify(reportMetrics(level)),
    start_date: range.since,
    end_date: range.until,
    page,
    page_size: TIKTOK_PAGE_SIZE,
  };
}

export const GMV_MAX_METRICS = ["cost", "gross_revenue", "orders"] as const;

export function buildGmvMaxReportParams(
  advertiserId: string,
  storeIds: string[],
  range: { since: string; until: string },
  page = 1,
): Record<string, string | number> {
  return {
    advertiser_id: advertiserId,
    store_ids: JSON.stringify(storeIds),
    dimensions: JSON.stringify(["campaign_id", "stat_time_day"]),
    metrics: JSON.stringify(GMV_MAX_METRICS),
    start_date: range.since,
    end_date: range.until,
    page,
    page_size: TIKTOK_PAGE_SIZE,
  };
}

function num(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : 0;
  return Number.isFinite(n) ? n : 0;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 && v !== "-" ? v : typeof v === "number" ? String(v) : null;
}

export function mapTikTokStatus(operation: string | undefined, secondary?: string): AdsStatus {
  if (operation === "DELETE" || secondary?.includes("DELETE")) return "ARCHIVED";
  if (operation === "ENABLE") return "ACTIVE";
  return "PAUSED";
}

/** Daily budget only when the budget mode is daily; lifetime budgets have no daily figure. */
export function dailyBudgetOf(budget: unknown, mode: string | undefined): number | null {
  if (mode !== "BUDGET_MODE_DAY" && mode !== "BUDGET_MODE_DYNAMIC_DAILY_BUDGET") return null;
  const b = num(budget);
  return b > 0 ? b : null;
}

export function parseReportRows(rows: TikTokReportRow[], level: AdsLevel): AdsInsightRow[] {
  const out: AdsInsightRow[] = [];
  for (const r of rows) {
    const d = r.dimensions ?? {};
    const m = r.metrics ?? {};
    const date = str(d.stat_time_day)?.slice(0, 10);
    if (!date) continue;
    const clicks = num(m.clicks);
    const value = num(m.total_complete_payment_rate);
    const reach = m.reach == null ? null : num(m.reach);
    out.push({
      campaignId: level === "campaign" ? str(d.campaign_id) : str(m.campaign_id),
      adGroupId: level === "adgroup" ? str(d.adgroup_id) : level === "ad" ? str(m.adgroup_id) : null,
      adId: level === "ad" ? str(d.ad_id) : null,
      date,
      spend: num(m.spend),
      impressions: num(m.impressions),
      reach,
      clicks,
      linkClicks: clicks,
      results: num(m.conversion),
      resultType: "conversion",
      purchaseValue: value > 0 ? value : null,
    });
  }
  return out;
}

/** GMV Max rows: campaign level only; GMV becomes purchaseValue, orders the result. */
export function parseGmvMaxRows(rows: TikTokReportRow[]): AdsInsightRow[] {
  const out: AdsInsightRow[] = [];
  for (const r of rows) {
    const d = r.dimensions ?? {};
    const m = r.metrics ?? {};
    const date = str(d.stat_time_day)?.slice(0, 10);
    const campaignId = str(d.campaign_id);
    if (!date || !campaignId) continue;
    const gmv = num(m.gross_revenue);
    out.push({
      campaignId,
      adGroupId: null,
      adId: null,
      date,
      spend: num(m.cost),
      impressions: 0,
      reach: null,
      clicks: 0,
      linkClicks: 0,
      results: num(m.orders),
      resultType: "order",
      purchaseValue: gmv > 0 ? gmv : null,
    });
  }
  return out;
}
