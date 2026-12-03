import { type NextRequest } from "next/server";
import {
  appBaseUrl,
  checkClientManage,
  nonceCookieOptions,
  redirectTo,
  TIKTOK_ADS_NONCE_COOKIE,
} from "@/app/api/connections/_lib/access";
import { isTikTokAdsConfigured } from "@/lib/providers/tiktok-ads";
import { buildTikTokAdsAuthUrl } from "@/lib/providers/tiktok-ads/oauth";
import { randomNonce, signOAuthState } from "@/lib/providers/oauth-state";
import { withClientMode } from "@/lib/client-mode";

/** GET /api/connections/tiktok-ads/start?client=<slug> — TikTok for Business advertiser authorization. */
async function start(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("client") ?? "";
  const access = await checkClientManage(slug);
  if (access === "unauthenticated") return redirectTo(req, "/login");
  if (!access) return redirectTo(req, "/clients?missing=1");

  const settingsPath = `/clients/${access.slug}/settings`;
  if (!isTikTokAdsConfigured()) return redirectTo(req, `${settingsPath}?demo=1&provider=tiktok-ads`);

  const nonce = randomNonce();
  const state = signOAuthState({ slug: access.slug, nonce }, process.env.AUTH_SECRET ?? "");
  const authUrl = buildTikTokAdsAuthUrl({
    appId: process.env.TIKTOK_ADS_APP_ID!,
    state,
    redirectUri: `${appBaseUrl(req)}/api/connections/tiktok-ads/callback`,
  });
  const res = redirectTo(req, authUrl);
  res.cookies.set(TIKTOK_ADS_NONCE_COOKIE, nonce, nonceCookieOptions());
  return res;
}

/** Klien demo tidak pernah diarahkan ke otorisasi asli: jatuh ke koneksi simulasi. */
export async function GET(req: NextRequest) {
  return withClientMode({ slug: req.nextUrl.searchParams.get("client") ?? "" }, () => start(req));
}
