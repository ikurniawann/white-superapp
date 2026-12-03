/**
 * Ad set variants for A/B tests (pure). A draft holds 1–3 ad sets in
 * `CampaignDraft.variants`; the first ad set is mirrored into the top-level
 * `audience`/`creatives` columns so older readers keep working. Each ad set
 * gets `budgetShare` of the campaign's daily budget.
 */
import { emptyCreative, parseAudience, parseCreatives, type Audience, type Creative } from "./lib";

export const MAX_AD_SETS = 3;

export type AdSetVariant = { name: string; audience: Audience; budgetShare: number; creatives: Creative[] };

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** Shares that sum to 1. Invalid or all-zero input → equal split. */
export function normalizeShares(shares: number[]): number[] {
  if (!shares.length) return [];
  const clean = shares.map((s) => (Number.isFinite(s) && s > 0 ? s : 0));
  const sum = clean.reduce((a, b) => a + b, 0);
  if (sum <= 0) return shares.map(() => round4(1 / shares.length));
  return clean.map((s) => round4(s / sum));
}

/** Parse the `variants` JSON column. Returns [] when absent or unusable. */
export function parseVariants(json: unknown): AdSetVariant[] {
  if (!Array.isArray(json)) return [];
  const rows = json
    .filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === "object")
    .slice(0, MAX_AD_SETS)
    .map((v) => ({
      name: typeof v.name === "string" ? v.name.slice(0, 160) : "",
      audience: parseAudience(v.audience),
      budgetShare: typeof v.budgetShare === "number" ? v.budgetShare : 0,
      creatives: parseCreatives(v.creatives),
    }));
  const shares = normalizeShares(rows.map((r) => r.budgetShare));
  return rows.map((r, i) => ({ ...r, budgetShare: shares[i]! }));
}

/** Ad sets for the builder: stored variants, or one ad set from the top-level columns. */
export function adSetsFromDraft(d: {
  name: string;
  audience: Audience;
  creatives: Creative[];
  variants: unknown;
}): AdSetVariant[] {
  const parsed = parseVariants(d.variants);
  if (parsed.length) return parsed;
  return [{ name: "", audience: d.audience, budgetShare: 1, creatives: d.creatives }];
}

/** Daily budget per ad set (major units, rounded to whole units). */
export function adSetDailyBudgets(
  dailyBudget: number,
  adSets: Pick<AdSetVariant, "budgetShare">[],
): number[] {
  const shares = normalizeShares(adSets.map((a) => a.budgetShare));
  return shares.map((s) => Math.round(dailyBudget * s));
}

/** New ad set copied from another (audience and creatives), with an equal share re-split. */
export function addAdSet(list: AdSetVariant[], from = 0): AdSetVariant[] {
  if (list.length >= MAX_AD_SETS) return list;
  const base = list[from] ?? list[0];
  const next: AdSetVariant = {
    name: "",
    audience: base
      ? { ...base.audience, interests: [...base.audience.interests], locations: [...base.audience.locations] }
      : parseAudience(null),
    budgetShare: 0,
    creatives: base
      ? base.creatives.map((cr) => ({ ...cr }))
      : [emptyCreative(), emptyCreative(), emptyCreative()],
  };
  const all = [...list, next];
  const equal = normalizeShares(all.map(() => 1));
  return all.map((a, i) => ({ ...a, budgetShare: equal[i]! }));
}

export function removeAdSet(list: AdSetVariant[], index: number): AdSetVariant[] {
  if (list.length <= 1) return list;
  const rest = list.filter((_, i) => i !== index);
  const shares = normalizeShares(rest.map((a) => a.budgetShare));
  return rest.map((a, i) => ({ ...a, budgetShare: shares[i]! }));
}

/** What to persist: `null` for a single ad set (the top-level columns already hold it). */
export function variantsForStorage(list: AdSetVariant[]): AdSetVariant[] | null {
  if (list.length <= 1) return null;
  const shares = normalizeShares(list.map((a) => a.budgetShare));
  return list.map((a, i) => ({ ...a, budgetShare: shares[i]! }));
}
