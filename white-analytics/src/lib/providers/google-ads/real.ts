/**
 * Google Ads API adapter (REST searchStream + GAQL), plain fetch.
 *
 * Endpoint, version (v26) and request shape checked against
 * developers.google.com/google-ads/api on 2026-12-03.
 * Belum diuji dengan akun nyata.
 */
import { ProviderError, type ProviderErrorCode } from "@/lib/action-result";
import type { AdsPlatformAdapter } from "@/lib/providers/ads-platform/types";
import {
  GAQL_AD_GROUPS,
  GAQL_ADS,
  GAQL_CAMPAIGNS,
  buildInsightsGaql,
  googleAdsHeaders,
  parseAdGroups,
  parseAds,
  parseCampaigns,
  parseInsights,
  searchStreamUrl,
} from "./request";
import type { GoogleAdsCredentials, GoogleAdsErrorBody, SearchStreamBatch } from "./types";

const PROVIDER = "google-ads";
const TIMEOUT_MS = 30_000;

function mapStatus(httpStatus: number, status: string | undefined): ProviderErrorCode {
  if (httpStatus === 401 || status === "UNAUTHENTICATED") return "TOKEN_EXPIRED";
  if (httpStatus === 429 || status === "RESOURCE_EXHAUSTED") return "RATE_LIMIT";
  if (httpStatus === 403 || status === "PERMISSION_DENIED") return "PERMISSION";
  if (httpStatus === 404 || status === "NOT_FOUND") return "NOT_FOUND";
  return "UNKNOWN";
}

export function googleAdsError(httpStatus: number, body: unknown): ProviderError {
  const err = (body as GoogleAdsErrorBody | null)?.error;
  const detail = err?.details?.[0]?.errors?.[0]?.message;
  return new ProviderError(
    PROVIDER,
    mapStatus(httpStatus, err?.status),
    detail ?? err?.message ?? `Google Ads API ${httpStatus}`,
  );
}

async function searchStream(
  creds: GoogleAdsCredentials,
  customerId: string,
  query: string,
): Promise<SearchStreamBatch[]> {
  let res: Response;
  try {
    res = await fetch(searchStreamUrl(customerId), {
      method: "POST",
      headers: googleAdsHeaders(creds),
      body: JSON.stringify({ query }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (cause) {
    throw new ProviderError(PROVIDER, "NETWORK", "Gangguan jaringan saat menghubungi Google Ads.", { cause });
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // non-JSON body falls through to the status check
  }
  if (!res.ok) throw googleAdsError(res.status, json);
  return Array.isArray(json) ? (json as SearchStreamBatch[]) : [];
}

export function realGoogleAds(creds: GoogleAdsCredentials): AdsPlatformAdapter {
  return {
    platform: "GOOGLE",
    live: true,
    deepestLevel: "ad",
    async listCampaigns(customerId) {
      return parseCampaigns(await searchStream(creds, customerId, GAQL_CAMPAIGNS));
    },
    async listAdGroups(customerId) {
      return parseAdGroups(await searchStream(creds, customerId, GAQL_AD_GROUPS));
    },
    async listAds(customerId) {
      return parseAds(await searchStream(creds, customerId, GAQL_ADS));
    },
    async getInsights(customerId, query) {
      const level = query.level ?? "ad";
      return parseInsights(
        await searchStream(creds, customerId, buildInsightsGaql(level, query.since, query.until)),
        level,
      );
    },
  };
}
