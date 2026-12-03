/**
 * Pure helpers for the Shopee Open Platform v2: request signing, URLs, date
 * format and response parsing. No network, no env.
 *
 * Signing rule (Open Platform v2 authorization docs): sign = hex HMAC-SHA256
 * with the partner key over partner_id + path + timestamp, plus access_token +
 * shop_id for shop-level calls. Paths used: /api/v2/shop/auth_partner,
 * /api/v2/auth/token/get, /api/v2/auth/access_token/get,
 * /api/v2/public/get_shops_by_partner, /api/v2/shop/get_shop_info,
 * /api/v2/ads/get_product_level_campaign_id_list,
 * /api/v2/ads/get_product_level_campaign_setting_info,
 * /api/v2/ads/get_product_campaign_daily_performance.
 * Unverified: the Shopee portal pages could not be fetched on 2026-12-03; the
 * ads paths and metric names (impression, clicks, expense, broad_gmv,
 * broad_order) were cross-checked only against connector references.
 */
import { createHmac } from "node:crypto";
import { splitDateRange } from "@/lib/providers/ads-platform/dates";
import type { AdsCampaign, AdsInsightRow, AdsStatus } from "@/lib/providers/ads-platform/types";
import type { ShopeeCampaignPerformance, ShopeeCampaignSetting } from "./types";

export const SHOPEE_REGIONS = {
  global: { label: "Global (Indonesia, Asia Tenggara, Taiwan)", baseUrl: "https://partner.shopeemobile.com" },
  br: { label: "Brasil", baseUrl: "https://openplatform.shopee.com.br" },
  cn: { label: "China (seller lintas negara)", baseUrl: "https://openplatform.shopee.cn" },
  test: { label: "Sandbox (uji coba)", baseUrl: "https://partner.test-stable.shopeemobile.com" },
} as const;

export type ShopeeRegion = keyof typeof SHOPEE_REGIONS;
export const SHOPEE_REGION_KEYS = Object.keys(SHOPEE_REGIONS) as ShopeeRegion[];

export function isShopeeRegion(v: unknown): v is ShopeeRegion {
  return typeof v === "string" && (SHOPEE_REGION_KEYS as string[]).includes(v);
}

export function shopeeBaseUrl(region: string | null | undefined): string {
  return SHOPEE_REGIONS[isShopeeRegion(region) ? region : "global"].baseUrl;
}

export function shopeeSign(opts: {
  partnerKey: string;
  partnerId: string | number;
  path: string;
  timestamp: number;
  accessToken?: string;
  shopId?: string | number;
}): string {
  const base = `${opts.partnerId}${opts.path}${opts.timestamp}${opts.accessToken ?? ""}${opts.shopId ?? ""}`;
  return createHmac("sha256", opts.partnerKey).update(base).digest("hex");
}

/** Unix seconds, the unit Shopee signs and checks (±5 minutes). */
export function shopeeTimestamp(now: number = Date.now()): number {
  return Math.floor(now / 1000);
}

export function buildShopeeUrl(opts: {
  baseUrl: string;
  path: string;
  partnerId: string;
  partnerKey: string;
  timestamp: number;
  accessToken?: string;
  shopId?: string;
  params?: Record<string, string | number>;
}): string {
  const url = new URL(`${opts.baseUrl}${opts.path}`);
  url.searchParams.set("partner_id", opts.partnerId);
  url.searchParams.set("timestamp", String(opts.timestamp));
  if (opts.accessToken) url.searchParams.set("access_token", opts.accessToken);
  if (opts.shopId) url.searchParams.set("shop_id", opts.shopId);
  url.searchParams.set(
    "sign",
    shopeeSign({
      partnerKey: opts.partnerKey,
      partnerId: opts.partnerId,
      path: opts.path,
      timestamp: opts.timestamp,
      accessToken: opts.accessToken,
      shopId: opts.shopId,
    }),
  );
  for (const [k, v] of Object.entries(opts.params ?? {})) url.searchParams.set(k, String(v));
  return url.toString();
}

export const SHOPEE_AUTH_PATH = "/api/v2/shop/auth_partner";

/** Shop authorization link. Shopee appends `code` and `shop_id` to `redirect`. */
export function buildShopeeAuthUrl(opts: {
  baseUrl: string;
  partnerId: string;
  partnerKey: string;
  redirect: string;
  timestamp: number;
}): string {
  return buildShopeeUrl({
    baseUrl: opts.baseUrl,
    path: SHOPEE_AUTH_PATH,
    partnerId: opts.partnerId,
    partnerKey: opts.partnerKey,
    timestamp: opts.timestamp,
    params: { redirect: opts.redirect },
  });
}

/** "2026-01-05" → "05-01-2026" (Shopee ads date format). */
export function toShopeeDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}-${m}-${y}`;
}

/** "05-01-2026" → "2026-01-05"; null on anything else. */
export function fromShopeeDate(v: string | undefined): string | null {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(v ?? "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** Shopee's ads reports take at most one month per request; 30 days keeps us inside. */
export const SHOPEE_MAX_DAYS = 30;

export function shopeeRanges(since: string, until: string): { start_date: string; end_date: string }[] {
  return splitDateRange(since, until, SHOPEE_MAX_DAYS).map((r) => ({
    start_date: toShopeeDate(r.since),
    end_date: toShopeeDate(r.until),
  }));
}

export function mapShopeeStatus(s: string | undefined): AdsStatus {
  if (s === "ongoing") return "ACTIVE";
  if (s === "ended" || s === "deleted" || s === "closed") return "ARCHIVED";
  return "PAUSED";
}

export function parseShopeeCampaigns(settings: ShopeeCampaignSetting[]): AdsCampaign[] {
  return settings
    .filter((s) => s.campaign_id != null)
    .map((s) => {
      const info = s.common_info ?? {};
      const start = info.campaign_duration?.start_time;
      return {
        id: String(s.campaign_id),
        name: info.ad_name || `Iklan ${s.campaign_id}`,
        objective: info.ad_type ? `SHOPEE_${info.ad_type.toUpperCase()}` : "SHOPEE_PRODUCT",
        status: mapShopeeStatus(info.campaign_status),
        // campaign_budget may be daily or total depending on the setting; left out until verified.
        dailyBudget: null,
        startTime: start ? new Date(start * 1000).toISOString() : null,
        subtype: "SHOPEE_PRODUCT",
      };
    });
}

/** Campaign-level daily rows. Broad attribution: GMV → purchaseValue, orders → results. */
export function parseShopeePerformance(blocks: ShopeeCampaignPerformance[]): AdsInsightRow[] {
  const out: AdsInsightRow[] = [];
  for (const b of blocks) {
    for (const c of b.campaign_list ?? []) {
      if (c.campaign_id == null) continue;
      for (const m of c.metrics_list ?? []) {
        const date = fromShopeeDate(m.date);
        if (!date) continue;
        const clicks = Number(m.clicks ?? 0);
        const gmv = Number(m.broad_gmv ?? 0);
        out.push({
          campaignId: String(c.campaign_id),
          adGroupId: null,
          adId: null,
          date,
          spend: Number(m.expense ?? 0),
          impressions: Number(m.impression ?? 0),
          reach: null,
          clicks,
          linkClicks: clicks,
          results: Number(m.broad_order ?? 0),
          resultType: "order",
          purchaseValue: gmv > 0 ? gmv : null,
        });
      }
    }
  }
  return out;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
