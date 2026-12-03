import { describe, expect, it } from "vitest";
import { defaultReportTitle, isWholeMonth, reportPeriodText } from "@/features/reports/title";

const r = (from: string, to: string) => ({ from: new Date(`${from}T00:00:00Z`), to: new Date(`${to}T00:00:00Z`) });

describe("report title from the period", () => {
  it("names the days for a rolling 28-day range", () => {
    expect(defaultReportTitle(r("2026-11-05", "2026-12-02"))).toBe("Laporan 5 Nov–2 Des 2026");
  });

  it("uses the month name only for one whole calendar month", () => {
    expect(defaultReportTitle(r("2026-11-01", "2026-11-30"))).toBe("Laporan November 2026");
    expect(defaultReportTitle(r("2028-02-01", "2028-02-29"))).toBe("Laporan Februari 2028");
    expect(defaultReportTitle(r("2026-11-01", "2026-11-29"))).toBe("Laporan 1–29 Nov 2026");
    expect(defaultReportTitle(r("2026-11-02", "2026-12-01"))).toBe("Laporan 2 Nov–1 Des 2026");
  });

  it("handles a week, a single day and a range across years", () => {
    expect(reportPeriodText(r("2026-11-23", "2026-11-29"))).toBe("23–29 Nov 2026");
    expect(reportPeriodText(r("2026-08-17", "2026-08-17"))).toBe("17 Agu 2026");
    expect(reportPeriodText(r("2026-12-29", "2027-01-04"))).toBe("29 Des 2026–4 Jan 2027");
  });

  it("detects whole months", () => {
    expect(isWholeMonth(r("2026-12-01", "2026-12-31"))).toBe(true);
    expect(isWholeMonth(r("2026-12-01", "2027-01-31"))).toBe(false);
    expect(isWholeMonth(r("2026-02-01", "2026-02-27"))).toBe(false);
  });
});
