/**
 * Shopee shop authorization: auth_partner link → code + shop_id → access token
 * (about 4 hours) and refresh token (about 30 days). Shopee rotates the
 * refresh token on every refresh, so callers must store the new one.
 *
 * Paths and signing follow the Open Platform v2 authorization docs.
 * Belum diuji dengan akun nyata.
 */
import { ProviderError } from "@/lib/action-result";
import { shopeeFetch } from "./real";
import type { ShopeeTokenResponse } from "./types";

export { buildShopeeAuthUrl, shopeeBaseUrl, shopeeTimestamp } from "./request";

export type ShopeeTokens = { accessToken: string; refreshToken: string; expiresIn: number | null };

function toTokens(r: ShopeeTokenResponse): ShopeeTokens {
  if (!r.access_token || !r.refresh_token)
    throw new ProviderError("shopee", "UNKNOWN", "Shopee tidak mengirim token.");
  return {
    accessToken: r.access_token,
    refreshToken: r.refresh_token,
    expiresIn: typeof r.expire_in === "number" ? r.expire_in : null,
  };
}

type PartnerCreds = { baseUrl: string; partnerId: string; partnerKey: string };

export async function exchangeShopeeCode(
  opts: PartnerCreds & { code: string; shopId: string },
): Promise<ShopeeTokens> {
  const res = await shopeeFetch<never>({
    ...opts,
    path: "/api/v2/auth/token/get",
    body: { code: opts.code, shop_id: Number(opts.shopId), partner_id: Number(opts.partnerId) },
  });
  return toTokens(res as ShopeeTokenResponse);
}

export async function refreshShopeeToken(
  opts: PartnerCreds & { refreshToken: string; shopId: string },
): Promise<ShopeeTokens> {
  const res = await shopeeFetch<never>({
    ...opts,
    path: "/api/v2/auth/access_token/get",
    body: {
      refresh_token: opts.refreshToken,
      shop_id: Number(opts.shopId),
      partner_id: Number(opts.partnerId),
    },
  });
  return toTokens(res as ShopeeTokenResponse);
}

/** Shop name for the connection label; falls back to the shop id. */
export async function fetchShopName(
  opts: PartnerCreds & { accessToken: string; shopId: string },
): Promise<string> {
  try {
    const res = await shopeeFetch<never>({ ...opts, path: "/api/v2/shop/get_shop_info" });
    const name = (res as { shop_name?: unknown }).shop_name;
    return typeof name === "string" && name ? name : `Toko ${opts.shopId}`;
  } catch {
    return `Toko ${opts.shopId}`;
  }
}
