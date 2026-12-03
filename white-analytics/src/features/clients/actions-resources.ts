"use server";

import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { encrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import { GOOGLE_SCOPES } from "@/lib/providers/google-oauth";
import { isDemoConnectionId, META_SCOPES, parseMetaConnectionMeta, resolveMetaAsset } from "@/lib/providers/meta-oauth";
import { t } from "@/i18n/id";
import { tc } from "@/features/clients/strings";
import { SOCIAL_PLATFORMS } from "@/features/clients/constants";
import {
  AD_PLATFORM_PROVIDER,
  CARD_PROVIDERS,
  demoAccountId,
  normalizeAdAccountId,
  type CardProvider,
} from "@/features/clients/connection-providers";
import { buildAdConnectionMeta, parseAdConnectionMeta } from "@/lib/providers/ads-platform/connection-meta";
import { AD_PLATFORMS } from "@/lib/providers/ads-platform/types";
import { GOOGLE_ADS_OAUTH_SCOPES } from "@/lib/providers/google-ads/oauth";
import { TIKTOK_SCOPES } from "@/lib/providers/tiktok/request";
import {
  emptyToNull,
  isUniqueViolation,
  manageContext,
  revalidateClientPaths,
  zodErrors,
} from "@/features/clients/action-helpers";

// ── Connections ──────────────────────────────────────────────

export async function disconnectConnectionAction(clientId: string, connectionId: string): Promise<ActionResult<void>> {
  const ctx = await manageContext(clientId);
  if (!ctx) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const conn = await db.connection.findUnique({ where: { id: connectionId }, select: { clientId: true } });
  if (!conn || conn.clientId !== clientId) return fail(t.errors.NOT_FOUND, "NOT_FOUND");
  await db.connection.delete({ where: { id: connectionId } });
  revalidateClientPaths(ctx.slug);
  return ok(undefined);
}

const providerSchema = z.enum(CARD_PROVIDERS);

/** Scopes stored on a simulated connection, so the card looks like a real one. */
function demoScopes(p: CardProvider): string[] {
  if (p === "META") return META_SCOPES;
  if (p === "GOOGLE") return GOOGLE_SCOPES;
  if (p === "GOOGLE_ADS") return GOOGLE_ADS_OAUTH_SCOPES;
  if (p === "SHOPEE") return ["shop"];
  if (p === "TIKTOK") return [...TIKTOK_SCOPES];
  return ["scope:4"];
}

/**
 * Demo accounts a simulated ad connection "can reach", so the account picker
 * works in demo mode too. The mock adapters accept any id deterministically.
 */
function demoAdAccounts(p: CardProvider): { id: string; name: string }[] | null {
  if (p === "GOOGLE_ADS") return [{ id: "1234567890", name: "Akun Google Ads demo" }];
  if (p === "TIKTOK_ADS") return [{ id: "7000000000000000001", name: "Akun TikTok Ads demo" }];
  if (p === "SHOPEE") return [{ id: "100000001", name: "Toko Shopee demo" }];
  return null;
}

/** Demo mode: create a mock Connection row when real credentials are absent. */
export async function simulateConnectionAction(clientId: string, provider: string): Promise<ActionResult<void>> {
  const ctx = await manageContext(clientId);
  if (!ctx) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const parsed = providerSchema.safeParse(provider);
  if (!parsed.success) return fail(t.errors.VALIDATION, "VALIDATION");
  const p = parsed.data;
  const accountId = demoAccountId(p);
  const accounts = demoAdAccounts(p);
  const payload = {
    displayName: p === "SHOPEE" ? "Toko demo" : "Akun demo",
    accessTokenEnc: encrypt("mock"),
    refreshTokenEnc: null,
    expiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
    scopes: demoScopes(p),
    ...(accounts ? { meta: buildAdConnectionMeta(accounts) } : {}),
  };
  await db.connection.upsert({
    where: { clientId_provider_accountId: { clientId, provider: p, accountId } },
    create: { clientId, provider: p, accountId, ...payload },
    update: payload,
  });
  revalidateClientPaths(ctx.slug);
  return ok(undefined);
}

// ── Linked resources ─────────────────────────────────────────

const socialAccountSchema = z.object({
  platform: z.enum(SOCIAL_PLATFORMS),
  username: z
    .string()
    .trim()
    .min(1, tc.form.nameRequired)
    .max(60)
    .transform((v) => v.replace(/^@+/, "").toLowerCase()),
  displayName: z.string().trim().max(80).default(""),
});

export async function addSocialAccountAction(
  clientId: string,
  input: { platform: string; username: string; displayName?: string },
): Promise<ActionResult<void>> {
  const ctx = await manageContext(clientId);
  if (!ctx) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const parsed = socialAccountSchema.safeParse(input);
  if (!parsed.success) return fail(t.errors.VALIDATION, "VALIDATION", zodErrors(parsed.error));
  const d = parsed.data;
  const link = await linkMetaAccount(clientId, d.platform, d.username);
  if (link === "missing") return fail(tc.settings.metaAssetMissing, "VALIDATION", { username: [tc.settings.metaAssetMissing] });
  try {
    await db.socialAccount.create({
      data: {
        clientId,
        platform: d.platform,
        externalId: link?.externalId ?? `${d.platform.toLowerCase()}:${d.username}`,
        username: d.username,
        displayName: d.displayName || link?.displayName || d.username,
        isCompetitor: false,
        connectionId: link?.connectionId ?? null,
      },
    });
  } catch (e) {
    if (isUniqueViolation(e)) return fail(tc.settings.duplicate, "VALIDATION", { username: [tc.settings.duplicate] });
    return fail(t.errors.UNKNOWN);
  }
  revalidateClientPaths(ctx.slug);
  return ok(undefined);
}

/**
 * Koneksi Meta + ID numerik untuk akun IG/FB baru. TikTok tidak pernah memakai
 * koneksi Meta. Koneksi asli wajib memuat akun itu ("missing" bila tidak);
 * koneksi demo tetap ditautkan apa adanya supaya mode demo jalan seperti biasa.
 */
async function linkMetaAccount(
  clientId: string,
  platform: string,
  username: string,
): Promise<{ connectionId: string; externalId?: string; displayName?: string } | "missing" | null> {
  if (platform !== "INSTAGRAM" && platform !== "FACEBOOK") return null;
  const connections = await db.connection.findMany({
    where: { clientId, provider: "META" },
    select: { id: true, accountId: true, meta: true },
    orderBy: { updatedAt: "desc" },
  });
  const real = connections.filter((c) => !isDemoConnectionId(c.accountId));
  for (const c of real) {
    const hit = resolveMetaAsset(parseMetaConnectionMeta(c.meta)?.assets ?? [], platform, username);
    if (hit) return { connectionId: c.id, externalId: hit.externalId, displayName: hit.displayName };
  }
  if (real.length > 0) return "missing";
  return connections[0] ? { connectionId: connections[0].id } : null;
}

export async function removeSocialAccountAction(clientId: string, accountId: string): Promise<ActionResult<void>> {
  const ctx = await manageContext(clientId);
  if (!ctx) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const account = await db.socialAccount.findUnique({ where: { id: accountId }, select: { clientId: true, isCompetitor: true } });
  if (!account || account.clientId !== clientId || account.isCompetitor) return fail(t.errors.NOT_FOUND, "NOT_FOUND");
  await db.socialAccount.delete({ where: { id: accountId } });
  revalidateClientPaths(ctx.slug);
  return ok(undefined);
}

const seoPropertySchema = z.object({
  siteUrl: z
    .string()
    .trim()
    .min(4)
    .refine((v) => {
      if (/^sc-domain:[a-z0-9.-]+$/i.test(v)) return true;
      try {
        const u = new URL(v);
        return u.protocol === "http:" || u.protocol === "https:";
      } catch {
        return false;
      }
    }, tc.form.websiteInvalid),
  ga4PropertyId: z.string().trim().max(30).default(""),
});

export async function addSeoPropertyAction(
  clientId: string,
  input: { siteUrl: string; ga4PropertyId?: string },
): Promise<ActionResult<void>> {
  const ctx = await manageContext(clientId);
  if (!ctx) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const parsed = seoPropertySchema.safeParse(input);
  if (!parsed.success) return fail(t.errors.VALIDATION, "VALIDATION", zodErrors(parsed.error));
  const connection = await db.connection.findFirst({ where: { clientId, provider: "GOOGLE" }, select: { id: true } });
  try {
    await db.seoProperty.create({
      data: {
        clientId,
        siteUrl: parsed.data.siteUrl,
        ga4PropertyId: emptyToNull(parsed.data.ga4PropertyId),
        connectionId: connection?.id ?? null,
      },
    });
  } catch (e) {
    if (isUniqueViolation(e)) return fail(tc.settings.duplicate, "VALIDATION", { siteUrl: [tc.settings.duplicate] });
    return fail(t.errors.UNKNOWN);
  }
  revalidateClientPaths(ctx.slug);
  return ok(undefined);
}

export async function removeSeoPropertyAction(clientId: string, propertyId: string): Promise<ActionResult<void>> {
  const ctx = await manageContext(clientId);
  if (!ctx) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const property = await db.seoProperty.findUnique({ where: { id: propertyId }, select: { clientId: true } });
  if (!property || property.clientId !== clientId) return fail(t.errors.NOT_FOUND, "NOT_FOUND");
  await db.seoProperty.delete({ where: { id: propertyId } });
  revalidateClientPaths(ctx.slug);
  return ok(undefined);
}

const adAccountSchema = z
  .object({
    platform: z.enum(AD_PLATFORMS).default("META"),
    externalId: z.string().trim().min(2).max(40),
    name: z.string().trim().min(1, tc.form.nameRequired).max(80),
  })
  .transform((d) => ({ ...d, externalId: normalizeAdAccountId(d.platform, d.externalId) }));

export async function addAdAccountAction(
  clientId: string,
  input: { platform?: string; externalId: string; name: string },
): Promise<ActionResult<void>> {
  const ctx = await manageContext(clientId);
  if (!ctx) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const parsed = adAccountSchema.safeParse(input);
  if (!parsed.success) return fail(t.errors.VALIDATION, "VALIDATION", zodErrors(parsed.error));
  const { platform, externalId, name } = parsed.data;
  // Attach to the connection that can read this platform (META→META, GOOGLE→GOOGLE_ADS, …),
  // preferring one whose authorization actually lists this account.
  const provider = AD_PLATFORM_PROVIDER[platform];
  const [client, connections] = await Promise.all([
    db.client.findUnique({ where: { id: clientId }, select: { currency: true } }),
    db.connection.findMany({ where: { clientId, provider }, select: { id: true, meta: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const listed = connections.find((c) =>
    (parseAdConnectionMeta(c.meta)?.accounts ?? []).some((a) => normalizeAdAccountId(platform, a.id) === externalId),
  );
  const connection = listed ?? connections[0] ?? null;
  try {
    await db.adAccount.create({
      data: {
        clientId,
        platform,
        externalId,
        name,
        currency: client?.currency ?? "IDR",
        connectionId: connection?.id ?? null,
      },
    });
  } catch (e) {
    if (isUniqueViolation(e)) return fail(tc.settings.duplicate, "VALIDATION", { externalId: [tc.settings.duplicate] });
    return fail(t.errors.UNKNOWN);
  }
  revalidateClientPaths(ctx.slug);
  return ok(undefined);
}

export async function removeAdAccountAction(clientId: string, adAccountId: string): Promise<ActionResult<void>> {
  const ctx = await manageContext(clientId);
  if (!ctx) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const account = await db.adAccount.findUnique({ where: { id: adAccountId }, select: { clientId: true } });
  if (!account || account.clientId !== clientId) return fail(t.errors.NOT_FOUND, "NOT_FOUND");
  await db.adAccount.delete({ where: { id: adAccountId } });
  revalidateClientPaths(ctx.slug);
  return ok(undefined);
}
