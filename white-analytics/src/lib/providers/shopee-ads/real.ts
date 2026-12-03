/**
 * Shopee Ads adapter (Open Platform v2), plain fetch with partner signing.
 * Campaign level only: Shopee has no ad groups or ads in its ads API, so
 * listAdGroups/listAds return [] and every row carries adGroupId/adId null.
 * The account id is the Shopee shop id.
 *
 * Signing checked against the Open Platform v2 authorization docs; ads paths
 * and metric names unverified (see request.ts). Belum diuji dengan akun nyata.
 */
import { ProviderError, type ProviderErrorCode } from "@/lib/action-result";
import type { AdsPlatformAdapter } from "@/lib/providers/ads-platform/types";
import {
  buildShopeeUrl,
  chunk,
  parseShopeeCampaigns,
  parseShopeePerformance,
  shopeeRanges,
  shopeeTimestamp,
} from "./request";
import type {
  ShopeeCampaignIdList,
  ShopeeCampaignPerformance,
  ShopeeCampaignSetting,
  ShopeeCredentials,
  ShopeeEnvelope,
} from "./types";

const PROVIDER = "shopee";

export function mapShopeeError(error: string | undefined): ProviderErrorCode {
  const e = (error ?? "").toLowerCase();
  if (e.includes("access_token") || e.includes("error_auth") || e.includes("expired")) return "TOKEN_EXPIRED";
  if (e.includes("permission") || e.includes("no_auth")) return "PERMISSION";
  if (e.includes("limit") || e.includes("busy")) return "RATE_LIMIT";
  if (e.includes("not_found")) return "NOT_FOUND";
  return "UNKNOWN";
}

/** One signed call. `shopId` + token make it a shop-level call; omit both for public calls. */
export async function shopeeFetch<T>(opts: {
  baseUrl: string;
  path: string;
  partnerId: string;
  partnerKey: string;
  accessToken?: string;
  shopId?: string;
  params?: Record<string, string | number>;
  body?: unknown;
}): Promise<ShopeeEnvelope<T> & Record<string, unknown>> {
  const url = buildShopeeUrl({ ...opts, timestamp: shopeeTimestamp() });
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.body === undefined ? "GET" : "POST",
      headers: opts.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  } catch (cause) {
    throw new ProviderError(PROVIDER, "NETWORK", "Gangguan jaringan saat menghubungi Shopee.", { cause });
  }
  const json = (await res.json().catch(() => null)) as (ShopeeEnvelope<T> & Record<string, unknown>) | null;
  if (!res.ok || !json || json.error) {
    throw new ProviderError(
      PROVIDER,
      mapShopeeError(json?.error),
      json?.message || json?.error || `Shopee API ${res.status}`,
    );
  }
  return json;
}

export function realShopeeAds(creds: ShopeeCredentials): AdsPlatformAdapter {
  const call = <T>(shopId: string, path: string, params: Record<string, string | number>) =>
    shopeeFetch<T>({ ...creds, shopId, path, params }).then((r) => r.response);

  async function campaignIds(shopId: string): Promise<string[]> {
    const ids: string[] = [];
    for (let offset = 0; offset < 5000; offset += 100) {
      const res = await call<ShopeeCampaignIdList>(shopId, "/api/v2/ads/get_product_level_campaign_id_list", {
        ad_type: "",
        offset,
        limit: 100,
      });
      ids.push(
        ...(res?.campaign_list ?? []).map((c) => String(c.campaign_id)).filter((x) => x && x !== "undefined"),
      );
      if (!res?.has_next_page) break;
    }
    return ids;
  }

  return {
    platform: "SHOPEE",
    live: true,
    deepestLevel: "campaign",
    async listCampaigns(shopId) {
      const ids = await campaignIds(shopId);
      const out: ShopeeCampaignSetting[] = [];
      for (const part of chunk(ids, 100)) {
        const res = await call<{ campaign_list?: ShopeeCampaignSetting[] }>(
          shopId,
          "/api/v2/ads/get_product_level_campaign_setting_info",
          {
            campaign_id_list: part.join(","),
            info_type_list: "1",
          },
        );
        out.push(...(res?.campaign_list ?? []));
      }
      return parseShopeeCampaigns(out);
    },
    async listAdGroups() {
      return [];
    },
    async listAds() {
      return [];
    },
    async getInsights(shopId, query) {
      const ids = await campaignIds(shopId);
      if (ids.length === 0) return [];
      const blocks: ShopeeCampaignPerformance[] = [];
      for (const range of shopeeRanges(query.since, query.until)) {
        for (const part of chunk(ids, 100)) {
          const res = await call<ShopeeCampaignPerformance[] | ShopeeCampaignPerformance>(
            shopId,
            "/api/v2/ads/get_product_campaign_daily_performance",
            { ...range, campaign_id_list: part.join(",") },
          );
          if (Array.isArray(res)) blocks.push(...res);
          else if (res) blocks.push(res);
        }
      }
      return parseShopeePerformance(blocks);
    },
  };
}
