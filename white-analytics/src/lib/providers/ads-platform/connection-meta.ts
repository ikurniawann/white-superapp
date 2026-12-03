/**
 * `Connection.meta` for the ad providers (GOOGLE_ADS, TIKTOK_ADS, SHOPEE):
 * the ad accounts / shops the authorization returned, used by the account
 * picker in client settings. Pure and tolerant of junk.
 */
export type AdConnectionAccount = { id: string; name: string; note?: string | null };

export type AdConnectionMeta = {
  accounts: AdConnectionAccount[];
  syncedAt: string;
  /** Shopee: API region the shop was authorised on */
  region?: string;
};

export function buildAdConnectionMeta(
  accounts: AdConnectionAccount[],
  extra: { region?: string } = {},
): AdConnectionMeta {
  return { accounts, syncedAt: new Date().toISOString(), ...extra };
}

export function parseAdConnectionMeta(raw: unknown): AdConnectionMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as { accounts?: unknown; syncedAt?: unknown; region?: unknown };
  if (!Array.isArray(o.accounts)) return null;
  const accounts: AdConnectionAccount[] = [];
  for (const a of o.accounts) {
    if (!a || typeof a !== "object") continue;
    const { id, name, note } = a as Record<string, unknown>;
    if (typeof id !== "string" || id.length === 0) continue;
    accounts.push({
      id,
      name: typeof name === "string" && name ? name : id,
      note: typeof note === "string" ? note : null,
    });
  }
  return {
    accounts,
    syncedAt: typeof o.syncedAt === "string" ? o.syncedAt : "",
    ...(typeof o.region === "string" ? { region: o.region } : {}),
  };
}
