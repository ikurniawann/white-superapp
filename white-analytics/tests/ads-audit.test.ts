import { describe, expect, it } from "vitest";
import {
  AUDIT_RULES,
  DEFAULT_NAMING_PATTERN,
  RULE_CATEGORY,
  auditScore,
  fingerprintOf,
  isDateToken,
  matchesNamingPattern,
  mergeFindingReviews,
  moneyScaleFor,
  namingExample,
  parseNamingPattern,
  reopenNote,
  runAudit,
  type AuditAd,
  type AuditAdSet,
  type AuditCampaign,
  type AuditDemographic,
  type AuditFinding,
  type AuditInput,
  type AuditRow,
  type PreviousFinding,
} from "@/lib/metrics/ads-audit";

const WINDOW = { from: "2026-11-24", to: "2026-11-30" };
const DAYS = Array.from({ length: 7 }, (_, i) => `2026-11-${24 + i}`);

const campaign = (over: Partial<AuditCampaign> = {}): AuditCampaign => ({
  id: "c1",
  name: "Sales_Wanita25-34_202611",
  objective: "OUTCOME_SALES",
  status: "ACTIVE",
  dailyBudget: 1_000_000,
  startTime: "2026-11-01",
  ...over,
});

const ADSETS: AuditAdSet[] = [
  { id: "s1", campaignId: "c1", name: "Set A", status: "ACTIVE", dailyBudget: null },
  { id: "s2", campaignId: "c1", name: "Set B", status: "ACTIVE", dailyBudget: null },
];
const ADS: AuditAd[] = [
  { id: "a1", adSetId: "s1", name: "Ad 1", status: "ACTIVE" },
  { id: "a2", adSetId: "s1", name: "Ad 2", status: "ACTIVE" },
  { id: "a3", adSetId: "s2", name: "Ad 3", status: "ACTIVE" },
  { id: "a4", adSetId: "s2", name: "Ad 4", status: "ACTIVE" },
];
const AD_SET_OF: Record<string, string> = { a1: "s1", a2: "s1", a3: "s2", a4: "s2" };

/** Healthy day per ad: Rp250k spend (campaign Rp1jt = 100% pacing), CTR 1%, frequency 2, 5 purchases. */
function rowsFor(over: Partial<AuditRow> | ((adId: string, date: string) => Partial<AuditRow>) = {}): AuditRow[] {
  return DAYS.flatMap((date) =>
    ADS.map((a) => ({
      date,
      campaignId: "c1",
      adSetId: AD_SET_OF[a.id]!,
      adId: a.id,
      spend: 250_000,
      impressions: 10_000,
      reach: 5_000,
      linkClicks: 100,
      results: 5,
      resultType: "purchase",
      purchaseValue: 2_000_000,
      ...(typeof over === "function" ? over(a.id, date) : over),
    })),
  );
}

const DEMOS: AuditDemographic[] = [
  { campaignId: "c1", age: "18-24", gender: "female", spend: 1_000_000, impressions: 50_000, results: 20 },
  { campaignId: "c1", age: "25-34", gender: "female", spend: 2_000_000, impressions: 80_000, results: 40 },
  { campaignId: "c1", age: "18-24", gender: "male", spend: 800_000, impressions: 40_000, results: 10 },
  { campaignId: "c1", age: "25-34", gender: "male", spend: 1_200_000, impressions: 60_000, results: 15 },
];

function input(over: Partial<AuditInput> = {}): AuditInput {
  return { campaigns: [campaign()], adSets: ADSETS, ads: ADS, rows: rowsFor(), demographics: DEMOS, window: WINDOW, ...over };
}

const only = (fs: AuditFinding[], rule: string) => fs.filter((f) => f.rule === rule);
const sev = (fs: AuditFinding[], rule: string) => only(fs, rule).map((f) => `${f.entityType}:${f.entityId}:${f.severity}`);

describe("healthy account", () => {
  it("produces no findings", () => {
    expect(runAudit(input())).toEqual([]);
  });

  it("ignores rows outside the window", () => {
    const old = rowsFor({ results: 0 }).map((r) => ({ ...r, date: r.date.replace("2026-11", "2026-10") }));
    expect(runAudit(input({ rows: [...rowsFor(), ...old] }))).toEqual([]);
  });
});

describe("1. WASTED_SPEND", () => {
  it("fires on a conversion campaign with spend and no results", () => {
    const fs = runAudit(input({ rows: rowsFor({ results: 0 }) }));
    expect(sev(fs, "WASTED_SPEND")).toEqual(["CAMPAIGN:c1:CRITICAL"]);
    expect(only(fs, "WASTED_SPEND")[0]!.estSaving).toBe(7_000_000);
    expect(only(fs, "WASTED_SPEND")[0]!.category).toBe("BUDGET");
  });

  it("flags only the ad set when the rest of the campaign converts", () => {
    const fs = runAudit(input({ rows: rowsFor((ad) => (AD_SET_OF[ad] === "s2" ? { results: 0 } : {})) }));
    expect(sev(fs, "WASTED_SPEND")).toEqual(["ADSET:s2:CRITICAL"]);
  });

  it("is WARNING between the minimum and the critical spend", () => {
    const fs = runAudit(input({ rows: rowsFor({ results: 0, spend: 40_000 }) }));
    expect(sev(fs, "WASTED_SPEND")).toEqual(["CAMPAIGN:c1:WARNING"]);
  });

  it("does not fire with results, for awareness campaigns, or below the volume guard", () => {
    expect(only(runAudit(input()), "WASTED_SPEND")).toEqual([]);
    expect(only(runAudit(input({ rows: rowsFor({ results: 0, resultType: "reach" }) })), "WASTED_SPEND")).toEqual([]);
    expect(only(runAudit(input({ rows: rowsFor({ results: 0, spend: 10_000 }) })), "WASTED_SPEND")).toEqual([]);
  });

  it("falls back to the objective when result types are missing", () => {
    const rows = rowsFor({ results: 0, resultType: null });
    expect(sev(runAudit(input({ rows })), "WASTED_SPEND")).toEqual(["CAMPAIGN:c1:CRITICAL"]);
    const awareness = input({ rows, campaigns: [campaign({ objective: "OUTCOME_AWARENESS" })] });
    expect(only(runAudit(awareness), "WASTED_SPEND")).toEqual([]);
  });

  it("scales the money guard per currency", () => {
    const usd = runAudit(input({ rows: rowsFor({ results: 0, spend: 3 }) }), { currency: "USD" });
    expect(sev(usd, "WASTED_SPEND")).toEqual(["CAMPAIGN:c1:WARNING"]);
    expect(moneyScaleFor("IDR")).toBe(1);
    expect(moneyScaleFor("xyz")).toBe(moneyScaleFor("USD"));
  });
});

describe("2. BUDGET_PACING", () => {
  it("flags under-delivery: INFO below 60%, WARNING below 30%", () => {
    expect(sev(runAudit(input({ rows: rowsFor({ spend: 100_000 }) })), "BUDGET_PACING")).toEqual(["CAMPAIGN:c1:INFO"]);
    expect(sev(runAudit(input({ rows: rowsFor({ spend: 50_000 }) })), "BUDGET_PACING")).toEqual(["CAMPAIGN:c1:WARNING"]);
  });

  it("flags overspend: WARNING above 110%, CRITICAL above 150% with saving", () => {
    expect(sev(runAudit(input({ rows: rowsFor({ spend: 300_000 }) })), "BUDGET_PACING")).toEqual(["CAMPAIGN:c1:WARNING"]);
    const fs = only(runAudit(input({ rows: rowsFor({ spend: 400_000 }) })), "BUDGET_PACING");
    expect(fs.map((f) => f.severity)).toEqual(["CRITICAL"]);
    expect(fs[0]!.estSaving).toBe(600_000 * 7);
  });

  it("uses ad set budgets when the campaign has none", () => {
    const sets = ADSETS.map((s) => ({ ...s, dailyBudget: 500_000 }));
    expect(only(runAudit(input({ campaigns: [campaign({ dailyBudget: null })], adSets: sets })), "BUDGET_PACING")).toEqual([]);
    const tight = ADSETS.map((s) => ({ ...s, dailyBudget: 300_000 }));
    expect(sev(runAudit(input({ campaigns: [campaign({ dailyBudget: null })], adSets: tight })), "BUDGET_PACING")).toEqual([
      "CAMPAIGN:c1:CRITICAL",
    ]);
  });

  it("skips campaigns that started less than 3 days before the window end", () => {
    const rows = rowsFor({ spend: 50_000 });
    expect(only(runAudit(input({ rows, campaigns: [campaign({ startTime: "2026-11-29" })] })), "BUDGET_PACING")).toEqual([]);
  });

  it("does not fire inside 60–110% or for paused campaigns", () => {
    expect(only(runAudit(input({ rows: rowsFor({ spend: 200_000 }) })), "BUDGET_PACING")).toEqual([]);
    expect(only(runAudit(input({ rows: rowsFor({ spend: 50_000 }), campaigns: [campaign({ status: "PAUSED" })] })), "BUDGET_PACING")).toEqual([]);
  });
});

describe("3. CREATIVE_VARIETY", () => {
  const paused = ADS.map((a) => (a.id === "a2" ? { ...a, status: "PAUSED" } : a));

  it("fires on an active ad set with fewer than 2 active ads", () => {
    const fs = only(runAudit(input({ ads: paused })), "CREATIVE_VARIETY");
    expect(fs.map((f) => `${f.entityId}:${f.severity}:${f.current}`)).toEqual(["s1:WARNING:1"]);
  });

  it("is INFO for a modest spend and silent below the guard", () => {
    const rows = rowsFor((ad) => (AD_SET_OF[ad] === "s1" ? { spend: 20_000 } : {}));
    expect(sev(runAudit(input({ ads: paused, rows })), "CREATIVE_VARIETY")).toEqual(["ADSET:s1:INFO"]);
    const tiny = rowsFor((ad) => (AD_SET_OF[ad] === "s1" ? { spend: 1_000 } : {}));
    expect(only(runAudit(input({ ads: paused, rows: tiny })), "CREATIVE_VARIETY")).toEqual([]);
  });

  it("is skipped when the platform reports no ad entities", () => {
    expect(only(runAudit(input({ ads: [] })), "CREATIVE_VARIETY")).toEqual([]);
  });
});

describe("4. LOW_CTR", () => {
  it("fires below half the account median; CRITICAL below a quarter with high spend", () => {
    const crit = runAudit(input({ rows: rowsFor((ad) => (ad === "a4" ? { linkClicks: 20 } : {})) }));
    expect(sev(crit, "LOW_CTR")).toEqual(["AD:a4:CRITICAL"]);
    const f = only(crit, "LOW_CTR")[0]!;
    expect(f.current).toBeCloseTo(0.2);
    expect(f.expected).toBeCloseTo(1);
    expect(f.estSaving).toBeCloseTo(1_750_000 * 0.8);

    const warn = runAudit(input({ rows: rowsFor((ad) => (ad === "a4" ? { linkClicks: 40 } : {})) }));
    expect(sev(warn, "LOW_CTR")).toEqual(["AD:a4:WARNING"]);
  });

  it("does not fire above half the median or with too few ads for a median", () => {
    expect(only(runAudit(input({ rows: rowsFor((ad) => (ad === "a4" ? { linkClicks: 60 } : {})) })), "LOW_CTR")).toEqual([]);
    const sparse = rowsFor((ad) => (ad === "a4" ? { linkClicks: 10 } : { impressions: 100 }));
    expect(only(runAudit(input({ rows: sparse })), "LOW_CTR")).toEqual([]);
  });

  it("skips paused ads", () => {
    const ads = ADS.map((a) => (a.id === "a4" ? { ...a, status: "PAUSED" } : a));
    expect(only(runAudit(input({ ads, rows: rowsFor((ad) => (ad === "a4" ? { linkClicks: 10 } : {})) })), "LOW_CTR")).toEqual([]);
  });
});

describe("5. SPEND_CONCENTRATION", () => {
  it("INFO above 60% share, WARNING above 85%", () => {
    const info = runAudit(input({ rows: rowsFor((ad) => ({ spend: ad === "a1" ? 700_000 : 100_000 })) }));
    expect(sev(info, "SPEND_CONCENTRATION")).toEqual(["CAMPAIGN:c1:INFO"]);
    expect(only(info, "SPEND_CONCENTRATION")[0]!.message).toContain("Ad 1");
    const warn = runAudit(input({ rows: rowsFor((ad) => ({ spend: ad === "a1" ? 1_800_000 : 100_000 })) }));
    expect(sev(warn, "SPEND_CONCENTRATION")).toEqual(["CAMPAIGN:c1:WARNING"]);
  });

  it("does not fire with balanced spend, a single ad, or a small campaign", () => {
    expect(only(runAudit(input()), "SPEND_CONCENTRATION")).toEqual([]);
    const single = rowsFor().filter((r) => r.adId === "a1");
    expect(only(runAudit(input({ rows: single })), "SPEND_CONCENTRATION")).toEqual([]);
    const small = rowsFor((ad) => ({ spend: ad === "a1" ? 10_000 : 1_000 }));
    expect(only(runAudit(input({ rows: small })), "SPEND_CONCENTRATION")).toEqual([]);
  });
});

describe("6. TRACKING_MISSING", () => {
  it("fires on a sales campaign without purchase value (null or 0)", () => {
    expect(sev(runAudit(input({ rows: rowsFor({ purchaseValue: null }) })), "TRACKING_MISSING")).toEqual(["CAMPAIGN:c1:CRITICAL"]);
    expect(sev(runAudit(input({ rows: rowsFor({ purchaseValue: 0, spend: 40_000 }) })), "TRACKING_MISSING")).toEqual([
      "CAMPAIGN:c1:WARNING",
    ]);
    expect(only(runAudit(input({ rows: rowsFor({ purchaseValue: null }) })), "TRACKING_MISSING")[0]!.category).toBe("TRACKING");
  });

  it("recognises other platforms' sales objectives", () => {
    const tiktok = input({ rows: rowsFor({ purchaseValue: null }), campaigns: [campaign({ objective: "PRODUCT_SALES" })] });
    expect(only(runAudit(tiktok), "TRACKING_MISSING")).toHaveLength(1);
  });

  it("does not fire for non-sales objectives, with value, or below the guard", () => {
    const traffic = input({ rows: rowsFor({ purchaseValue: null }), campaigns: [campaign({ objective: "OUTCOME_TRAFFIC" })] });
    expect(only(runAudit(traffic), "TRACKING_MISSING")).toEqual([]);
    expect(only(runAudit(input()), "TRACKING_MISSING")).toEqual([]);
    expect(only(runAudit(input({ rows: rowsFor({ purchaseValue: null, spend: 10_000 }) })), "TRACKING_MISSING")).toEqual([]);
  });
});

describe("7. SEGMENT_WASTE", () => {
  const seg = (spend: number, over: Partial<AuditDemographic> = {}): AuditDemographic => ({
    campaignId: "c1",
    age: "55-64",
    gender: "male",
    spend,
    impressions: 20_000,
    results: 0,
    ...over,
  });

  it("fires on a segment spending without results", () => {
    const fs = only(runAudit(input({ demographics: [...DEMOS, seg(500_000)] })), "SEGMENT_WASTE");
    expect(fs.map((f) => `${f.entityType}:${f.entityId}:${f.severity}`)).toEqual(["SEGMENT:55-64|male:WARNING"]);
    expect(fs[0]!.entityName).toBe("55-64 · Pria");
    expect(fs[0]!.estSaving).toBe(500_000);
    expect(sev(runAudit(input({ demographics: [...DEMOS, seg(2_500_000)] })), "SEGMENT_WASTE")).toEqual([
      "SEGMENT:55-64|male:CRITICAL",
    ]);
  });

  it("sums a segment across campaigns before judging it", () => {
    const camps = [campaign(), campaign({ id: "c2", name: "Sales_Pria_202611" })];
    const demos = [...DEMOS, seg(200_000), seg(200_000, { campaignId: "c2" })];
    expect(sev(runAudit(input({ campaigns: camps, demographics: demos })), "SEGMENT_WASTE")).toEqual(["SEGMENT:55-64|male:WARNING"]);
  });

  it("does not fire below the guard, when the account has few results, or for awareness campaigns", () => {
    expect(only(runAudit(input({ demographics: [...DEMOS, seg(100_000)] })), "SEGMENT_WASTE")).toEqual([]);
    const fewResults = DEMOS.map((d) => ({ ...d, results: 1 }));
    expect(only(runAudit(input({ demographics: [...fewResults, seg(900_000)] })), "SEGMENT_WASTE")).toEqual([]);
    const aw = campaign({ id: "aw", name: "Awareness_Umum_202611", objective: "OUTCOME_AWARENESS", dailyBudget: null });
    const demos = [...DEMOS, seg(900_000, { campaignId: "aw" })];
    expect(only(runAudit(input({ campaigns: [campaign(), aw], demographics: demos })), "SEGMENT_WASTE")).toEqual([]);
  });
});

describe("8. HIGH_FREQUENCY", () => {
  it("WARNING above 4, CRITICAL above 6", () => {
    expect(sev(runAudit(input({ rows: rowsFor({ reach: 2_000 }) })), "HIGH_FREQUENCY")).toEqual(["ADSET:s1:WARNING", "ADSET:s2:WARNING"]);
    expect(sev(runAudit(input({ rows: rowsFor({ reach: 1_500 }) })), "HIGH_FREQUENCY")).toEqual(["ADSET:s1:CRITICAL", "ADSET:s2:CRITICAL"]);
  });

  it("does not fire at 4 or below, or under the impressions guard", () => {
    expect(only(runAudit(input({ rows: rowsFor({ reach: 2_500 }) })), "HIGH_FREQUENCY")).toEqual([]);
    expect(only(runAudit(input({ rows: rowsFor({ impressions: 300, reach: 30 }) })), "HIGH_FREQUENCY")).toEqual([]);
  });
});

describe("9. NAMING", () => {
  it("flags an active campaign whose name breaks the pattern", () => {
    const fs = only(runAudit(input({ campaigns: [campaign({ name: "Promo Natal" })] })), "NAMING");
    expect(fs.map((f) => f.severity)).toEqual(["INFO"]);
    expect(fs[0]!.message).toContain(DEFAULT_NAMING_PATTERN);
    expect(fs[0]!.recommendation).toContain("Sales_Wanita25-34_202611");
  });

  it("uses the client pattern", () => {
    const opts = { namingPattern: "{Brand}_{Objektif}_{Tanggal}" };
    expect(only(runAudit(input({ campaigns: [campaign({ name: "Kopi_Sales_Des2026" })] }), opts), "NAMING")).toEqual([]);
    expect(only(runAudit(input(), opts), "NAMING")).toEqual([]); // Sales_Wanita25-34_202611 also fits 3 parts + date
    expect(only(runAudit(input({ campaigns: [campaign({ name: "Kopi_Sales" })] }), opts), "NAMING")).toHaveLength(1);
  });

  it("ignores paused campaigns", () => {
    expect(only(runAudit(input({ campaigns: [campaign({ name: "x", status: "PAUSED" })] })), "NAMING")).toEqual([]);
  });
});

describe("naming matcher", () => {
  it("accepts tolerant date formats", () => {
    for (const d of ["202611", "20261130", "1126", "2611", "112026", "301126", "2026-11", "30-11-2026", "30/11/26", "Nov2026", "des26", "Desember-2026", "2026Nov", "Q4-2026", "2026"])
      expect(isDateToken(d), d).toBe(true);
    for (const d of ["", "abc", "Marketing", "Wanita25-34", "999999", "1399", "12345", "Promo"]) expect(isDateToken(d), d).toBe(false);
  });

  it("matches the default pattern with spacing, case, multi-part audiences and suffixes", () => {
    expect(matchesNamingPattern("Sales_Wanita25-34_202611")).toBe(true);
    expect(matchesNamingPattern(" Sales _ Wanita 25-34 _ Nov2026 ")).toBe(true);
    expect(matchesNamingPattern("Sales_Wanita_25-34_202611")).toBe(true);
    expect(matchesNamingPattern("Sales_Wanita25-34_202611_v2")).toBe(true);
    expect(matchesNamingPattern("Sales_Wanita25-34")).toBe(false);
    expect(matchesNamingPattern("Sales_Wanita_Natal")).toBe(false);
    expect(matchesNamingPattern("Promo Natal 2026")).toBe(false);
  });

  it("handles literals and mixed parts", () => {
    expect(matchesNamingPattern("MIX_Sales_202612", "MIX_{Objektif}_{Tanggal}")).toBe(true);
    expect(matchesNamingPattern("ABC_Sales_202612", "MIX_{Objektif}_{Tanggal}")).toBe(false);
    expect(matchesNamingPattern("Kopi-202612_Sales", "{Brand}-{Tanggal}_{Objektif}")).toBe(true);
    expect(matchesNamingPattern("Kopi_Sales", "{Brand}-{Tanggal}_{Objektif}")).toBe(false);
  });

  it("parses patterns and builds examples", () => {
    expect(parseNamingPattern("")).toBeNull();
    expect(parseNamingPattern(" _ ")).toBeNull();
    expect(parseNamingPattern(DEFAULT_NAMING_PATTERN)?.map((s) => s.kind)).toEqual(["any", "any", "date"]);
    expect(matchesNamingPattern("anything", "")).toBe(true);
    expect(namingExample(null, "2026-12-03")).toBe("Sales_Wanita25-34_202612");
    expect(namingExample("{Brand}_{Tanggal}", "2026-12-03")).toBe("Brand_202612");
  });
});

describe("10. SETUP_INCOMPLETE", () => {
  it("INFO when one piece is missing, WARNING when both are", () => {
    expect(sev(runAudit(input({ campaigns: [campaign({ startTime: null })] })), "SETUP_INCOMPLETE")).toEqual(["CAMPAIGN:c1:INFO"]);
    const noBudget = only(runAudit(input({ campaigns: [campaign({ dailyBudget: null })] })), "SETUP_INCOMPLETE");
    expect(noBudget.map((f) => f.severity)).toEqual(["INFO"]);
    expect(noBudget[0]!.message).toContain("budget harian");
    expect(sev(runAudit(input({ campaigns: [campaign({ dailyBudget: null, startTime: null })] })), "SETUP_INCOMPLETE")).toEqual([
      "CAMPAIGN:c1:WARNING",
    ]);
  });

  it("accepts ad set budgets and ignores paused campaigns", () => {
    const sets = ADSETS.map((s) => ({ ...s, dailyBudget: 500_000 }));
    expect(only(runAudit(input({ campaigns: [campaign({ dailyBudget: null })], adSets: sets })), "SETUP_INCOMPLETE")).toEqual([]);
    expect(only(runAudit(input({ campaigns: [campaign({ dailyBudget: null, startTime: null, status: "PAUSED" })] })), "SETUP_INCOMPLETE")).toEqual(
      [],
    );
  });
});

describe("findings, score and fingerprints", () => {
  const messy = () =>
    input({
      campaigns: [campaign({ name: "Promo", startTime: null })],
      rows: rowsFor((ad) => ({ results: 0, purchaseValue: null, reach: 1_500, linkClicks: ad === "a4" ? 10 : 100 })),
    });

  it("covers every rule with a category and Indonesian copy without em dashes", () => {
    expect(Object.keys(RULE_CATEGORY).sort()).toEqual([...AUDIT_RULES].sort());
    const fs = runAudit(messy());
    for (const f of fs) {
      expect(f.message).not.toMatch(/—/);
      expect(f.recommendation).not.toMatch(/—/);
      expect(f.category).toBe(RULE_CATEGORY[f.rule]);
    }
  });

  it("sorts CRITICAL first, then bigger saving", () => {
    const fs = runAudit(messy());
    const ranks = fs.map((f) => (f.severity === "CRITICAL" ? 2 : f.severity === "WARNING" ? 1 : 0));
    expect(ranks).toEqual([...ranks].sort((a, b) => b - a));
    const crit = fs.filter((f) => f.severity === "CRITICAL").map((f) => f.estSaving);
    expect(crit).toEqual([...crit].sort((a, b) => b - a));
  });

  it("fingerprints are rule + entity and stable across runs", () => {
    const a = runAudit(messy()).map((f) => f.fingerprint);
    const b = runAudit(messy()).map((f) => f.fingerprint);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(a.length);
    expect(fingerprintOf("LOW_CTR", "AD", "a4")).toBe("LOW_CTR:AD:a4");
    expect(a).toContain("LOW_CTR:AD:a4");
    // a different amount does not change the fingerprint
    const c = runAudit(input({ rows: rowsFor({ results: 0, spend: 300_000 }) })).find((f) => f.rule === "WASTED_SPEND");
    expect(c?.fingerprint).toBe("WASTED_SPEND:CAMPAIGN:c1");
  });

  it("score = 100 − weights, floor 0", () => {
    expect(auditScore([])).toBe(100);
    expect(auditScore([{ severity: "CRITICAL" }, { severity: "WARNING" }, { severity: "INFO" }])).toBe(76);
    expect(auditScore(Array.from({ length: 8 }, () => ({ severity: "CRITICAL" as const })))).toBe(0);
  });
});

describe("mergeFindingReviews", () => {
  const prev = (over: Partial<PreviousFinding>): PreviousFinding => ({
    platform: "META",
    fingerprint: "X",
    status: "OPEN",
    assigneeId: null,
    note: null,
    reviewedById: null,
    reviewedAt: null,
    ...over,
  });
  const reviewedAt = new Date("2026-11-20T03:00:00Z");

  it("marks unmatched findings as new and OPEN", () => {
    const [m] = mergeFindingReviews([], [{ platform: "META", fingerprint: "A" }]);
    expect(m).toMatchObject({ status: "OPEN", isNew: true, reopened: false, assigneeId: null });
  });

  it("carries ACCEPTED and DISMISSED with PIC, note and reviewer", () => {
    const merged = mergeFindingReviews(
      [
        prev({ fingerprint: "A", status: "ACCEPTED", assigneeId: "u1", note: "dikerjakan", reviewedById: "u2", reviewedAt }),
        prev({ fingerprint: "B", status: "DISMISSED", note: "musiman", reviewedById: "u2", reviewedAt }),
      ],
      [
        { platform: "META", fingerprint: "A" },
        { platform: "META", fingerprint: "B" },
      ],
    );
    expect(merged[0]).toMatchObject({ status: "ACCEPTED", assigneeId: "u1", note: "dikerjakan", reviewedById: "u2", isNew: false });
    expect(merged[1]).toMatchObject({ status: "DISMISSED", note: "musiman", isNew: false, reopened: false });
  });

  it("reopens DONE findings that reappear, keeping the PIC and adding a note", () => {
    const [m] = mergeFindingReviews(
      [prev({ fingerprint: "A", status: "DONE", assigneeId: "u1", note: "budget diturunkan", reviewedById: "u2", reviewedAt })],
      [{ platform: "META", fingerprint: "A" }],
    );
    expect(m).toMatchObject({ status: "OPEN", assigneeId: "u1", reviewedById: null, reviewedAt: null, reopened: true, isNew: false });
    expect(m!.note).toContain("Muncul lagi");
    expect(m!.note).toContain("budget diturunkan");
  });

  it("matches on platform + fingerprint", () => {
    const [m] = mergeFindingReviews([prev({ platform: "GOOGLE", fingerprint: "A", status: "DISMISSED" })], [{ platform: "META", fingerprint: "A" }]);
    expect(m).toMatchObject({ status: "OPEN", isNew: true });
  });

  it("reopen note has no em dash and is capped", () => {
    expect(reopenNote(null, null)).toBe("Muncul lagi di audit terbaru setelah ditandai selesai.");
    expect(reopenNote(reviewedAt, "x".repeat(2000)).length).toBe(1000);
    expect(reopenNote(reviewedAt, "a")).not.toMatch(/—/);
  });
});

describe("ADS_AUDIT mock review", () => {
  it("is deterministic with both headings and exactly 5 numbered actions", async () => {
    const { generateMockAuditReview } = await import("@/lib/providers/openrouter/mock");
    const findings = runAudit(
      input({ campaigns: [campaign({ name: "Promo" })], rows: rowsFor({ results: 0, purchaseValue: null, reach: 1_500 }) }),
    ).map((f) => ({
      platform: "META",
      category: f.category,
      severity: f.severity,
      rule: f.rule,
      entity: f.entityName,
      message: f.message,
      recommendation: f.recommendation,
      estSaving: f.estSaving,
      status: "OPEN",
    }));
    const review = { clientName: "Kopi", currency: "IDR", score: auditScore(findings), window: WINDOW, findings };
    const a = generateMockAuditReview(review);
    expect(generateMockAuditReview(review)).toBe(a);
    expect(a).toMatch(/^## Ringkasan audit\n/);
    expect(a).toContain("\n## 5 aksi prioritas\n");
    const actions = a.split("## 5 aksi prioritas\n")[1]!.split("\n");
    expect(actions.map((l) => l.slice(0, 3))).toEqual(["1. ", "2. ", "3. ", "4. ", "5. "]);
    expect(a).not.toMatch(/—/);
    const empty = generateMockAuditReview({ ...review, score: 100, findings: [] });
    expect(empty.split("## 5 aksi prioritas\n")[1]!.split("\n")).toHaveLength(5);
  });
});
