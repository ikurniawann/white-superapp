import { describe, expect, it } from "vitest";
import {
  autoInsightPeriod,
  autoPeriodLabel,
  CATCH_UP_DAYS,
  dueRun,
  freshness,
  isAutoPeriod,
  jakartaDay,
  latestAutoPeriod,
  nextRunDay,
  planAutoInsights,
  type ExistingInsight,
  type ModuleAvailability,
} from "@/features/ads-automation/auto-insight-schedule";
import { parseISODate, toISODate } from "@/lib/dates";

const at = (s: string) => new Date(s);
const d = (x: Date | null | undefined) => (x ? toISODate(x) : null);
const day = (s: string) => parseISODate(s)!;
const span = (r: { from: Date; to: Date }) => `${d(r.from)}..${d(r.to)}`;
const ALL: ModuleAvailability = { SOCIAL: true, SEO: true, ADS: true };
const ins = (module: string, from: string, to: string, createdAt: string): ExistingInsight => ({
  module,
  dateFrom: day(from),
  dateTo: day(to),
  createdAt: at(createdAt),
});

describe("jakartaDay", () => {
  it("uses the Asia/Jakarta calendar date (UTC+7)", () => {
    expect(d(jakartaDay(at("2026-12-06T16:59:00Z")))).toBe("2026-12-06"); // Sun 23:59 WIB
    expect(d(jakartaDay(at("2026-12-06T17:00:00Z")))).toBe("2026-12-07"); // Mon 00:00 WIB
    expect(d(jakartaDay(at("2026-12-31T18:00:00Z")))).toBe("2027-01-01");
  });
});

describe("dueRun: weekly", () => {
  it("runs on Monday for the previous Monday to Sunday", () => {
    const r = dueRun("WEEKLY", at("2026-12-07T02:00:00Z"))!; // Mon 09:00 WIB
    expect(d(r.runDay)).toBe("2026-12-07");
    expect(span(r.period)).toBe("2026-11-30..2026-12-06");
  });
  it("Monday in Jakarta is still Sunday in UTC", () => {
    const r = dueRun("WEEKLY", at("2026-12-06T18:30:00Z"))!; // Mon 01:30 WIB
    expect(span(r.period)).toBe("2026-11-30..2026-12-06");
    expect(dueRun("WEEKLY", at("2026-12-06T16:30:00Z"))).toBeNull(); // Sun 23:30 WIB
  });
  it("catches up a missed Monday for CATCH_UP_DAYS, keeping the same period", () => {
    expect(CATCH_UP_DAYS).toBe(2);
    expect(span(dueRun("WEEKLY", at("2026-12-09T02:00:00Z"))!.period)).toBe("2026-11-30..2026-12-06"); // Wed
    expect(dueRun("WEEKLY", at("2026-12-10T02:00:00Z"))).toBeNull(); // Thu
    expect(dueRun("WEEKLY", at("2026-12-03T02:00:00Z"))).toBeNull(); // Thu (today)
  });
  it("covers exactly 7 complete days across a month boundary", () => {
    const r = dueRun("WEEKLY", at("2026-12-07T02:00:00Z"))!;
    expect((r.period.to.getTime() - r.period.from.getTime()) / 86_400_000).toBe(6);
    expect(span(autoInsightPeriod("WEEKLY", day("2027-01-04")))).toBe("2026-12-28..2027-01-03");
  });
});

describe("dueRun: monthly", () => {
  it("runs on the 1st for the previous calendar month", () => {
    expect(span(dueRun("MONTHLY", at("2026-12-01T02:00:00Z"))!.period)).toBe("2026-11-01..2026-11-30");
    expect(span(dueRun("MONTHLY", at("2027-03-01T02:00:00Z"))!.period)).toBe("2027-02-01..2027-02-28");
    expect(span(dueRun("MONTHLY", at("2028-03-01T02:00:00Z"))!.period)).toBe("2028-02-01..2028-02-29");
  });
  it("crosses the year boundary in Jakarta time", () => {
    // 31 Dec 18:00 UTC is already 1 Jan in Jakarta
    expect(span(dueRun("MONTHLY", at("2026-12-31T18:00:00Z"))!.period)).toBe("2026-12-01..2026-12-31");
    expect(dueRun("MONTHLY", at("2026-12-31T16:00:00Z"))).toBeNull();
  });
  it("catches up through the 3rd, not later", () => {
    expect(span(dueRun("MONTHLY", at("2026-12-03T02:00:00Z"))!.period)).toBe("2026-11-01..2026-11-30");
    expect(dueRun("MONTHLY", at("2026-12-04T02:00:00Z"))).toBeNull();
  });
  it("is never due when OFF", () => {
    expect(dueRun("OFF", at("2026-12-07T02:00:00Z"))).toBeNull();
  });
});

describe("nextRunDay and latestAutoPeriod", () => {
  it("next run is strictly after today", () => {
    expect(d(nextRunDay("WEEKLY", at("2026-12-03T02:00:00Z")))).toBe("2026-12-07");
    expect(d(nextRunDay("WEEKLY", at("2026-12-07T02:00:00Z")))).toBe("2026-12-14");
    expect(d(nextRunDay("MONTHLY", at("2026-12-01T02:00:00Z")))).toBe("2027-01-01");
    expect(nextRunDay("OFF", at("2026-12-03T02:00:00Z"))).toBeNull();
  });
  it("latest period falls back to weekly when OFF", () => {
    expect(span(latestAutoPeriod("WEEKLY", at("2026-12-03T02:00:00Z")))).toBe("2026-11-23..2026-11-29");
    expect(span(latestAutoPeriod("OFF", at("2026-12-03T02:00:00Z")))).toBe("2026-11-23..2026-11-29");
    expect(span(latestAutoPeriod("MONTHLY", at("2026-12-03T02:00:00Z")))).toBe("2026-11-01..2026-11-30");
  });
});

describe("isAutoPeriod / autoPeriodLabel", () => {
  it("accepts Monday to Sunday weeks and whole months only", () => {
    expect(isAutoPeriod({ from: day("2026-11-30"), to: day("2026-12-06") })).toBe(true);
    expect(isAutoPeriod({ from: day("2026-11-01"), to: day("2026-11-30") })).toBe(true);
    expect(isAutoPeriod({ from: day("2026-11-27"), to: day("2026-12-03") })).toBe(false); // 7d preset
    expect(isAutoPeriod({ from: day("2026-11-01"), to: day("2026-11-29") })).toBe(false);
  });
  it("labels a month by name and a week by its days", () => {
    expect(autoPeriodLabel({ from: day("2026-11-01"), to: day("2026-11-30") })).toBe("November 2026");
    expect(autoPeriodLabel({ from: day("2026-11-30"), to: day("2026-12-06") })).toMatch(
      /^30 Nov – 6 Des 2026$/,
    );
  });
});

describe("freshness", () => {
  const week = { from: day("2026-11-30"), to: day("2026-12-06") };
  const now = at("2026-12-07T02:00:00Z");
  it("skips a module whose period already exists", () => {
    expect(
      freshness("WEEKLY", "ADS", week, [ins("ADS", "2026-11-30", "2026-12-06", "2026-12-07T01:00:00Z")], now),
    ).toBe("exists");
  });
  it("weekly: any insight younger than 7 days is fresh, older is not", () => {
    expect(
      freshness("WEEKLY", "SEO", week, [ins("SEO", "2026-11-05", "2026-12-02", "2026-12-03T05:00:00Z")], now),
    ).toBe("fresh");
    expect(
      freshness("WEEKLY", "SEO", week, [ins("SEO", "2026-11-23", "2026-11-29", "2026-11-30T02:05:00Z")], now),
    ).toBeNull();
  });
  it("only looks at the same module", () => {
    expect(
      freshness(
        "WEEKLY",
        "SOCIAL",
        week,
        [ins("ADS", "2026-11-30", "2026-12-06", "2026-12-07T01:00:00Z")],
        now,
      ),
    ).toBeNull();
  });
  it("monthly: fresh only when one covering the whole month was made after it ended", () => {
    const nov = { from: day("2026-11-01"), to: day("2026-11-30") };
    const dec1 = at("2026-12-01T02:00:00Z");
    expect(
      freshness(
        "MONTHLY",
        "OVERVIEW",
        nov,
        [ins("OVERVIEW", "2026-11-01", "2026-11-30", "2026-11-30T10:00:00Z")],
        dec1,
      ),
    ).toBe("exists");
    expect(
      freshness(
        "MONTHLY",
        "OVERVIEW",
        nov,
        [ins("OVERVIEW", "2026-10-15", "2026-11-30", "2026-12-01T01:00:00Z")],
        dec1,
      ),
    ).toBe("fresh");
    expect(
      freshness(
        "MONTHLY",
        "OVERVIEW",
        nov,
        [ins("OVERVIEW", "2026-11-03", "2026-11-30", "2026-12-01T01:00:00Z")],
        dec1,
      ),
    ).toBeNull();
    // a 7-day insight from last week does not block the monthly run
    expect(
      freshness(
        "MONTHLY",
        "OVERVIEW",
        nov,
        [ins("OVERVIEW", "2026-11-23", "2026-11-29", "2026-11-30T02:00:00Z")],
        dec1,
      ),
    ).toBeNull();
  });
});

describe("planAutoInsights", () => {
  it("OFF skips everything", () => {
    expect(
      planAutoInsights({ cadence: "OFF", now: at("2026-12-07T02:00:00Z"), available: ALL, existing: [] }),
    ).toEqual({ status: "off" });
  });
  it("not a run day: returns the next run", () => {
    const p = planAutoInsights({
      cadence: "WEEKLY",
      now: at("2026-12-03T02:00:00Z"),
      available: ALL,
      existing: [],
    });
    expect(p.status).toBe("not-due");
    if (p.status === "not-due") expect(d(p.nextRun)).toBe("2026-12-07");
  });
  it("generates every module with data on a fresh Monday", () => {
    const p = planAutoInsights({
      cadence: "WEEKLY",
      now: at("2026-12-07T02:00:00Z"),
      available: ALL,
      existing: [],
    });
    expect(p.status).toBe("due");
    if (p.status !== "due") return;
    expect(p.modules.map((m) => `${m.module}:${m.action}`)).toEqual([
      "OVERVIEW:generate",
      "SOCIAL:generate",
      "SEO:generate",
      "ADS:generate",
    ]);
  });
  it("skips modules without data, and OVERVIEW only when nothing has data", () => {
    const some = planAutoInsights({
      cadence: "WEEKLY",
      now: at("2026-12-07T02:00:00Z"),
      available: { SOCIAL: false, SEO: false, ADS: true },
      existing: [],
    });
    if (some.status !== "due") throw new Error("expected due");
    expect(some.modules).toEqual([
      { module: "OVERVIEW", action: "generate" },
      { module: "SOCIAL", action: "skip", reason: "no-data" },
      { module: "SEO", action: "skip", reason: "no-data" },
      { module: "ADS", action: "generate" },
    ]);
    const none = planAutoInsights({
      cadence: "MONTHLY",
      now: at("2026-12-01T02:00:00Z"),
      available: { SOCIAL: false, SEO: false, ADS: false },
      existing: [],
    });
    if (none.status !== "due") throw new Error("expected due");
    expect(none.modules.every((m) => m.action === "skip" && m.reason === "no-data")).toBe(true);
  });
  it("is idempotent: the catch-up day skips what Monday already made", () => {
    const existing = [
      ins("OVERVIEW", "2026-11-30", "2026-12-06", "2026-12-07T02:01:00Z"),
      ins("ADS", "2026-11-30", "2026-12-06", "2026-12-07T02:02:00Z"),
    ];
    const p = planAutoInsights({
      cadence: "WEEKLY",
      now: at("2026-12-08T02:00:00Z"),
      available: ALL,
      existing,
    });
    if (p.status !== "due") throw new Error("expected due");
    expect(
      p.modules.map((m) => (m.action === "skip" ? `${m.module}:${m.reason}` : `${m.module}:generate`)),
    ).toEqual(["OVERVIEW:exists", "SOCIAL:generate", "SEO:generate", "ADS:exists"]);
  });
  it("skips a module refreshed manually within the week", () => {
    const p = planAutoInsights({
      cadence: "WEEKLY",
      now: at("2026-12-07T02:00:00Z"),
      available: ALL,
      existing: [ins("SOCIAL", "2026-11-06", "2026-12-03", "2026-12-04T08:00:00Z")],
    });
    if (p.status !== "due") throw new Error("expected due");
    expect(p.modules.find((m) => m.module === "SOCIAL")).toEqual({
      module: "SOCIAL",
      action: "skip",
      reason: "fresh",
    });
  });
});
