/**
 * Shopee Ads adapter picker: real when the partner id + key are set AND the
 * connection has a token; mock otherwise (and always inside a demo client).
 * The API region comes from SHOPEE_REGION (saved with the credentials in Setup).
 */
import { inDemoMode } from "@/lib/demo-mode";
import type { AdsPlatformAdapter } from "@/lib/providers/ads-platform/types";
import { mockShopeeAds } from "./mock";
import { realShopeeAds } from "./real";
import { shopeeBaseUrl } from "./request";

export { mockShopeeAds, SHOPEE_ADS_BLUEPRINT } from "./mock";
export { realShopeeAds } from "./real";
export { SHOPEE_REGIONS, SHOPEE_REGION_KEYS, isShopeeRegion, shopeeBaseUrl, shopeeSign } from "./request";

export function isShopeeConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !inDemoMode() && Boolean(env.SHOPEE_PARTNER_ID && env.SHOPEE_PARTNER_KEY);
}

export function shopeePartner(env: Record<string, string | undefined> = process.env) {
  return {
    partnerId: env.SHOPEE_PARTNER_ID ?? "",
    partnerKey: env.SHOPEE_PARTNER_KEY ?? "",
    baseUrl: shopeeBaseUrl(env.SHOPEE_REGION),
  };
}

export function getShopeeAds(accessToken?: string | null): AdsPlatformAdapter {
  if (isShopeeConfigured() && accessToken) return realShopeeAds({ ...shopeePartner(), accessToken });
  return mockShopeeAds;
}
