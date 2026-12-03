/**
 * Pure scheduling for the automatic client analysis (tested in tests/auto-insight.test.ts).
 *
 * The calendar day is Asia/Jakarta (UTC+7, no DST); dates are returned as UTC
 * midnight like every other @db.Date in the app.
 *  - WEEKLY runs on Monday and covers the previous Monday to Sunday (the last 7 complete days).
 *  - MONTHLY runs on the 1st and covers the previous calendar month.
 * The daily cron may defer a client to the next day, so a missed run is caught up
 * for CATCH_UP_DAYS more days. The period stays anchored to the run day, and an
 * insight that already exists for that period is never generated twice.
 */
import { addDays, endOfMonthUtc, utcDate, type DateRange } from "@/lib/dates";
import { isInsightStale, periodLabel } from "./lib";

export type InsightCadence = "OFF" | "WEEKLY" | "MONTHLY";
export const INSIGHT_CADENCES: InsightCadence[] = ["OFF", "WEEKLY", "MONTHLY"];

export type AutoInsightModule = "OVERVIEW" | "SOCIAL" | "SEO" | "ADS";
export const AUTO_INSIGHT_MODULES: AutoInsightModule[] = ["OVERVIEW", "SOCIAL", "SEO", "ADS"];

export type DataModule = Exclude<AutoInsightModule, "OVERVIEW">;
export type ModuleAvailability = Record<DataModule, boolean>;

const JAKARTA_OFFSET_MS = 7 * 3_600_000;
/** Days after the run day on which a missed run is still made up. */
export const CATCH_UP_DAYS = 2;

/** The Asia/Jakarta calendar date of `now`, as UTC midnight. */
export function jakartaDay(now: Date): Date {
  const shifted = new Date(now.getTime() + JAKARTA_OFFSET_MS);
  return utcDate(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
}

/** Latest run day on or before `day`: that week's Monday, or the 1st of the month. */
export function lastRunDay(cadence: Exclude<InsightCadence, "OFF">, day: Date): Date {
  if (cadence === "MONTHLY") return utcDate(day.getUTCFullYear(), day.getUTCMonth(), 1);
  return addDays(day, -((day.getUTCDay() + 6) % 7));
}

/** First run day strictly after the Jakarta date of `now` (null when OFF). */
export function nextRunDay(cadence: InsightCadence, now: Date): Date | null {
  if (cadence === "OFF") return null;
  const day = jakartaDay(now);
  if (cadence === "MONTHLY") return utcDate(day.getUTCFullYear(), day.getUTCMonth() + 1, 1);
  return addDays(lastRunDay("WEEKLY", day), 7);
}

/** The period a run on `runDay` analyses. */
export function autoInsightPeriod(cadence: Exclude<InsightCadence, "OFF">, runDay: Date): DateRange {
  if (cadence === "MONTHLY") {
    const from = utcDate(runDay.getUTCFullYear(), runDay.getUTCMonth() - 1, 1);
    return { from, to: endOfMonthUtc(from) };
  }
  return { from: addDays(runDay, -7), to: addDays(runDay, -1) };
}

/** The period of the latest run on or before today (also used when no insight exists yet). */
export function latestAutoPeriod(cadence: InsightCadence, now: Date): DateRange {
  const c = cadence === "OFF" ? "WEEKLY" : cadence;
  return autoInsightPeriod(c, lastRunDay(c, jakartaDay(now)));
}

const isWholeMonth = ({ from, to }: DateRange) =>
  from.getUTCDate() === 1 && to.getTime() === endOfMonthUtc(from).getTime();
const isMonToSun = ({ from, to }: DateRange) =>
  from.getUTCDay() === 1 && to.getTime() === addDays(from, 6).getTime();

/** True for a Monday to Sunday week or a whole calendar month: the shapes auto runs produce. */
export function isAutoPeriod(range: DateRange): boolean {
  return isMonToSun(range) || isWholeMonth(range);
}

/** "November 2026" for a whole month, "23 Nov – 29 Nov 2026" otherwise. */
export function autoPeriodLabel(range: DateRange): string {
  return periodLabel(isWholeMonth(range) ? "MONTHLY" : "WEEKLY", range);
}

export type ExistingInsight = { module: string; dateFrom: Date; dateTo: Date; createdAt: Date };

export type SkipReason = "no-data" | "exists" | "fresh";
export type ModulePlan =
  | { module: AutoInsightModule; action: "generate" }
  | { module: AutoInsightModule; action: "skip"; reason: SkipReason };

export type AutoInsightPlan =
  | { status: "off" }
  | { status: "not-due"; nextRun: Date | null }
  | {
      status: "due";
      cadence: Exclude<InsightCadence, "OFF">;
      runDay: Date;
      period: DateRange;
      modules: ModulePlan[];
    };

/** Is `now` a run day (or inside its catch-up window)? Returns the run day and period. */
export function dueRun(cadence: InsightCadence, now: Date): { runDay: Date; period: DateRange } | null {
  if (cadence === "OFF") return null;
  const today = jakartaDay(now);
  const runDay = lastRunDay(cadence, today);
  if (today.getTime() > addDays(runDay, CATCH_UP_DAYS).getTime()) return null;
  return { runDay, period: autoInsightPeriod(cadence, runDay) };
}

const sameDay = (a: Date, b: Date) => a.getTime() === b.getTime();

/**
 * Why a module's insight should not be generated again for `period`:
 *  - "exists": one with exactly this period is already stored;
 *  - "fresh": WEEKLY, any insight of the module is younger than 7 days (manual ones count too);
 *    MONTHLY, one covering the whole month was made after the month ended.
 */
export function freshness(
  cadence: Exclude<InsightCadence, "OFF">,
  module: AutoInsightModule,
  period: DateRange,
  existing: ExistingInsight[],
  now: Date,
): "exists" | "fresh" | null {
  const mine = existing.filter((e) => e.module === module);
  if (mine.some((e) => sameDay(e.dateFrom, period.from) && sameDay(e.dateTo, period.to))) return "exists";
  if (cadence === "WEEKLY") {
    const latest = mine.reduce<Date | null>(
      (acc, e) => (!acc || e.createdAt > acc ? e.createdAt : acc),
      null,
    );
    return isInsightStale(latest, now) ? null : "fresh";
  }
  const covered = mine.some(
    (e) =>
      e.dateFrom <= period.from &&
      e.dateTo >= period.to &&
      e.createdAt.getTime() >= addDays(period.to, 1).getTime(),
  );
  return covered ? "fresh" : null;
}

/** Decide what the daily job does for one client today. */
export function planAutoInsights(input: {
  cadence: InsightCadence;
  now: Date;
  available: ModuleAvailability;
  existing: ExistingInsight[];
}): AutoInsightPlan {
  const { cadence, now, available, existing } = input;
  if (cadence === "OFF") return { status: "off" };
  const due = dueRun(cadence, now);
  if (!due) return { status: "not-due", nextRun: nextRunDay(cadence, now) };
  const hasData = (m: AutoInsightModule) =>
    m === "OVERVIEW" ? available.SOCIAL || available.SEO || available.ADS : available[m];
  const modules: ModulePlan[] = AUTO_INSIGHT_MODULES.map((module) => {
    if (!hasData(module)) return { module, action: "skip", reason: "no-data" };
    const fresh = freshness(cadence, module, due.period, existing, now);
    return fresh ? { module, action: "skip", reason: fresh } : { module, action: "generate" };
  });
  return { status: "due", cadence, runDay: due.runDay, period: due.period, modules };
}
