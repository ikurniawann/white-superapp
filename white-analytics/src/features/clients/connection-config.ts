import "server-only";
import { googleConfigured } from "@/lib/providers/google-oauth";
import { metaConfigured } from "@/lib/providers/meta-oauth";
import { isGoogleAdsConfigured } from "@/lib/providers/google-ads";
import { isShopeeConfigured } from "@/lib/providers/shopee-ads";
import { isTikTokAdsConfigured } from "@/lib/providers/tiktok-ads";
import { isTikTokConfigured } from "@/lib/providers/tiktok";
import type { CardProvider } from "@/features/clients/connection-providers";

/**
 * Whether each connection card can start a real authorization. False shows
 * the "simulate" button instead. Honours demo mode through each provider check.
 */
export function getConnectionConfigured(): Record<CardProvider, boolean> {
  return {
    META: metaConfigured(),
    TIKTOK: isTikTokConfigured(),
    GOOGLE: googleConfigured(),
    GOOGLE_ADS: isGoogleAdsConfigured(),
    TIKTOK_ADS: isTikTokAdsConfigured(),
    SHOPEE: isShopeeConfigured(),
  };
}
