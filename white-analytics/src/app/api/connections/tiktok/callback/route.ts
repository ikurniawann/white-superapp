import { type NextRequest } from "next/server";
import {
  appBaseUrl,
  checkClientManage,
  redirectTo,
  TIKTOK_NONCE_COOKIE,
} from "@/app/api/connections/_lib/access";
import { isProviderError } from "@/lib/action-result";
import { encrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import { isTikTokConfigured, tiktokClientCredentials } from "@/lib/providers/tiktok";
import { exchangeTikTokCode, fetchTikTokProfile, type TikTokProfile } from "@/lib/providers/tiktok/oauth";
import { verifyOAuthState } from "@/lib/providers/oauth-state";
import { withClientMode } from "@/lib/client-mode";

/**
 * GET /api/connections/tiktok/callback?code&state — exchanges the Login Kit
 * code for a user token (24 h access token + rotating refresh token), stores
 * it as a TIKTOK Connection keyed by open_id, and links the client's own
 * TikTok SocialAccount to it so the composer can publish there.
 */
async function callback(req: NextRequest, slug: string, stateNonce: string) {
  const sp = req.nextUrl.searchParams;
  const settingsPath = `/clients/${slug}/settings`;
  const nonce = req.cookies.get(TIKTOK_NONCE_COOKIE)?.value;
  if (!nonce || nonce !== stateNonce) return redirectTo(req, `${settingsPath}?error=oauth_state`);

  const access = await checkClientManage(slug);
  if (access === "unauthenticated") return redirectTo(req, "/login");
  if (!access) return redirectTo(req, "/clients?missing=1");
  if (!isTikTokConfigured()) return redirectTo(req, `${settingsPath}?demo=1&provider=tiktok`);

  const code = sp.get("code");
  if (sp.get("error") || !code) return redirectTo(req, `${settingsPath}?error=oauth_denied`);

  try {
    const token = await exchangeTikTokCode({
      ...tiktokClientCredentials(),
      code,
      redirectUri: `${appBaseUrl(req)}/api/connections/tiktok/callback`,
    });
    const profile = await fetchTikTokProfile(token.accessToken);
    const openId = token.openId ?? profile.openId;
    if (!openId) throw new Error("TikTok tidak mengirim open_id.");

    const payload = {
      displayName: profile.username ? `@${profile.username}` : (profile.displayName ?? "Akun TikTok"),
      accessTokenEnc: encrypt(token.accessToken),
      refreshTokenEnc: token.refreshToken ? encrypt(token.refreshToken) : null,
      expiresAt: token.expiresIn ? new Date(Date.now() + token.expiresIn * 1000) : null,
      scopes: token.scopes,
      meta: { username: profile.username, avatarUrl: profile.avatarUrl, syncedAt: new Date().toISOString() },
    };
    const connection = await db.connection.upsert({
      where: {
        clientId_provider_accountId: { clientId: access.clientId, provider: "TIKTOK", accountId: openId },
      },
      create: { clientId: access.clientId, provider: "TIKTOK", accountId: openId, ...payload },
      update: payload,
      select: { id: true },
    });
    await linkTikTokAccount(access.clientId, connection.id, openId, profile);

    const res = redirectTo(req, `${settingsPath}?connected=tiktok`);
    res.cookies.delete(TIKTOK_NONCE_COOKIE);
    return res;
  } catch (e) {
    const res = redirectTo(req, `${settingsPath}?error=${isProviderError(e) ? e.code : "UNKNOWN"}`);
    res.cookies.delete(TIKTOK_NONCE_COOKIE);
    return res;
  }
}

/**
 * The SocialAccount the composer targets: the row already keyed by this
 * open_id, else the own TikTok account registered under the same username
 * (it takes the open_id as externalId, like Meta does with IG/FB ids), else a
 * new row.
 */
async function linkTikTokAccount(
  clientId: string,
  connectionId: string,
  openId: string,
  profile: TikTokProfile,
) {
  const username = profile.username?.toLowerCase() ?? null;
  const fields = {
    connectionId,
    ...(profile.displayName ? { displayName: profile.displayName } : {}),
    ...(profile.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}),
  };
  const byId = await db.socialAccount.findUnique({
    where: { clientId_platform_externalId: { clientId, platform: "TIKTOK", externalId: openId } },
    select: { id: true },
  });
  if (byId) {
    await db.socialAccount.update({
      where: { id: byId.id },
      data: { ...fields, ...(username ? { username } : {}) },
    });
    return;
  }
  if (username) {
    const byName = await db.socialAccount.findFirst({
      where: {
        clientId,
        platform: "TIKTOK",
        isCompetitor: false,
        username: { equals: username, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (byName) {
      await db.socialAccount.update({ where: { id: byName.id }, data: { ...fields, externalId: openId } });
      return;
    }
  }
  await db.socialAccount.create({
    data: {
      clientId,
      platform: "TIKTOK",
      externalId: openId,
      username: username ?? openId,
      displayName: profile.displayName ?? username ?? "Akun TikTok",
      avatarUrl: profile.avatarUrl,
      isCompetitor: false,
      connectionId,
    },
  });
}

export async function GET(req: NextRequest) {
  const state = verifyOAuthState(req.nextUrl.searchParams.get("state"), process.env.AUTH_SECRET ?? "");
  if (!state) return redirectTo(req, "/clients?missing=1");
  return withClientMode({ slug: state.slug }, () => callback(req, state.slug, state.nonce));
}
