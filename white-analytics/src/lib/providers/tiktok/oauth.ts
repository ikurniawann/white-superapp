/**
 * TikTok Login Kit (OAuth v2) network calls: code exchange, refresh (TikTok
 * rotates the refresh token on every refresh, so the caller must store the
 * new one), and the profile used to name the connection.
 *
 * Token endpoint: POST https://open.tiktokapis.com/v2/oauth/token/ with a
 * form body. User info: GET /v2/user/info/?fields=... (user.info.basic gives
 * open_id, union_id, avatar_url, display_name; the username comes from
 * creator_info, which needs video.publish only). Belum diuji dengan akun nyata.
 */
import { ProviderError } from "@/lib/action-result";
import { queryCreatorInfo, tiktokCall, type TikTokDeps } from "./real";
import {
  TIKTOK_PATHS,
  TIKTOK_PROVIDER,
  TIKTOK_TOKEN_URL,
  TIKTOK_USER_FIELDS,
  buildCodeExchangeBody,
  buildRefreshBody,
  parseTokenResponse,
} from "./request";
import type { TikTokToken, TikTokTokenResponse, TikTokUserRaw } from "./types";

export { buildTikTokAuthUrl, TIKTOK_SCOPES } from "./request";

async function postToken(body: URLSearchParams, deps: TikTokDeps = {}): Promise<TikTokToken> {
  const doFetch = deps.fetch ?? fetch;
  let res: Response;
  try {
    res = await doFetch(TIKTOK_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (cause) {
    throw new ProviderError(TIKTOK_PROVIDER, "NETWORK", "Tidak dapat menghubungi server token TikTok.", {
      cause,
    });
  }
  const json = (await res.json().catch(() => null)) as TikTokTokenResponse | null;
  return parseTokenResponse(res.status, json);
}

export function exchangeTikTokCode(
  opts: { clientKey: string; clientSecret: string; code: string; redirectUri: string },
  deps?: TikTokDeps,
): Promise<TikTokToken> {
  return postToken(buildCodeExchangeBody(opts), deps);
}

export function refreshTikTokToken(
  opts: { clientKey: string; clientSecret: string; refreshToken: string },
  deps?: TikTokDeps,
): Promise<TikTokToken> {
  return postToken(buildRefreshBody(opts), deps);
}

export type TikTokProfile = {
  openId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  username: string | null;
};

/** Profile for the connection and SocialAccount. Each half is optional: a failed call leaves its fields null. */
export async function fetchTikTokProfile(accessToken: string, deps?: TikTokDeps): Promise<TikTokProfile> {
  const [user, creator] = await Promise.all([
    tiktokCall<{ user?: TikTokUserRaw }>(
      accessToken,
      `${TIKTOK_PATHS.userInfo}?fields=${TIKTOK_USER_FIELDS.join(",")}`,
      undefined,
      deps,
      "GET",
    ).catch(() => null),
    queryCreatorInfo(accessToken, deps).catch(() => null),
  ]);
  return {
    openId: user?.user?.open_id || null,
    displayName: user?.user?.display_name || creator?.nickname || null,
    avatarUrl: user?.user?.avatar_url || creator?.avatarUrl || null,
    username: creator?.username || null,
  };
}
