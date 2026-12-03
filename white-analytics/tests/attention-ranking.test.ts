import { describe, expect, it } from "vitest";
import {
  ALERT_CAP,
  AUDIT_OK,
  attentionScore,
  DROP_CAP,
  kpiDrop,
  rankAttention,
  type AttentionInput,
} from "@/lib/metrics/attention";

const client = (over: Partial<AttentionInput> & { id: string }): AttentionInput => ({
  name: over.id,
  auditScore: null,
  criticalAlerts: 0,
  kpis: [],
  ...over,
});

describe("kpiDrop", () => {
  it("counts drops of 20% or more", () => {
    expect(kpiDrop("results", 80, 100)).toBeCloseTo(0.2);
    expect(kpiDrop("results", 81, 100)).toBeNull();
    expect(kpiDrop("clicks", 0, 200)).toBe(1);
  });
  it("ignores growth and low volume", () => {
    expect(kpiDrop("results", 150, 100)).toBeNull();
    expect(kpiDrop("results", 2, 9)).toBeNull(); // below MIN_PREVIOUS
    expect(kpiDrop("engagements", 0, 0)).toBeNull();
  });
});

describe("attentionScore", () => {
  it("scores nothing for a healthy client", () => {
    const s = attentionScore(
      client({ id: "a", auditScore: 92, kpis: [{ metric: "clicks", current: 110, previous: 100 }] }),
    );
    expect(s.score).toBe(0);
    expect(s.reasons).toEqual([]);
  });
  it("audit below the bar adds the gap", () => {
    expect(attentionScore(client({ id: "a", auditScore: 50 })).score).toBe(AUDIT_OK - 50);
    expect(attentionScore(client({ id: "a", auditScore: AUDIT_OK })).score).toBe(0);
  });
  it("critical alerts add points up to a cap", () => {
    expect(attentionScore(client({ id: "a", criticalAlerts: 1 })).score).toBe(25);
    expect(attentionScore(client({ id: "a", criticalAlerts: 10 })).score).toBe(ALERT_CAP);
  });
  it("KPI drops add points per metric, capped, with the rounded percentage", () => {
    const s = attentionScore(
      client({
        id: "a",
        kpis: [
          { metric: "results", current: 50, previous: 100 },
          { metric: "clicks", current: 0, previous: 500 },
        ],
      }),
    );
    expect(s.reasons).toEqual([
      { kind: "kpi", metric: "clicks", dropPct: 100, points: DROP_CAP },
      { kind: "kpi", metric: "results", dropPct: 50, points: 25 },
    ]);
    expect(s.score).toBe(DROP_CAP + 25);
  });
  it("orders reasons by weight", () => {
    const s = attentionScore(
      client({
        id: "a",
        auditScore: 70,
        criticalAlerts: 2,
        kpis: [{ metric: "results", current: 70, previous: 100 }],
      }),
    );
    expect(s.reasons.map((r) => r.kind)).toEqual(["alerts", "kpi", "audit"]);
    expect(s.score).toBe(50 + 15 + 10);
  });
});

describe("rankAttention", () => {
  const inputs = [
    client({ id: "ok", auditScore: 95 }),
    client({ id: "low-audit", auditScore: 40 }),
    client({ id: "alerts", criticalAlerts: 3 }),
    client({ id: "drop", kpis: [{ metric: "clicks", current: 60, previous: 100 }] }),
    client({ id: "never-audited" }),
  ];
  it("ranks by score, drops clients without a signal", () => {
    expect(rankAttention(inputs).map((x) => x.id)).toEqual(["alerts", "low-audit", "drop"]);
  });
  it("limits to the top N (default 5)", () => {
    const many = Array.from({ length: 8 }, (_, i) => client({ id: `c${i}`, auditScore: 10 + i }));
    expect(rankAttention(many)).toHaveLength(5);
    expect(rankAttention(many, 2).map((x) => x.id)).toEqual(["c0", "c1"]);
  });
  it("breaks ties by name", () => {
    const tie = [
      client({ id: "2", name: "Zeta", auditScore: 60 }),
      client({ id: "1", name: "Alfa", auditScore: 60 }),
    ];
    expect(rankAttention(tie).map((x) => x.name)).toEqual(["Alfa", "Zeta"]);
  });
  it("handles an empty portfolio", () => {
    expect(rankAttention([])).toEqual([]);
  });
});
