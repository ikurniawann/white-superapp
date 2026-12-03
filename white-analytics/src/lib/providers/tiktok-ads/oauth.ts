/**
 * TikTok for Business authorization: auth_code → long-lived advertiser
 * access token plus the authorised advertiser ids.
 *
 * /oauth2/access_token/ (app_id, secret, auth_code) and /oauth2/advertiser/get/
 * checked against TikTok's official Business API SDK reference on 2026-12-03.
 * Belum diuji dengan akun nyata.
 */
import { ProviderError } from "@/lib/action-result";
import type { AdConnectionAccount } from "@/lib/providers/ads-platform/connection-meta";
import { tiktokFetch } from "./real";
import { tiktokUrl, TIKTOK_ADS_BASE } from "./request";
import type { TikTokAdvertiser, TikTokListData, TikTokTokenData } from "./types";

export { buildTikTokAdsAuthUrl } from "./request";

export async function exchangeTikTokAuthCode(opts: {
  appId: string;
  secret: string;
  authCode: string;
}): Promise<{
  accessToken: string;
  advertiserIds: string[];
  scopes: string[];
}> {
  const data = await tiktokFetch<TikTokTokenData>(`${TIKTOK_ADS_BASE}/oauth2/access_token/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ app_id: opts.appId, secret: opts.secret, auth_code: opts.authCode }),
  });
  if (!data?.access_token)
    throw new ProviderError("tiktok-ads", "UNKNOWN", "TikTok tidak mengirim access token.");
  return {
    accessToken: data.access_token,
    advertiserIds: (data.advertiser_ids ?? []).map(String),
    scopes: (data.scope ?? []).map((s) => `scope:${s}`),
  };
}

/** Names for the authorised advertisers; falls back to bare ids when the call fails. */
export async function fetchTikTokAdvertisers(opts: {
  appId: string;
  secret: string;
  accessToken: string;
  fallbackIds: string[];
}): Promise<AdConnectionAccount[]> {
  try {
    const data = await tiktokFetch<TikTokListData<TikTokAdvertiser>>(
      tiktokUrl("/oauth2/advertiser/get/", { app_id: opts.appId, secret: opts.secret }),
      { accessToken: opts.accessToken },
    );
    const list = (data?.list ?? []).filter((a) => a.advertiser_id);
    if (list.length > 0)
      return list.map((a) => ({
        id: String(a.advertiser_id),
        name: a.advertiser_name || String(a.advertiser_id),
      }));
  } catch {
    // keep the ids from the token response
  }
  return opts.fallbackIds.map((id) => ({ id, name: id }));
}
