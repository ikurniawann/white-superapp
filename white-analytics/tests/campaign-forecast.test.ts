import { describe, expect, it } from "vitest";
import {
  forecastResults,
  normalizeObjective,
  saturationFactor,
  OPEN_ENDED_DAYS,
  type HistoryRow,
} from "@/features/campaigns/forecast";

const row = (over: Partial<HistoryRow> = {}): HistoryRow => ({
  platform: "META",
  objective: "OUTCOME_SALES",
  spend: 3_000_000,
  results: 150,
  purchaseValue: 12_000_000,
  activeDays: 30,
  ...over,
});

describe("campaign forecast — objective mapping", () => {
  it("maps platform objectives onto the builder set", () => {
    expect(normalizeObjective("OUTCOME_LEADS")).toBe("OUTCOME_LEADS");
    expect(normalizeObjective("CONVERSIONS")).toBe("OUTCOME_SALES");
    expect(normalizeObjective("SEARCH", "GOOGLE")).toBe("OUTCOME_TRAFFIC");
    expect(normalizeObjective("PERFORMANCE_MAX", "GOOGLE")).toBe("OUTCOME_SALES");
    expect(normalizeObjective("REACH", "TIKTOK")).toBe("OUTCOME_AWARENESS");
    expect(normalizeObjective("GMV_MAX", "TIKTOK")).toBe("OUTCOME_SALES");
    expect(normalizeObjective("SHOPEE_MANUAL", "SHOPEE")).toBe("OUTCOME_SALES");
    expect(normalizeObjective("SOMETHING_ELSE")).toBeNull();
  });
});

describe("campaign forecast — results range", () => {
  it("uses the same platform + objective and gives a symmetric band", () => {
    const f = forecastResults({
      history: [row()],
      platform: "META",
      objective: "OUTCOME_SALES",
      dailyBudget: 100_000,
      days: 10,
      currency: "IDR",
    });
    expect(f.basis).toBe("PLATFORM_OBJECTIVE");
    expect(f.cpr).toBe(20_000);
    expect(f.roas).toBe(4);
    expect(f.confidence).toBe("HIGH");
    expect(f.saturation).toBe(1); // 100k/day = history pace
    expect(f.totalBudget).toBe(1_000_000);
    expect(f.results).toEqual({ low: 43, expected: 50, high: 57 });
    expect(f.revenue!.expected).toBe(4_000_000);
    expect(f.belowMinimum).toEqual([]);
  });

  it("raises CPR when the budget is above the historical pace", () => {
    expect(saturationFactor(200_000, 100_000)).toBeCloseTo(1.15);
    expect(saturationFactor(50_000, 100_000)).toBe(1);
    expect(saturationFactor(100_000_000, 100_000)).toBe(2);
    const f = forecastResults({
      history: [row()],
      platform: "META",
      objective: "OUTCOME_SALES",
      dailyBudget: 200_000,
      days: 10,
      currency: "IDR",
    });
    expect(f.results!.expected).toBe(Math.round(2_000_000 / (20_000 * 1.15)));
  });

  it("falls back to wider bases and widens the band", () => {
    const history = [row({ platform: "GOOGLE", objective: "OUTCOME_SALES" })];
    const f = forecastResults({
      history,
      platform: "TIKTOK",
      objective: "OUTCOME_SALES",
      dailyBudget: 100_000,
      days: 10,
      currency: "IDR",
    });
    expect(f.basis).toBe("OBJECTIVE");
    expect(f.confidence).toBe("MEDIUM");
    const g = forecastResults({
      history,
      platform: "GOOGLE",
      objective: "OUTCOME_LEADS",
      dailyBudget: 100_000,
      days: 10,
      currency: "IDR",
    });
    expect(g.basis).toBe("PLATFORM");
    const h = forecastResults({
      history,
      platform: "META",
      objective: "OUTCOME_LEADS",
      dailyBudget: 100_000,
      days: 10,
      currency: "IDR",
    });
    expect(h.basis).toBe("ACCOUNT");
  });

  it("returns no range without usable history, but still flags the minimum", () => {
    const f = forecastResults({
      history: [row({ results: 0 })],
      platform: "TIKTOK",
      objective: "OUTCOME_TRAFFIC",
      dailyBudget: 400_000,
      days: null,
      currency: "IDR",
      adSetBudgets: [200_000, 200_000],
    });
    expect(f.basis).toBe("NONE");
    expect(f.results).toBeNull();
    expect(f.horizonDays).toBe(OPEN_ENDED_DAYS);
    expect(f.belowMinimum).toEqual([1, 2]);
  });

  it("no revenue range when purchase value is unknown; low data = wide band", () => {
    const f = forecastResults({
      history: [row({ results: 10, purchaseValue: 0, spend: 200_000, activeDays: 10 })],
      platform: "META",
      objective: "OUTCOME_SALES",
      dailyBudget: 10_000,
      days: 20,
      currency: "IDR",
    });
    expect(f.revenue).toBeNull();
    expect(f.confidence).toBe("LOW");
    expect(f.results).toEqual({ low: 5, expected: 10, high: 15 });
  });
});
