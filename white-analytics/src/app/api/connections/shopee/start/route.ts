import { type NextRequest } from "next/server";
import {
  appBaseUrl,
  checkClientManage,
  nonceCookieOptions,
  redirectTo,
  SHOPEE_NONCE_COOKIE,
} from "@/app/api/connections/_lib/access";
import { isShopeeConfigured, shopeePartner } from "@/lib/providers/shopee-ads";
import { buildShopeeAuthUrl, shopeeTimestamp } from "@/lib/providers/shopee-ads/oauth";
import { randomNonce, signOAuthState } from "@/lib/providers/oauth-state";
import { withClientMode } from "@/lib/client-mode";

/**
 * GET /api/connections/shopee/start?client=<slug> — Shopee shop authorization.
 * Shopee has no `state` parameter, so the signed state rides inside the
 * redirect URL; Shopee appends `code` and `shop_id` to it.
 */
async function start(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("client") ?? "";
  const access = await checkClientManage(slug);
  if (access === "unauthenticated") return redirectTo(req, "/login");
  if (!access) return redirectTo(req, "/clients?missing=1");

  const settingsPath = `/clients/${access.slug}/settings`;
  if (!isShopeeConfigured()) return redirectTo(req, `${settingsPath}?demo=1&provider=shopee`);

  const nonce = randomNonce();
  const state = signOAuthState({ slug: access.slug, nonce }, process.env.AUTH_SECRET ?? "");
  const redirect = new URL(`${appBaseUrl(req)}/api/connections/shopee/callback`);
  redirect.searchParams.set("state", state);
  const { partnerId, partnerKey, baseUrl } = shopeePartner();
  const authUrl = buildShopeeAuthUrl({
    baseUrl,
    partnerId,
    partnerKey,
    redirect: redirect.toString(),
    timestamp: shopeeTimestamp(),
  });
  const res = redirectTo(req, authUrl);
  res.cookies.set(SHOPEE_NONCE_COOKIE, nonce, nonceCookieOptions());
  return res;
}

/** Klien demo tidak pernah diarahkan ke otorisasi asli: jatuh ke koneksi simulasi. */
export async function GET(req: NextRequest) {
  return withClientMode({ slug: req.nextUrl.searchParams.get("client") ?? "" }, () => start(req));
}
