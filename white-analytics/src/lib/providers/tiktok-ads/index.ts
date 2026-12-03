/**
 * TikTok Ads adapter picker: real when the TikTok for Business app id + secret
 * are set AND the connection has a token; mock otherwise (and always inside a
 * demo client). Advertiser tokens do not expire, so there is no refresh.
 */
import { inDemoMode } from "@/lib/demo-mode";
import type { AdsPlatformAdapter } from "@/lib/providers/ads-platform/types";
import { mockTikTokAds } from "./mock";
import { realTikTokAds } from "./real";

export { mockTikTokAds, TIKTOK_ADS_BLUEPRINT } from "./mock";
export { realTikTokAds } from "./real";

export function isTikTokAdsConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !inDemoMode() && Boolean(env.TIKTOK_ADS_APP_ID && env.TIKTOK_ADS_APP_SECRET);
}

export function getTikTokAds(accessToken?: string | null): AdsPlatformAdapter {
  if (isTikTokAdsConfigured() && accessToken) return realTikTokAds(accessToken);
  return mockTikTokAds;
}
