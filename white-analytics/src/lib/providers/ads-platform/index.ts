/**
 * Ads adapter registry: one entry point for every ads channel. Returns the
 * real adapter when the platform credentials are set and the connection has a
 * token, the deterministic mock otherwise. Demo clients always get the mock
 * because each `is*Configured()` answers false in demo mode.
 */
import { getGoogleAds, isGoogleAdsConfigured } from "@/lib/providers/google-ads";
import { getMetaMarketing, isMetaConfigured } from "@/lib/providers/meta-marketing";
import { getShopeeAds, isShopeeConfigured } from "@/lib/providers/shopee-ads";
import { getTikTokAds, isTikTokAdsConfigured } from "@/lib/providers/tiktok-ads";
import { wrapMetaMarketing } from "./meta";
import type { AdPlatform, AdsAccountMeta, AdsPlatformAdapter } from "./types";

export * from "./types";
export { wrapMetaMarketing } from "./meta";

/** Are the app-level credentials for this platform set (and not in demo mode)? */
export function isAdsPlatformConfigured(platform: AdPlatform): boolean {
  switch (platform) {
    case "META":
      return isMetaConfigured();
    case "GOOGLE":
      return isGoogleAdsConfigured();
    case "TIKTOK":
      return isTikTokAdsConfigured();
    case "SHOPEE":
      return isShopeeConfigured();
  }
}

export function getAdsAdapter(
  platform: AdPlatform,
  token?: string | null,
  accountMeta: AdsAccountMeta = {},
): AdsPlatformAdapter {
  switch (platform) {
    case "META":
      return wrapMetaMarketing(getMetaMarketing(token), isMetaConfigured() && Boolean(token));
    case "GOOGLE":
      return getGoogleAds(token, { loginCustomerId: accountMeta.loginCustomerId });
    case "TIKTOK":
      return getTikTokAds(token);
    case "SHOPEE":
      return getShopeeAds(token);
  }
}
