/**
 * Google Ads authorization. Reuses the workspace Google OAuth client
 * (GOOGLE_CLIENT_ID/SECRET) with the `adwords` scope, and lists the customer
 * accounts the signed-in user can reach for the account picker.
 *
 * customers:listAccessibleCustomers checked against the Google Ads REST
 * reference on 2026-12-03. Belum diuji dengan akun nyata.
 */
import { ProviderError } from "@/lib/action-result";
import type { AdConnectionAccount } from "@/lib/providers/ads-platform/connection-meta";
import { googleAdsError } from "./real";
import {
  GOOGLE_ADS_SCOPE,
  LIST_ACCESSIBLE_CUSTOMERS_URL,
  customerIdFromResourceName,
  googleAdsHeaders,
  searchStreamUrl,
} from "./request";
import type { SearchStreamBatch } from "./types";

export const GOOGLE_ADS_OAUTH_SCOPES = [GOOGLE_ADS_SCOPE, "openid", "email"];

/** "1234567890" → "123-456-7890" (how Google shows customer ids). */
export function formatCustomerId(id: string): string {
  return /^\d{10}$/.test(id) ? `${id.slice(0, 3)}-${id.slice(3, 6)}-${id.slice(6)}` : id;
}

export async function listAccessibleCustomers(
  accessToken: string,
  developerToken: string,
): Promise<string[]> {
  let res: Response;
  try {
    res = await fetch(LIST_ACCESSIBLE_CUSTOMERS_URL, {
      headers: googleAdsHeaders({ accessToken, developerToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (cause) {
    throw new ProviderError("google-ads", "NETWORK", "Tidak dapat menghubungi Google Ads.", { cause });
  }
  const json = (await res.json().catch(() => null)) as { resourceNames?: string[] } | null;
  if (!res.ok) throw googleAdsError(res.status, json);
  return (json?.resourceNames ?? []).map(customerIdFromResourceName).filter((x): x is string => Boolean(x));
}

/** Best effort: the descriptive name of each customer. Failures keep the formatted id as name. */
export async function describeCustomers(
  ids: string[],
  creds: { accessToken: string; developerToken: string; loginCustomerId?: string | null },
): Promise<AdConnectionAccount[]> {
  const query = "SELECT customer.id, customer.descriptive_name, customer.manager FROM customer";
  const results = await Promise.allSettled(
    ids.slice(0, 25).map(async (id) => {
      const res = await fetch(searchStreamUrl(id), {
        method: "POST",
        headers: googleAdsHeaders(creds),
        body: JSON.stringify({ query }),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(String(res.status));
      const batches = (await res.json()) as (SearchStreamBatch & {
        results?: { customer?: { descriptiveName?: string; manager?: boolean } }[];
      })[];
      const c = batches[0]?.results?.[0]?.customer;
      return { id, name: c?.descriptiveName || formatCustomerId(id), manager: Boolean(c?.manager) };
    }),
  );
  return ids.slice(0, 25).map((id, i) => {
    const r = results[i];
    if (r?.status === "fulfilled") return { id, name: r.value.name, note: r.value.manager ? "MCC" : null };
    return { id, name: formatCustomerId(id), note: null };
  });
}
