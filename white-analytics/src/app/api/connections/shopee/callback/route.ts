import { type NextRequest } from "next/server";
import { checkClientManage, redirectTo, SHOPEE_NONCE_COOKIE } from "@/app/api/connections/_lib/access";
import { isProviderError } from "@/lib/action-result";
import { encrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import { buildAdConnectionMeta } from "@/lib/providers/ads-platform/connection-meta";
import { isShopeeConfigured, shopeePartner } from "@/lib/providers/shopee-ads";
import { exchangeShopeeCode, fetchShopName } from "@/lib/providers/shopee-ads/oauth";
import { verifyOAuthState } from "@/lib/providers/oauth-state";
import { withClientMode } from "@/lib/client-mode";

/**
 * GET /api/connections/shopee/callback?state&code&shop_id — exchanges the code
 * for a 4-hour access token plus a 30-day refresh token (refreshed by
 * getConnectionToken). The Connection is keyed by the shop id.
 */
async function callback(req: NextRequest, slug: string, stateNonce: string) {
  const sp = req.nextUrl.searchParams;
  const settingsPath = `/clients/${slug}/settings`;
  const nonce = req.cookies.get(SHOPEE_NONCE_COOKIE)?.value;
  if (!nonce || nonce !== stateNonce) return redirectTo(req, `${settingsPath}?error=oauth_state`);

  const access = await checkClientManage(slug);
  if (access === "unauthenticated") return redirectTo(req, "/login");
  if (!access) return redirectTo(req, "/clients?missing=1");
  if (!isShopeeConfigured()) return redirectTo(req, `${settingsPath}?demo=1&provider=shopee`);

  const code = sp.get("code");
  const shopId = sp.get("shop_id");
  // A main-account authorization (main_account_id) has no single shop to read ads from.
  if (!code || !shopId || !/^\d+$/.test(shopId)) return redirectTo(req, `${settingsPath}?error=oauth_denied`);

  try {
    const partner = shopeePartner();
    const tokens = await exchangeShopeeCode({ ...partner, code, shopId });
    const shopName = await fetchShopName({ ...partner, accessToken: tokens.accessToken, shopId });
    const payload = {
      displayName: shopName,
      accessTokenEnc: encrypt(tokens.accessToken),
      refreshTokenEnc: encrypt(tokens.refreshToken),
      expiresAt: tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000) : null,
      scopes: ["shop"],
      meta: buildAdConnectionMeta([{ id: shopId, name: shopName }], {
        region: process.env.SHOPEE_REGION ?? "global",
      }),
    };
    await db.connection.upsert({
      where: {
        clientId_provider_accountId: { clientId: access.clientId, provider: "SHOPEE", accountId: shopId },
      },
      create: { clientId: access.clientId, provider: "SHOPEE", accountId: shopId, ...payload },
      update: payload,
    });

    const res = redirectTo(req, `${settingsPath}?connected=shopee`);
    res.cookies.delete(SHOPEE_NONCE_COOKIE);
    return res;
  } catch (e) {
    const res = redirectTo(req, `${settingsPath}?error=${isProviderError(e) ? e.code : "UNKNOWN"}`);
    res.cookies.delete(SHOPEE_NONCE_COOKIE);
    return res;
  }
}

export async function GET(req: NextRequest) {
  const state = verifyOAuthState(req.nextUrl.searchParams.get("state"), process.env.AUTH_SECRET ?? "");
  if (!state) return redirectTo(req, "/clients?missing=1");
  return withClientMode({ slug: state.slug }, () => callback(req, state.slug, state.nonce));
}
