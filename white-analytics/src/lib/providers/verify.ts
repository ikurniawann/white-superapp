import "server-only";
import { fetchApifyUsage } from "@/lib/providers/apify/client";
import { META_GRAPH_BASE } from "@/lib/providers/meta-graph/version";
import { normalizeCustomerId } from "@/lib/providers/google-ads/request";
import { TIKTOK_ADS_BASE } from "@/lib/providers/tiktok-ads/request";
import { TIKTOK_TOKEN_URL, buildClientCredentialsBody } from "@/lib/providers/tiktok/request";
import { buildShopeeUrl, shopeeBaseUrl, shopeeTimestamp } from "@/lib/providers/shopee-ads/request";

/**
 * Credential checks for the setup wizard — one cheap call per provider that
 * fails fast on a wrong id/secret. Returns a human message (Indonesian) plus
 * optional detail (e.g. DataForSEO balance).
 */
export type VerifyResult = { ok: boolean; message: string; detail?: Record<string, string | number> };

const TIMEOUT_MS = 12_000;

async function get(url: string, init?: RequestInit): Promise<{ status: number; json: unknown }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** App access token via client_credentials proves app id + secret match. */
export async function verifyMetaApp(appId: string, appSecret: string): Promise<VerifyResult> {
  try {
    const q = new URLSearchParams({ client_id: appId, client_secret: appSecret, grant_type: "client_credentials" });
    const { status, json } = await get(`${META_GRAPH_BASE}/oauth/access_token?${q}`);
    if (status === 200 && json && typeof json === "object" && "access_token" in json) {
      return { ok: true, message: "Kredensial aplikasi Meta valid." };
    }
    const msg = (json as { error?: { message?: string } } | null)?.error?.message;
    return { ok: false, message: msg ? `Meta menolak: ${msg}` : "App ID atau App Secret tidak cocok." };
  } catch (e) {
    return { ok: false, message: `Tidak bisa menghubungi Meta: ${errMessage(e)}` };
  }
}

/**
 * Google has no "check client" endpoint; a bogus code exchange distinguishes
 * `invalid_client` (wrong id/secret) from `invalid_grant` (credentials fine).
 */
export async function verifyGoogleClient(clientId: string, clientSecret: string): Promise<VerifyResult> {
  try {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      code: "white-analytics-probe",
      redirect_uri: "http://localhost/probe",
    });
    const { json } = await get("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const err = (json as { error?: string } | null)?.error;
    if (err === "invalid_grant" || err === "redirect_uri_mismatch") return { ok: true, message: "Client ID & secret Google dikenali." };
    if (err === "invalid_client" || err === "unauthorized_client") return { ok: false, message: "Client ID atau Client Secret Google salah." };
    return { ok: false, message: `Respons tak terduga dari Google (${err ?? "tanpa kode"}).` };
  } catch (e) {
    return { ok: false, message: `Tidak bisa menghubungi Google: ${errMessage(e)}` };
  }
}

export async function verifyDataForSeo(login: string, password: string): Promise<VerifyResult> {
  try {
    const auth = Buffer.from(`${login}:${password}`).toString("base64");
    const { status, json } = await get("https://api.dataforseo.com/v3/appendix/user_data", {
      headers: { Authorization: `Basic ${auth}` },
    });
    if (status === 401) return { ok: false, message: "Login atau password DataForSEO salah." };
    const task = (json as { tasks?: { status_code?: number; result?: { money?: { balance?: number } }[] }[] } | null)?.tasks?.[0];
    if (status === 200 && task?.status_code === 20000) {
      const balance = task.result?.[0]?.money?.balance;
      return {
        ok: true,
        message: typeof balance === "number" ? `Terhubung. Saldo akun: $${balance.toFixed(2)}.` : "Terhubung ke DataForSEO.",
        detail: typeof balance === "number" ? { balanceUsd: balance } : undefined,
      };
    }
    return { ok: false, message: `DataForSEO menjawab status ${status}.` };
  } catch (e) {
    return { ok: false, message: `Tidak bisa menghubungi DataForSEO: ${errMessage(e)}` };
  }
}

export async function verifyOpenRouter(apiKey: string): Promise<VerifyResult> {
  try {
    const { status, json } = await get("https://openrouter.ai/api/v1/auth/key", { headers: { Authorization: `Bearer ${apiKey}` } });
    if (status === 200) {
      const label = (json as { data?: { label?: string } } | null)?.data?.label;
      return { ok: true, message: label ? `Kunci OpenRouter valid (${label}).` : "Kunci OpenRouter valid." };
    }
    if (status === 401) return { ok: false, message: "Kunci OpenRouter ditolak." };
    return { ok: false, message: `OpenRouter menjawab status ${status}.` };
  } catch (e) {
    return { ok: false, message: `Tidak bisa menghubungi OpenRouter: ${errMessage(e)}` };
  }
}

export async function verifyApify(token: string): Promise<VerifyResult> {
  try {
    const u = await fetchApifyUsage(token);
    const used = u.monthlyUsageUsd != null ? `$${u.monthlyUsageUsd.toFixed(2)}` : null;
    const limit = u.monthlyLimitUsd != null ? `$${u.monthlyLimitUsd.toFixed(2)}` : null;
    const who = u.username ? ` (${u.username}${u.plan ? `, ${u.plan}` : ""})` : "";
    const usage = used && limit ? ` Pemakaian bulan ini ${used} dari ${limit}.` : "";
    return { ok: true, message: `Token Apify valid${who}.${usage}`, detail: u.monthlyUsageUsd != null ? { monthlyUsageUsd: u.monthlyUsageUsd } : undefined };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Google Ads has no app-only check: every call needs a user OAuth token, and
 * the developer token is only tested on the first real request. So this only
 * validates the format (22-character token, optional 10-digit manager id) and
 * that the Google OAuth client from the Google step is present.
 */
export function verifyGoogleAds(developerToken: string, loginCustomerId: string | null, googleClientReady: boolean): VerifyResult {
  if (!/^[A-Za-z0-9_-]{20,24}$/.test(developerToken.trim())) {
    return { ok: false, message: "Format developer token tidak dikenali. Salin ulang dari Google Ads → Tools → API Center." };
  }
  if (loginCustomerId && !normalizeCustomerId(loginCustomerId)) {
    return { ok: false, message: "Login customer ID harus 10 angka, contoh 123-456-7890." };
  }
  if (!googleClientReady) {
    return { ok: false, message: "Developer token tersimpan, tapi Client ID dan Secret Google di langkah Google masih kosong." };
  }
  return {
    ok: true,
    message: "Format developer token benar. Google baru mengujinya saat klien pertama menghubungkan akun Google Ads.",
  };
}

/**
 * TikTok has no app-only endpoint either. Exchanging a dummy auth_code tells
 * a wrong app id/secret apart from a merely invalid code. The error wording
 * is not documented, so an unclear answer is reported as unverified.
 */
export async function verifyTikTokAds(appId: string, secret: string): Promise<VerifyResult> {
  try {
    const { json } = await get(`${TIKTOK_ADS_BASE}/oauth2/access_token/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app_id: appId, secret, auth_code: "white-analytics-probe" }),
    });
    const msg = String((json as { message?: string } | null)?.message ?? "");
    if (/auth[_ ]?code/i.test(msg)) return { ok: true, message: "App ID dan secret TikTok dikenali." };
    if (/app[_ ]?id|secret|app not exist/i.test(msg)) return { ok: false, message: `TikTok menolak: ${msg}` };
    return { ok: false, message: msg ? `Belum bisa dipastikan. TikTok menjawab: ${msg}` : "TikTok tidak memberi jawaban yang jelas." };
  } catch (e) {
    return { ok: false, message: `Tidak bisa menghubungi TikTok: ${errMessage(e)}` };
  }
}

/**
 * TikTok posting app (Login Kit): a client_credentials token proves the client
 * key + secret match. `unauthorized_client` / `unsupported_grant_type` come
 * after the client authenticated, so the pair is still right.
 */
export async function verifyTikTokApp(clientKey: string, clientSecret: string): Promise<VerifyResult> {
  try {
    const { status, json } = await get(TIKTOK_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
      body: buildClientCredentialsBody({ clientKey, clientSecret }),
    });
    const body = json as { access_token?: string; error?: string; error_description?: string } | null;
    if (status === 200 && body?.access_token) return { ok: true, message: "Client key dan secret TikTok valid." };
    if (body?.error === "unauthorized_client" || body?.error === "unsupported_grant_type") {
      return { ok: true, message: "Client key dan secret TikTok dikenali." };
    }
    if (body?.error === "invalid_client") return { ok: false, message: "Client key atau client secret TikTok salah." };
    return {
      ok: false,
      message: body?.error ? `TikTok menolak: ${body.error_description || body.error}` : `TikTok menjawab status ${status}.`,
    };
  } catch (e) {
    return { ok: false, message: `Tidak bisa menghubungi TikTok: ${errMessage(e)}` };
  }
}

/** Signed public call: a wrong partner id or key fails the signature check. */
export async function verifyShopee(partnerId: string, partnerKey: string, region: string | null): Promise<VerifyResult> {
  if (!/^\d+$/.test(partnerId.trim())) return { ok: false, message: "Partner ID Shopee harus berupa angka." };
  try {
    const url = buildShopeeUrl({
      baseUrl: shopeeBaseUrl(region),
      path: "/api/v2/public/get_shops_by_partner",
      partnerId: partnerId.trim(),
      partnerKey,
      timestamp: shopeeTimestamp(),
      params: { page_size: 1, page_no: 1 },
    });
    const { status, json } = await get(url);
    const body = json as { error?: string; message?: string; authed_shop_list?: unknown[] } | null;
    if (status === 200 && body && !body.error) {
      const n = Array.isArray(body.authed_shop_list) ? body.authed_shop_list.length : null;
      return { ok: true, message: n ? "Partner ID dan key Shopee valid. Sudah ada toko yang memberi izin." : "Partner ID dan key Shopee valid." };
    }
    return { ok: false, message: body?.message ? `Shopee menolak: ${body.message}` : `Shopee menjawab status ${status}.` };
  } catch (e) {
    return { ok: false, message: `Tidak bisa menghubungi Shopee: ${errMessage(e)}` };
  }
}
