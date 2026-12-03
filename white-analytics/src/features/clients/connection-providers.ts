/**
 * Registry of the connection cards shown in client settings and in the client
 * wizard. Pure and client-safe: the "configured" flag is computed on the
 * server (connection-config.ts) and passed in as a prop.
 */
import type { AdPlatform, ConnectionProvider } from "@/generated/prisma/client";
import {
  parseAdConnectionMeta,
  type AdConnectionAccount,
} from "@/lib/providers/ads-platform/connection-meta";

export const CARD_PROVIDERS = [
  "META",
  "TIKTOK",
  "GOOGLE",
  "GOOGLE_ADS",
  "TIKTOK_ADS",
  "SHOPEE",
] as const satisfies readonly ConnectionProvider[];
export type CardProvider = (typeof CARD_PROVIDERS)[number];

export type ConnectionIcon = "meta" | "google" | "google-ads" | "tiktok" | "shopee";

export type ConnectionProviderDef = {
  provider: CardProvider;
  title: string;
  description: string;
  connectLabel: string;
  icon: ConnectionIcon;
  /** URL segment under /api/connections and the value of ?connected= */
  slug: string;
  /** what the access lets us read, shown under the card */
  scopesLabel: string;
  /** shown after a successful authorization */
  connectedMessage: string;
  /** the ad platform this connection feeds, if any */
  adPlatform: AdPlatform | null;
};

export const CONNECTION_PROVIDERS: Record<CardProvider, ConnectionProviderDef> = {
  META: {
    provider: "META",
    title: "Meta (Facebook & Instagram)",
    description: "Akun Instagram Business, Halaman Facebook, dan akun Meta Ads.",
    connectLabel: "Hubungkan Meta",
    icon: "meta",
    slug: "meta",
    scopesLabel: "Baca insight Instagram dan Facebook, baca iklan Meta, terbitkan post.",
    connectedMessage: "Meta berhasil dihubungkan.",
    adPlatform: "META",
  },
  TIKTOK: {
    provider: "TIKTOK",
    title: "TikTok",
    description: "Akun TikTok klien untuk menerbitkan video dan foto dari composer.",
    connectLabel: "Hubungkan TikTok",
    icon: "tiktok",
    slug: "tiktok",
    scopesLabel: "Baca profil dasar akun TikTok, terbitkan video dan foto.",
    connectedMessage: "TikTok berhasil dihubungkan.",
    adPlatform: null,
  },
  GOOGLE: {
    provider: "GOOGLE",
    title: "Google (Search Console & GA4)",
    description: "Properti Search Console dan properti GA4.",
    connectLabel: "Hubungkan Google",
    icon: "google",
    slug: "google",
    scopesLabel: "Baca data Search Console dan GA4.",
    connectedMessage: "Google berhasil dihubungkan.",
    adPlatform: null,
  },
  GOOGLE_ADS: {
    provider: "GOOGLE_ADS",
    title: "Google Ads",
    description: "Akun Google Ads klien, termasuk akun di bawah MCC agency.",
    connectLabel: "Hubungkan Google Ads",
    icon: "google-ads",
    slug: "google-ads",
    scopesLabel: "Baca campaign, grup iklan, dan performa Google Ads.",
    connectedMessage: "Google Ads berhasil dihubungkan.",
    adPlatform: "GOOGLE",
  },
  TIKTOK_ADS: {
    provider: "TIKTOK_ADS",
    title: "TikTok Ads",
    description: "Akun iklan TikTok, termasuk campaign GMV Max untuk TikTok Shop dan Tokopedia.",
    connectLabel: "Hubungkan TikTok Ads",
    icon: "tiktok",
    slug: "tiktok-ads",
    scopesLabel: "Baca campaign, grup iklan, dan laporan TikTok Ads.",
    connectedMessage: "TikTok Ads berhasil dihubungkan.",
    adPlatform: "TIKTOK",
  },
  SHOPEE: {
    provider: "SHOPEE",
    title: "Shopee Ads",
    description: "Iklan toko Shopee klien. Data tersedia sampai level campaign.",
    connectLabel: "Hubungkan toko Shopee",
    icon: "shopee",
    slug: "shopee",
    scopesLabel: "Baca performa iklan toko. Izin toko berlaku sampai satu tahun.",
    connectedMessage: "Toko Shopee berhasil dihubungkan.",
    adPlatform: "SHOPEE",
  },
};

export function isCardProvider(v: string): v is CardProvider {
  return (CARD_PROVIDERS as readonly string[]).includes(v);
}

export function connectStartPath(provider: CardProvider, slug: string): string {
  return `/api/connections/${CONNECTION_PROVIDERS[provider].slug}/start?client=${encodeURIComponent(slug)}`;
}

/** `?connected=google-ads` → "GOOGLE_ADS". */
export function providerFromConnectedParam(v: string | undefined): CardProvider | null {
  if (!v) return null;
  return CARD_PROVIDERS.find((p) => CONNECTION_PROVIDERS[p].slug === v) ?? null;
}

/** Which connection an ad account of this platform attaches to. */
export const AD_PLATFORM_PROVIDER: Record<AdPlatform, CardProvider> = {
  META: "META",
  GOOGLE: "GOOGLE_ADS",
  TIKTOK: "TIKTOK_ADS",
  SHOPEE: "SHOPEE",
};

/** Ad platforms in display order, with the label used in pickers and badges. */
export const AD_PLATFORM_LABEL: Record<AdPlatform, string> = {
  META: "Meta Ads",
  GOOGLE: "Google Ads",
  TIKTOK: "TikTok Ads",
  SHOPEE: "Shopee Ads",
};

/** What the ad account id looks like on each platform (input placeholder). */
export const AD_ACCOUNT_PLACEHOLDER: Record<AdPlatform, string> = {
  META: "act_1234567890",
  GOOGLE: "123-456-7890",
  TIKTOK: "7123456789012345678",
  SHOPEE: "123456789",
};

/** Demo account id written by "Simulasikan koneksi". */
export function demoAccountId(provider: CardProvider): string {
  return `demo-${CONNECTION_PROVIDERS[provider].slug}`;
}

/**
 * Normalises a typed ad account id per platform: Google drops the dashes,
 * the others stay as typed (Meta ids keep whatever prefix the user entered).
 */
export function normalizeAdAccountId(platform: AdPlatform, raw: string): string {
  const v = raw.trim();
  if (platform === "GOOGLE") return v.replace(/[\s-]/g, "");
  return v;
}

/** Picker options per ad platform from the matching connections' meta (deduplicated by id). */
export function adAccountOptionsFrom(
  connections: { provider: ConnectionProvider; meta: unknown }[],
): Record<AdPlatform, AdConnectionAccount[]> {
  const out: Record<AdPlatform, AdConnectionAccount[]> = { META: [], GOOGLE: [], TIKTOK: [], SHOPEE: [] };
  for (const platform of Object.keys(out) as AdPlatform[]) {
    const seen = new Set<string>();
    for (const c of connections) {
      if (c.provider !== AD_PLATFORM_PROVIDER[platform]) continue;
      for (const a of parseAdConnectionMeta(c.meta)?.accounts ?? []) {
        if (seen.has(a.id)) continue;
        seen.add(a.id);
        out[platform].push(a);
      }
    }
  }
  return out;
}
