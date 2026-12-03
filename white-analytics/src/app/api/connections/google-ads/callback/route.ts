import { type NextRequest } from "next/server";
import {
  appBaseUrl,
  checkClientManage,
  GOOGLE_ADS_NONCE_COOKIE,
  redirectTo,
} from "@/app/api/connections/_lib/access";
import { isProviderError } from "@/lib/action-result";
import { encrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import { buildAdConnectionMeta } from "@/lib/providers/ads-platform/connection-meta";
import { isGoogleAdsConfigured } from "@/lib/providers/google-ads";
import {
  describeCustomers,
  GOOGLE_ADS_OAUTH_SCOPES,
  listAccessibleCustomers,
} from "@/lib/providers/google-ads/oauth";
import { exchangeGoogleCode, fetchGoogleUserinfo } from "@/lib/providers/google-oauth";
import { verifyOAuthState } from "@/lib/providers/oauth-state";
import { withClientMode } from "@/lib/client-mode";

/**
 * GET /api/connections/google-ads/callback — code exchange, then the customer
 * accounts this Google user can reach go into Connection.meta for the picker.
 */
async function callback(req: NextRequest, slug: string, stateNonce: string) {
  const sp = req.nextUrl.searchParams;
  const settingsPath = `/clients/${slug}/settings`;
  const nonce = req.cookies.get(GOOGLE_ADS_NONCE_COOKIE)?.value;
  if (!nonce || nonce !== stateNonce) return redirectTo(req, `${settingsPath}?error=oauth_state`);

  const access = await checkClientManage(slug);
  if (access === "unauthenticated") return redirectTo(req, "/login");
  if (!access) return redirectTo(req, "/clients?missing=1");
  if (!isGoogleAdsConfigured()) return redirectTo(req, `${settingsPath}?demo=1&provider=google-ads`);

  const code = sp.get("code");
  if (sp.get("error") || !code) return redirectTo(req, `${settingsPath}?error=oauth_denied`);

  try {
    const tokens = await exchangeGoogleCode({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      redirectUri: `${appBaseUrl(req)}/api/connections/google-ads/callback`,
      code,
    });
    const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN!;
    const [userinfo, customerIds] = await Promise.all([
      fetchGoogleUserinfo(tokens.accessToken),
      listAccessibleCustomers(tokens.accessToken, developerToken),
    ]);
    const accounts = await describeCustomers(customerIds, {
      accessToken: tokens.accessToken,
      developerToken,
      loginCustomerId: process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID ?? null,
    });
    const expiresAt = tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000) : null;
    const refreshTokenEnc = tokens.refreshToken ? encrypt(tokens.refreshToken) : null;
    const payload = {
      displayName: userinfo.email ?? userinfo.name ?? "Akun Google Ads",
      accessTokenEnc: encrypt(tokens.accessToken),
      expiresAt,
      scopes: tokens.scopes.length > 0 ? tokens.scopes : GOOGLE_ADS_OAUTH_SCOPES,
      meta: buildAdConnectionMeta(accounts),
    };
    await db.connection.upsert({
      where: {
        clientId_provider_accountId: {
          clientId: access.clientId,
          provider: "GOOGLE_ADS",
          accountId: userinfo.sub,
        },
      },
      create: {
        clientId: access.clientId,
        provider: "GOOGLE_ADS",
        accountId: userinfo.sub,
        refreshTokenEnc,
        ...payload,
      },
      // keep the previously stored refresh token when Google does not return a new one
      update: refreshTokenEnc ? { refreshTokenEnc, ...payload } : payload,
    });

    const res = redirectTo(req, `${settingsPath}?connected=google-ads`);
    res.cookies.delete(GOOGLE_ADS_NONCE_COOKIE);
    return res;
  } catch (e) {
    const res = redirectTo(req, `${settingsPath}?error=${isProviderError(e) ? e.code : "UNKNOWN"}`);
    res.cookies.delete(GOOGLE_ADS_NONCE_COOKIE);
    return res;
  }
}

export async function GET(req: NextRequest) {
  const state = verifyOAuthState(req.nextUrl.searchParams.get("state"), process.env.AUTH_SECRET ?? "");
  if (!state) return redirectTo(req, "/clients?missing=1");
  return withClientMode({ slug: state.slug }, () => callback(req, state.slug, state.nonce));
}
