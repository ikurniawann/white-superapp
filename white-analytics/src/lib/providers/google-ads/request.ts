/**
 * Pure request builders and parsers for the Google Ads REST API. No network,
 * no env: the real adapter, the OAuth route and the tests share them.
 *
 * Version checked against the release notes on 2026-12-03 (latest: v26.2,
 * released 2026-11-11; minor releases keep the major path segment).
 */
import type {
  AdsAd,
  AdsAdGroup,
  AdsCampaign,
  AdsInsightRow,
  AdsLevel,
  AdsStatus,
} from "@/lib/providers/ads-platform/types";
import type { GaqlRow, GoogleAdsCredentials, SearchStreamBatch } from "./types";

export const GOOGLE_ADS_API_VERSION = "v26";
export const GOOGLE_ADS_BASE = `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}`;
export const GOOGLE_ADS_SCOPE = "https://www.googleapis.com/auth/adwords";

/** "123-456-7890" → "1234567890". Returns null when it is not a 10-digit id. */
export function normalizeCustomerId(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/[\s-]/g, "");
  return /^\d{10}$/.test(digits) ? digits : null;
}

/** "customers/1234567890" → "1234567890". */
export function customerIdFromResourceName(name: string): string | null {
  const m = /^customers\/(\d+)$/.exec(name);
  return m ? m[1]! : null;
}

export function googleAdsHeaders(creds: GoogleAdsCredentials): Record<string, string> {
  const h: Record<string, string> = {
    Authorization: `Bearer ${creds.accessToken}`,
    "developer-token": creds.developerToken,
    "Content-Type": "application/json",
  };
  const login = normalizeCustomerId(creds.loginCustomerId);
  if (login) h["login-customer-id"] = login;
  return h;
}

export function searchStreamUrl(customerId: string): string {
  const cid = normalizeCustomerId(customerId);
  if (!cid) throw new Error(`Invalid Google Ads customer id: ${customerId}`);
  return `${GOOGLE_ADS_BASE}/customers/${cid}/googleAds:searchStream`;
}

export const LIST_ACCESSIBLE_CUSTOMERS_URL = `${GOOGLE_ADS_BASE}/customers:listAccessibleCustomers`;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export const GAQL_CAMPAIGNS =
  "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign_budget.amount_micros " +
  "FROM campaign WHERE campaign.status != 'REMOVED'";

export const GAQL_AD_GROUPS =
  "SELECT campaign.id, ad_group.id, ad_group.name, ad_group.status FROM ad_group WHERE ad_group.status != 'REMOVED'";

export const GAQL_ADS =
  "SELECT campaign.id, ad_group.id, ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.status " +
  "FROM ad_group_ad WHERE ad_group_ad.status != 'REMOVED'";

const METRICS =
  "metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value";

/** GAQL for daily metrics at one level. Dates must be ISO days (validated, never interpolated raw). */
export function buildInsightsGaql(level: AdsLevel, since: string, until: string): string {
  if (!ISO_DAY.test(since) || !ISO_DAY.test(until)) throw new Error("GAQL dates must be YYYY-MM-DD");
  const where = `segments.date BETWEEN '${since}' AND '${until}'`;
  if (level === "campaign")
    return `SELECT campaign.id, segments.date, ${METRICS} FROM campaign WHERE ${where}`;
  if (level === "adgroup")
    return `SELECT campaign.id, ad_group.id, segments.date, ${METRICS} FROM ad_group WHERE ${where}`;
  return `SELECT campaign.id, ad_group.id, ad_group_ad.ad.id, segments.date, ${METRICS} FROM ad_group_ad WHERE ${where}`;
}

function num(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : 0;
  return Number.isFinite(n) ? n : 0;
}

export function micros(v: string | undefined): number {
  return num(v) / 1_000_000;
}

export function mapGoogleStatus(s: string | undefined): AdsStatus {
  if (s === "ENABLED") return "ACTIVE";
  if (s === "REMOVED") return "ARCHIVED";
  return "PAUSED";
}

function rows(batches: SearchStreamBatch[]): GaqlRow[] {
  return batches.flatMap((b) => b.results ?? []);
}

export function parseCampaigns(batches: SearchStreamBatch[]): AdsCampaign[] {
  return rows(batches)
    .filter((r) => r.campaign?.id)
    .map((r) => {
      const type = r.campaign?.advertisingChannelType ?? "UNKNOWN";
      return {
        id: r.campaign!.id!,
        name: r.campaign?.name ?? r.campaign!.id!,
        objective: type,
        status: mapGoogleStatus(r.campaign?.status),
        dailyBudget: r.campaignBudget?.amountMicros != null ? micros(r.campaignBudget.amountMicros) : null,
        startTime: null,
        subtype: type === "PERFORMANCE_MAX" ? "PERFORMANCE_MAX" : null,
      };
    });
}

export function parseAdGroups(batches: SearchStreamBatch[]): AdsAdGroup[] {
  return rows(batches)
    .filter((r) => r.adGroup?.id && r.campaign?.id)
    .map((r) => ({
      id: r.adGroup!.id!,
      campaignId: r.campaign!.id!,
      name: r.adGroup?.name ?? r.adGroup!.id!,
      status: mapGoogleStatus(r.adGroup?.status),
      dailyBudget: null,
    }));
}

export function parseAds(batches: SearchStreamBatch[]): AdsAd[] {
  return rows(batches)
    .filter((r) => r.adGroupAd?.ad?.id && r.adGroup?.id && r.campaign?.id)
    .map((r) => ({
      id: r.adGroupAd!.ad!.id!,
      adGroupId: r.adGroup!.id!,
      campaignId: r.campaign!.id!,
      name: r.adGroupAd?.ad?.name || `Iklan ${r.adGroupAd!.ad!.id!}`,
      status: mapGoogleStatus(r.adGroupAd?.status),
      thumbnailUrl: null,
    }));
}

export function parseInsights(batches: SearchStreamBatch[], level: AdsLevel): AdsInsightRow[] {
  return rows(batches)
    .filter((r) => r.segments?.date)
    .map((r) => {
      const clicks = num(r.metrics?.clicks);
      const value = num(r.metrics?.conversionsValue);
      return {
        campaignId: r.campaign?.id ?? null,
        adGroupId: level === "campaign" ? null : (r.adGroup?.id ?? null),
        adId: level === "ad" ? (r.adGroupAd?.ad?.id ?? null) : null,
        date: r.segments!.date!,
        spend: micros(r.metrics?.costMicros),
        impressions: num(r.metrics?.impressions),
        reach: null,
        clicks,
        linkClicks: clicks,
        results: num(r.metrics?.conversions),
        resultType: "conversion",
        purchaseValue: value > 0 ? value : null,
      };
    });
}
