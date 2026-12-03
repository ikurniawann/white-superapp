/**
 * Google Ads adapter picker: real when the workspace Google OAuth client and
 * the developer token are set AND the connection has a token; mock otherwise
 * (and always inside a demo client).
 */
import { inDemoMode } from "@/lib/demo-mode";
import type { AdsPlatformAdapter } from "@/lib/providers/ads-platform/types";
import { mockGoogleAds } from "./mock";
import { realGoogleAds } from "./real";

export { mockGoogleAds, GOOGLE_ADS_BLUEPRINT } from "./mock";
export { realGoogleAds } from "./real";
export { GOOGLE_ADS_API_VERSION, GOOGLE_ADS_SCOPE, normalizeCustomerId } from "./request";

export function isGoogleAdsConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return (
    !inDemoMode() &&
    Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_ADS_DEVELOPER_TOKEN)
  );
}

export function getGoogleAds(
  accessToken?: string | null,
  opts: { loginCustomerId?: string | null } = {},
): AdsPlatformAdapter {
  if (isGoogleAdsConfigured() && accessToken) {
    return realGoogleAds({
      accessToken,
      developerToken: process.env.GOOGLE_ADS_DEVELOPER_TOKEN!,
      loginCustomerId: opts.loginCustomerId ?? process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID ?? null,
    });
  }
  return mockGoogleAds;
}
