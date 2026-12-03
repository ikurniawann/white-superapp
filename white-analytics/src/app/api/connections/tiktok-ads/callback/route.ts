import { type NextRequest } from "next/server";
import { checkClientManage, redirectTo, TIKTOK_ADS_NONCE_COOKIE } from "@/app/api/connections/_lib/access";
import { isProviderError } from "@/lib/action-result";
import { encrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import { buildAdConnectionMeta } from "@/lib/providers/ads-platform/connection-meta";
import { isTikTokAdsConfigured } from "@/lib/providers/tiktok-ads";
import { exchangeTikTokAuthCode, fetchTikTokAdvertisers } from "@/lib/providers/tiktok-ads/oauth";
import { verifyOAuthState } from "@/lib/providers/oauth-state";
import { withClientMode } from "@/lib/client-mode";

/**
 * GET /api/connections/tiktok-ads/callback?auth_code&state — exchanges the
 * auth code for a long-lived advertiser token (no expiry, no refresh token)
 * and stores the authorised advertisers for the account picker.
 */
async function callback(req: NextRequest, slug: string, stateNonce: string) {
  const sp = req.nextUrl.searchParams;
  const settingsPath = `/clients/${slug}/settings`;
  const nonce = req.cookies.get(TIKTOK_ADS_NONCE_COOKIE)?.value;
  if (!nonce || nonce !== stateNonce) return redirectTo(req, `${settingsPath}?error=oauth_state`);

  const access = await checkClientManage(slug);
  if (access === "unauthenticated") return redirectTo(req, "/login");
  if (!access) return redirectTo(req, "/clients?missing=1");
  if (!isTikTokAdsConfigured()) return redirectTo(req, `${settingsPath}?demo=1&provider=tiktok-ads`);

  // TikTok sends `auth_code`; some app setups also send `code`.
  const authCode = sp.get("auth_code") ?? sp.get("code");
  if (!authCode) return redirectTo(req, `${settingsPath}?error=oauth_denied`);

  try {
    const appId = process.env.TIKTOK_ADS_APP_ID!;
    const secret = process.env.TIKTOK_ADS_APP_SECRET!;
    const token = await exchangeTikTokAuthCode({ appId, secret, authCode });
    const accounts = await fetchTikTokAdvertisers({
      appId,
      secret,
      accessToken: token.accessToken,
      fallbackIds: token.advertiserIds,
    });
    // One TikTok login can authorise many advertisers; the lowest advertiser id keys the connection.
    const accountId = accounts.map((a) => a.id).sort()[0] ?? `tiktok-${Date.now()}`;
    const payload = {
      displayName:
        accounts.length === 1
          ? accounts[0]!.name
          : accounts.length > 1
            ? `${accounts.length} akun TikTok Ads`
            : "Akun TikTok Ads",
      accessTokenEnc: encrypt(token.accessToken),
      refreshTokenEnc: null,
      expiresAt: null,
      scopes: token.scopes,
      meta: buildAdConnectionMeta(accounts),
    };
    await db.connection.upsert({
      where: {
        clientId_provider_accountId: { clientId: access.clientId, provider: "TIKTOK_ADS", accountId },
      },
      create: { clientId: access.clientId, provider: "TIKTOK_ADS", accountId, ...payload },
      update: payload,
    });

    const res = redirectTo(req, `${settingsPath}?connected=tiktok-ads`);
    res.cookies.delete(TIKTOK_ADS_NONCE_COOKIE);
    return res;
  } catch (e) {
    const res = redirectTo(req, `${settingsPath}?error=${isProviderError(e) ? e.code : "UNKNOWN"}`);
    res.cookies.delete(TIKTOK_ADS_NONCE_COOKIE);
    return res;
  }
}

export async function GET(req: NextRequest) {
  const state = verifyOAuthState(req.nextUrl.searchParams.get("state"), process.env.AUTH_SECRET ?? "");
  if (!state) return redirectTo(req, "/clients?missing=1");
  return withClientMode({ slug: state.slug }, () => callback(req, state.slug, state.nonce));
}
