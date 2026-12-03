/**
 * Budget forecast from the client's own history (pure). Input: 90-day totals
 * per platform + objective (spend, results, purchase value, active days).
 * Output: a low / expected / high range of results (and revenue when ROAS is
 * known) for the budget entered, plus a flag when an ad set is below the
 * platform minimum. A heuristic, not a platform forecast:
 *  - CPR = spend ÷ results of the closest matching history
 *    (platform+objective → objective → platform → whole account);
 *  - spending above the historical daily pace raises CPR by
 *    15% per doubling (capped at 2×), the usual diminishing return;
 *  - the band is ±15% / ±30% / ±50% by data volume, one step wider when the
 *    history is not an exact platform+objective match.
 */
import { minDailyBudget, isObjective, type AdPlatformKey, type Objective } from "./lib";

export const FORECAST_WINDOW_DAYS = 90;
/** Horizon used for an open-ended campaign. */
export const OPEN_ENDED_DAYS = 30;

export type HistoryRow = {
  platform: string;
  /** Normalised objective (OUTCOME_*) or null when unknown. */
  objective: Objective | null;
  spend: number;
  results: number;
  purchaseValue: number;
  /** Distinct days with spend in the window. */
  activeDays: number;
};

export type ForecastBasis = "PLATFORM_OBJECTIVE" | "OBJECTIVE" | "PLATFORM" | "ACCOUNT" | "NONE";
export type Confidence = "HIGH" | "MEDIUM" | "LOW";
export type Range = { low: number; expected: number; high: number };

export type Forecast = {
  basis: ForecastBasis;
  confidence: Confidence | null;
  /** Historical cost per result of the basis, before the saturation factor. */
  cpr: number | null;
  roas: number | null;
  /** Historical average daily spend of the basis. */
  historyDailySpend: number | null;
  horizonDays: number;
  totalBudget: number;
  /** ≥ 1; how much CPR is raised for spending above the historical pace. */
  saturation: number;
  results: Range | null;
  revenue: Range | null;
  minimum: number;
  /** 1-based ad set numbers whose daily budget is below `minimum`. */
  belowMinimum: number[];
};

export type ForecastInput = {
  history: HistoryRow[];
  platform: AdPlatformKey;
  objective: string;
  dailyBudget: number;
  /** Schedule length in days; null = open-ended. */
  days: number | null;
  currency: string;
  /** Daily budget per ad set (defaults to one ad set with the whole budget). */
  adSetBudgets?: number[];
};

const BAND: Record<Confidence, number> = { HIGH: 0.15, MEDIUM: 0.3, LOW: 0.5 };
const WIDER: Record<Confidence, Confidence> = { HIGH: "MEDIUM", MEDIUM: "LOW", LOW: "LOW" };

/** Map raw platform objectives (Meta legacy, Google, TikTok, Shopee) to the builder's OUTCOME_* set. */
export function normalizeObjective(raw: string | null | undefined, platform?: string): Objective | null {
  const s = (raw ?? "").trim().toUpperCase();
  if (isObjective(s)) return s;
  if (platform === "SHOPEE" || s.startsWith("SHOPEE")) return "OUTCOME_SALES";
  if (/SALE|CONVERSION|PURCHASE|SHOP|GMV|CATALOG|PRODUCT|PERFORMANCE_MAX|PMAX/.test(s))
    return "OUTCOME_SALES";
  if (/LEAD/.test(s)) return "OUTCOME_LEADS";
  if (/ENGAGE|MESSAGE|MESSAGING|COMMUNITY|FOLLOW/.test(s)) return "OUTCOME_ENGAGEMENT";
  if (/TRAFFIC|CLICK|SEARCH|APP_INSTALL/.test(s)) return "OUTCOME_TRAFFIC";
  if (/AWARE|REACH|VIDEO|DISPLAY|BRAND|IMPRESSION|DEMAND_GEN/.test(s)) return "OUTCOME_AWARENESS";
  return null;
}

type Totals = { spend: number; results: number; purchaseValue: number; activeDays: number };

function sum(rows: HistoryRow[]): Totals {
  return rows.reduce(
    (t, r) => ({
      spend: t.spend + r.spend,
      results: t.results + r.results,
      purchaseValue: t.purchaseValue + r.purchaseValue,
      activeDays: Math.max(t.activeDays, r.activeDays),
    }),
    { spend: 0, results: 0, purchaseValue: 0, activeDays: 0 },
  );
}

const usable = (t: Totals) => t.spend > 0 && t.results > 0;

function pickBasis(
  history: HistoryRow[],
  platform: string,
  objective: Objective | null,
): { basis: ForecastBasis; totals: Totals | null } {
  const tries: [ForecastBasis, (r: HistoryRow) => boolean][] = [
    ["PLATFORM_OBJECTIVE", (r) => r.platform === platform && objective !== null && r.objective === objective],
    ["OBJECTIVE", (r) => objective !== null && r.objective === objective],
    ["PLATFORM", (r) => r.platform === platform],
    ["ACCOUNT", () => true],
  ];
  for (const [basis, pred] of tries) {
    const t = sum(history.filter(pred));
    if (usable(t)) return { basis, totals: t };
  }
  return { basis: "NONE", totals: null };
}

function confidenceFor(results: number, basis: ForecastBasis): Confidence {
  const base: Confidence = results >= 100 ? "HIGH" : results >= 20 ? "MEDIUM" : "LOW";
  return basis === "PLATFORM_OBJECTIVE" ? base : WIDER[base];
}

/** CPR multiplier for spending `daily` against a historical pace of `historyDaily`. */
export function saturationFactor(daily: number, historyDaily: number | null): number {
  if (!historyDaily || historyDaily <= 0 || daily <= historyDaily) return 1;
  return Math.min(2, 1 + 0.15 * Math.log2(daily / historyDaily));
}

function range(center: number, band: number): Range {
  return {
    low: Math.round(center * (1 - band)),
    expected: Math.round(center),
    high: Math.round(center * (1 + band)),
  };
}

export function forecastResults(input: ForecastInput): Forecast {
  const horizonDays = input.days && input.days > 0 ? input.days : OPEN_ENDED_DAYS;
  const daily = Number.isFinite(input.dailyBudget) && input.dailyBudget > 0 ? input.dailyBudget : 0;
  const totalBudget = daily * horizonDays;
  const minimum = minDailyBudget(input.currency, input.platform);
  const perAdSet = input.adSetBudgets?.length ? input.adSetBudgets : [daily];
  const belowMinimum = perAdSet
    .map((b, i) => ({ b, i }))
    .filter((x) => x.b < minimum)
    .map((x) => x.i + 1);

  const objective = isObjective(input.objective) ? input.objective : null;
  const { basis, totals } = pickBasis(input.history, input.platform, objective);
  const empty: Forecast = {
    basis,
    confidence: null,
    cpr: null,
    roas: null,
    historyDailySpend: null,
    horizonDays,
    totalBudget,
    saturation: 1,
    results: null,
    revenue: null,
    minimum,
    belowMinimum,
  };
  if (!totals) return empty;

  const cpr = totals.spend / totals.results;
  const roas = totals.purchaseValue > 0 ? totals.purchaseValue / totals.spend : null;
  const historyDailySpend = totals.activeDays > 0 ? totals.spend / totals.activeDays : null;
  const saturation = saturationFactor(daily, historyDailySpend);
  const confidence = confidenceFor(totals.results, basis);
  const band = BAND[confidence];
  if (totalBudget <= 0) return { ...empty, confidence, cpr, roas, historyDailySpend, saturation };

  return {
    ...empty,
    confidence,
    cpr,
    roas,
    historyDailySpend,
    saturation,
    results: range(totalBudget / (cpr * saturation), band),
    revenue: roas !== null ? range((totalBudget * roas) / saturation, band) : null,
  };
}
