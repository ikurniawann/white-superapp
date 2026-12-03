import "server-only";
import { db } from "@/lib/db";
import { decrypt, encrypt } from "@/lib/crypto";
import { ProviderError } from "@/lib/action-result";
import { googleConfigured, refreshGoogleAccessToken } from "@/lib/providers/google-oauth";
import { isDemoConnectionId, metaConfigured } from "@/lib/providers/meta-oauth";
import { isGoogleAdsConfigured } from "@/lib/providers/google-ads";
import { isTikTokAdsConfigured } from "@/lib/providers/tiktok-ads";
import { isShopeeConfigured, shopeePartner } from "@/lib/providers/shopee-ads";
import { refreshShopeeToken } from "@/lib/providers/shopee-ads/oauth";
import { isTikTokConfigured, tiktokClientCredentials } from "@/lib/providers/tiktok";
import { refreshTikTokToken } from "@/lib/providers/tiktok/oauth";
import type { ConnectionProvider } from "@/generated/prisma/client";

/**
 * Access-token resolution for sync jobs.
 *
 * `null` means "no real credentials for this resource" — the caller either
 * falls back to demo behaviour or skips. Google tokens are refreshed when they
 * expire within a minute; Meta long-lived tokens cannot be refreshed silently,
 * so an expired one throws TOKEN_EXPIRED (→ "Hubungkan ulang" in the UI).
 *
 * Ad providers: GOOGLE_ADS refreshes like GOOGLE; SHOPEE refreshes with its
 * rotating refresh token (the new one is stored); TIKTOK_ADS advertiser tokens
 * do not expire (expiresAt stays null), so they never reach the refresh path.
 * TIKTOK (posting) refreshes like SHOPEE: TikTok rotates the refresh token.
 */
export type ResolvedToken = { token: string; connectionId: string };

const REFRESH_SKEW_MS = 60_000;

export async function getConnectionToken(connectionId: string | null | undefined): Promise<ResolvedToken | null> {
  if (!connectionId) return null;
  const c = await db.connection.findUnique({
    where: { id: connectionId },
    select: { id: true, provider: true, accountId: true, accessTokenEnc: true, refreshTokenEnc: true, expiresAt: true },
  });
  if (!c) return null;
  // Koneksi simulasi mode demo tidak punya token asli, tetap pakai data demo.
  if (isDemoConnectionId(c.accountId)) return null;
  if (!providerConfigured(c.provider)) return null;

  const expiring = c.expiresAt ? c.expiresAt.getTime() - Date.now() < REFRESH_SKEW_MS : false;
  if (!expiring) return { token: decrypt(c.accessTokenEnc), connectionId: c.id };

  if ((c.provider === "GOOGLE" || c.provider === "GOOGLE_ADS") && c.refreshTokenEnc) {
    const fresh = await refreshGoogleAccessToken({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      refreshToken: decrypt(c.refreshTokenEnc),
    });
    await db.connection.update({
      where: { id: c.id },
      data: { accessTokenEnc: encrypt(fresh.accessToken), expiresAt: fresh.expiresIn ? new Date(Date.now() + fresh.expiresIn * 1000) : null },
    });
    return { token: fresh.accessToken, connectionId: c.id };
  }
  if (c.provider === "TIKTOK" && c.refreshTokenEnc) {
    const fresh = await refreshTikTokToken({ ...tiktokClientCredentials(), refreshToken: decrypt(c.refreshTokenEnc) });
    await db.connection.update({
      where: { id: c.id },
      data: {
        accessTokenEnc: encrypt(fresh.accessToken),
        ...(fresh.refreshToken ? { refreshTokenEnc: encrypt(fresh.refreshToken) } : {}),
        expiresAt: fresh.expiresIn ? new Date(Date.now() + fresh.expiresIn * 1000) : null,
      },
    });
    return { token: fresh.accessToken, connectionId: c.id };
  }
  if (c.provider === "SHOPEE" && c.refreshTokenEnc) {
    const fresh = await refreshShopeeToken({ ...shopeePartner(), refreshToken: decrypt(c.refreshTokenEnc), shopId: c.accountId });
    await db.connection.update({
      where: { id: c.id },
      data: {
        accessTokenEnc: encrypt(fresh.accessToken),
        refreshTokenEnc: encrypt(fresh.refreshToken),
        expiresAt: fresh.expiresIn ? new Date(Date.now() + fresh.expiresIn * 1000) : null,
      },
    });
    return { token: fresh.accessToken, connectionId: c.id };
  }
  throw new ProviderError(c.provider.toLowerCase(), "TOKEN_EXPIRED", "Token koneksi kedaluwarsa — hubungkan ulang di Pengaturan Klien.");
}

/** App-level credentials for this provider present (and not in demo mode)? */
function providerConfigured(provider: ConnectionProvider): boolean {
  switch (provider) {
    case "GOOGLE":
      return googleConfigured();
    case "GOOGLE_ADS":
      return isGoogleAdsConfigured();
    case "TIKTOK_ADS":
      return isTikTokAdsConfigured();
    case "SHOPEE":
      return isShopeeConfigured();
    case "META":
      return metaConfigured();
    case "TIKTOK":
      return isTikTokConfigured();
    default:
      return false;
  }
}
