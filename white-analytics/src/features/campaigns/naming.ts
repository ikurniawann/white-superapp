/**
 * Campaign and ad set names that follow the client's naming pattern (the same
 * pattern the audit checks, `Client.adNamingPattern`, default
 * `{Objektif}_{Audiens}_{Tanggal}`). Pure.
 */
import { DEFAULT_NAMING_PATTERN, matchesNamingPattern } from "@/lib/metrics/ads-audit";
import type { Audience, Objective } from "./lib";

const DATE_KEYS = new Set(["tanggal", "tgl", "date", "bulan", "month", "periode", "period", "waktu"]);
const OBJECTIVE_KEYS = new Set(["objektif", "objective", "tujuan", "goal"]);
const AUDIENCE_KEYS = new Set(["audiens", "audience", "target", "segmen", "segment"]);

export const OBJECTIVE_TOKEN: Record<Objective, string> = {
  OUTCOME_AWARENESS: "Awareness",
  OUTCOME_TRAFFIC: "Traffic",
  OUTCOME_ENGAGEMENT: "Engagement",
  OUTCOME_LEADS: "Leads",
  OUTCOME_SALES: "Sales",
};

/** One name part: no "_" (the separator) and no spaces. */
export function nameToken(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("")
    .replace(/[^\p{L}\p{N}\-+.&]/gu, "")
    .slice(0, 40);
}

/** Short audience token, e.g. "Wanita25-34" or "Semua18-65". */
export function audienceToken(a: Pick<Audience, "genders" | "ageMin" | "ageMax">): string {
  const g = a.genders === "MALE" ? "Pria" : a.genders === "FEMALE" ? "Wanita" : "Semua";
  return `${g}${a.ageMin}-${a.ageMax}`;
}

export type NameParts = {
  objective: Objective;
  /** Free-text audience label; falls back to `audienceToken`. */
  audience: string;
  /** Start date `YYYY-MM-DD`; rendered as YYYYMM. */
  date: string;
  /** Values for other placeholders, keyed lower-case (e.g. `brand`, `produk`). */
  values?: Record<string, string>;
};

/** Fill the pattern. Unknown placeholders use `values[key]`, else the placeholder name itself. */
export function buildName(pattern: string | null | undefined, parts: NameParts): string {
  const src = (pattern ?? "").trim() || DEFAULT_NAMING_PATTERN;
  const ym = parts.date.slice(0, 7).replace("-", "");
  const values = Object.fromEntries(Object.entries(parts.values ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  return src
    .split("_")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) =>
      p.replace(/\{([^{}]+)\}/g, (_, raw: string) => {
        const key = raw.trim().toLowerCase();
        if (DATE_KEYS.has(key)) return ym;
        if (OBJECTIVE_KEYS.has(key)) return OBJECTIVE_TOKEN[parts.objective];
        if (AUDIENCE_KEYS.has(key)) return nameToken(parts.audience) || "Semua";
        return nameToken(values[key] ?? raw.trim()) || nameToken(raw.trim());
      }),
    )
    .join("_");
}

export const followsPattern = (name: string, pattern: string | null | undefined) =>
  matchesNamingPattern(name, (pattern ?? "").trim() || DEFAULT_NAMING_PATTERN);
