import { type NextRequest } from "next/server";
import {
  appBaseUrl,
  checkClientManage,
  GOOGLE_ADS_NONCE_COOKIE,
  nonceCookieOptions,
  redirectTo,
} from "@/app/api/connections/_lib/access";
import { buildGoogleAuthUrl } from "@/lib/providers/google-oauth";
import { isGoogleAdsConfigured } from "@/lib/providers/google-ads";
import { GOOGLE_ADS_OAUTH_SCOPES } from "@/lib/providers/google-ads/oauth";
import { randomNonce, signOAuthState } from "@/lib/providers/oauth-state";
import { withClientMode } from "@/lib/client-mode";

/** GET /api/connections/google-ads/start?client=<slug> — Google consent with the `adwords` scope. */
async function start(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("client") ?? "";
  const access = await checkClientManage(slug);
  if (access === "unauthenticated") return redirectTo(req, "/login");
  if (!access) return redirectTo(req, "/clients?missing=1");

  const settingsPath = `/clients/${access.slug}/settings`;
  if (!isGoogleAdsConfigured()) return redirectTo(req, `${settingsPath}?demo=1&provider=google-ads`);

  const nonce = randomNonce();
  const state = signOAuthState({ slug: access.slug, nonce }, process.env.AUTH_SECRET ?? "");
  const authUrl = buildGoogleAuthUrl({
    clientId: process.env.GOOGLE_CLIENT_ID!,
    redirectUri: `${appBaseUrl(req)}/api/connections/google-ads/callback`,
    state,
    scopes: GOOGLE_ADS_OAUTH_SCOPES,
  });
  const res = redirectTo(req, authUrl);
  res.cookies.set(GOOGLE_ADS_NONCE_COOKIE, nonce, nonceCookieOptions());
  return res;
}

/** Klien demo tidak pernah diarahkan ke OAuth asli: jatuh ke koneksi simulasi. */
export async function GET(req: NextRequest) {
  return withClientMode({ slug: req.nextUrl.searchParams.get("client") ?? "" }, () => start(req));
}
