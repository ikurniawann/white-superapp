import { type NextRequest } from "next/server";
import {
  appBaseUrl,
  checkClientManage,
  nonceCookieOptions,
  redirectTo,
  TIKTOK_NONCE_COOKIE,
} from "@/app/api/connections/_lib/access";
import { isTikTokConfigured, tiktokClientCredentials } from "@/lib/providers/tiktok";
import { buildTikTokAuthUrl } from "@/lib/providers/tiktok/oauth";
import { randomNonce, signOAuthState } from "@/lib/providers/oauth-state";
import { withClientMode } from "@/lib/client-mode";

/** GET /api/connections/tiktok/start?client=<slug> — TikTok Login Kit for the posting account. */
async function start(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("client") ?? "";
  const access = await checkClientManage(slug);
  if (access === "unauthenticated") return redirectTo(req, "/login");
  if (!access) return redirectTo(req, "/clients?missing=1");

  const settingsPath = `/clients/${access.slug}/settings`;
  if (!isTikTokConfigured()) return redirectTo(req, `${settingsPath}?demo=1&provider=tiktok`);

  const nonce = randomNonce();
  const state = signOAuthState({ slug: access.slug, nonce }, process.env.AUTH_SECRET ?? "");
  const authUrl = buildTikTokAuthUrl({
    clientKey: tiktokClientCredentials().clientKey,
    state,
    redirectUri: `${appBaseUrl(req)}/api/connections/tiktok/callback`,
  });
  const res = redirectTo(req, authUrl);
  res.cookies.set(TIKTOK_NONCE_COOKIE, nonce, nonceCookieOptions());
  return res;
}

/** Klien demo tidak pernah diarahkan ke otorisasi asli: jatuh ke koneksi simulasi. */
export async function GET(req: NextRequest) {
  return withClientMode({ slug: req.nextUrl.searchParams.get("client") ?? "" }, () => start(req));
}
