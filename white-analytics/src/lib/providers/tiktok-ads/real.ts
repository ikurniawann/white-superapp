/**
 * TikTok Marketing API v1.3 adapter, plain fetch with the `Access-Token`
 * header. Reads auction campaigns plus GMV Max campaigns (TikTok Shop /
 * Tokopedia), where GMV becomes purchaseValue.
 *
 * Paths checked against TikTok's official Business API SDK reference on
 * 2026-12-03 (see request.ts for the unverified field names).
 * Belum diuji dengan akun nyata.
 */
import { ProviderError, type ProviderErrorCode } from "@/lib/action-result";
import { lastDays } from "@/lib/providers/ads-platform/dates";
import type {
  AdsCampaign,
  AdsInsightRow,
  AdsLevel,
  AdsPlatformAdapter,
} from "@/lib/providers/ads-platform/types";
import {
  TIKTOK_PAGE_SIZE,
  buildGmvMaxReportParams,
  buildReportParams,
  dailyBudgetOf,
  mapTikTokStatus,
  parseGmvMaxRows,
  parseReportRows,
  splitDateRange,
  tiktokUrl,
} from "./request";
import type {
  TikTokAd,
  TikTokAdGroup,
  TikTokCampaign,
  TikTokEnvelope,
  TikTokListData,
  TikTokReportRow,
} from "./types";

const PROVIDER = "tiktok-ads";
const MAX_PAGES = 20;

/** TikTok business error codes → ProviderErrorCode (codes from the public error list; not all verified). */
function mapCode(code: number | undefined): ProviderErrorCode {
  if (code === 40100 || code === 40133) return "RATE_LIMIT";
  if (code === 40102 || code === 40104 || code === 40105) return "TOKEN_EXPIRED";
  if (code === 40001 || code === 40300 || code === 40301) return "PERMISSION";
  return "UNKNOWN";
}

export async function tiktokFetch<T>(
  url: string,
  init: RequestInit & { accessToken?: string } = {},
): Promise<T> {
  const { accessToken, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(url, {
      ...rest,
      headers: {
        ...(accessToken ? { "Access-Token": accessToken } : {}),
        ...(headers as Record<string, string> | undefined),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  } catch (cause) {
    throw new ProviderError(PROVIDER, "NETWORK", "Gangguan jaringan saat menghubungi TikTok.", { cause });
  }
  const json = (await res.json().catch(() => null)) as TikTokEnvelope<T> | null;
  if (!res.ok || !json || json.code !== 0) {
    throw new ProviderError(PROVIDER, mapCode(json?.code), json?.message ?? `TikTok API ${res.status}`);
  }
  return json.data as T;
}

async function listAll<T>(
  token: string,
  path: string,
  params: Record<string, string | number>,
): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const data = await tiktokFetch<TikTokListData<T>>(
      tiktokUrl(path, { ...params, page, page_size: TIKTOK_PAGE_SIZE }),
      { accessToken: token },
    );
    out.push(...(data?.list ?? []));
    const total = data?.page_info?.total_page ?? 1;
    if (page >= total) break;
  }
  return out;
}

async function storeIds(token: string, advertiserId: string): Promise<string[]> {
  type Store = { store_id?: string; id?: string };
  const data = await tiktokFetch<{ store_list?: Store[]; list?: Store[] }>(
    tiktokUrl("/gmv_max/store/list/", { advertiser_id: advertiserId }),
    {
      accessToken: token,
    },
  );
  return (data?.store_list ?? data?.list ?? [])
    .map((s) => s.store_id ?? s.id)
    .filter((x): x is string => Boolean(x));
}

/** GMV Max rows for an advertiser; an account without a shop simply has none. */
async function gmvMaxRows(
  token: string,
  advertiserId: string,
  since: string,
  until: string,
): Promise<AdsInsightRow[]> {
  let stores: string[];
  try {
    stores = await storeIds(token, advertiserId);
  } catch {
    return []; // no TikTok Shop / no GMV Max permission
  }
  if (stores.length === 0) return [];
  const out: AdsInsightRow[] = [];
  for (const store of stores) {
    for (const range of splitDateRange(since, until)) {
      for (let page = 1; page <= MAX_PAGES; page++) {
        const data = await tiktokFetch<TikTokListData<TikTokReportRow>>(
          tiktokUrl("/gmv_max/report/get/", buildGmvMaxReportParams(advertiserId, [store], range, page)),
          { accessToken: token },
        );
        out.push(...parseGmvMaxRows(data?.list ?? []));
        if (page >= (data?.page_info?.total_page ?? 1)) break;
      }
    }
  }
  return out;
}

export function realTikTokAds(accessToken: string): AdsPlatformAdapter {
  return {
    platform: "TIKTOK",
    live: true,
    deepestLevel: "ad",
    async listCampaigns(advertiserId) {
      const raw = await listAll<TikTokCampaign>(accessToken, "/campaign/get/", {
        advertiser_id: advertiserId,
      });
      const campaigns: AdsCampaign[] = raw
        .filter((c) => c.campaign_id)
        .map((c) => ({
          id: c.campaign_id!,
          name: c.campaign_name ?? c.campaign_id!,
          objective: c.objective_type ?? "UNKNOWN",
          status: mapTikTokStatus(c.operation_status, c.secondary_status),
          dailyBudget: dailyBudgetOf(c.budget, c.budget_mode),
          startTime: c.create_time ?? null,
          subtype: null,
        }));
      // TODO(unverified): GMV Max campaigns may be missing from /campaign/get/. Add the ids that
      // the GMV Max report knows about so their spend and GMV have a campaign row to attach to.
      const { since, until } = lastDays(30);
      const gmvIds = new Set(
        (await gmvMaxRows(accessToken, advertiserId, since, until)).map((r) => r.campaignId!),
      );
      for (const c of campaigns) if (gmvIds.has(c.id)) c.subtype = "GMV_MAX";
      for (const id of gmvIds) {
        if (campaigns.some((c) => c.id === id)) continue;
        campaigns.push({
          id,
          name: `GMV Max ${id}`,
          objective: "GMV_MAX",
          status: "ACTIVE",
          dailyBudget: null,
          startTime: null,
          subtype: "GMV_MAX",
        });
      }
      return campaigns;
    },
    async listAdGroups(advertiserId) {
      const raw = await listAll<TikTokAdGroup>(accessToken, "/adgroup/get/", { advertiser_id: advertiserId });
      return raw
        .filter((g) => g.adgroup_id && g.campaign_id)
        .map((g) => ({
          id: g.adgroup_id!,
          campaignId: g.campaign_id!,
          name: g.adgroup_name ?? g.adgroup_id!,
          status: mapTikTokStatus(g.operation_status, g.secondary_status),
          dailyBudget: dailyBudgetOf(g.budget, g.budget_mode),
        }));
    },
    async listAds(advertiserId) {
      const raw = await listAll<TikTokAd>(accessToken, "/ad/get/", { advertiser_id: advertiserId });
      return raw
        .filter((a) => a.ad_id && a.adgroup_id && a.campaign_id)
        .map((a) => ({
          id: a.ad_id!,
          adGroupId: a.adgroup_id!,
          campaignId: a.campaign_id!,
          name: a.ad_name ?? a.ad_id!,
          status: mapTikTokStatus(a.operation_status, a.secondary_status),
          thumbnailUrl: null,
        }));
    },
    async getInsights(advertiserId, query) {
      const level: AdsLevel = query.level ?? "ad";
      const auction: AdsInsightRow[] = [];
      for (const range of splitDateRange(query.since, query.until)) {
        for (let page = 1; page <= MAX_PAGES; page++) {
          const data = await tiktokFetch<TikTokListData<TikTokReportRow>>(
            tiktokUrl("/report/integrated/get/", buildReportParams(advertiserId, range, level, page)),
            { accessToken },
          );
          auction.push(...parseReportRows(data?.list ?? [], level));
          if (page >= (data?.page_info?.total_page ?? 1)) break;
        }
      }
      const gmv = await gmvMaxRows(accessToken, advertiserId, query.since, query.until);
      // Never count a GMV Max campaign twice if the auction report also returns it.
      const gmvIds = new Set(gmv.map((r) => r.campaignId));
      return [...auction.filter((r) => !r.campaignId || !gmvIds.has(r.campaignId)), ...gmv];
    },
  };
}
