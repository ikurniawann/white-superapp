/**
 * "Klien yang perlu perhatian" on the portfolio: one score per client from three
 * signals, highest first (tested in tests/attention-ranking.test.ts).
 *
 *  - Audit: latest ads audit score below AUDIT_OK → (AUDIT_OK − score) points.
 *  - Alerts: open CRITICAL anomaly alerts → ALERT_POINTS each, capped at ALERT_CAP.
 *  - KPI drop: week-over-week drop of at least DROP_MIN on a metric with enough
 *    volume last week → drop% × DROP_WEIGHT, capped at DROP_CAP per metric.
 *
 * A client with no signal scores 0 and is left out of the list.
 */

export const AUDIT_OK = 80;
export const ALERT_POINTS = 25;
export const ALERT_CAP = 75;
/** Minimum relative drop (0.2 = 20%) before a KPI counts. */
export const DROP_MIN = 0.2;
export const DROP_WEIGHT = 50;
export const DROP_CAP = 40;

export type AttentionMetric = "results" | "clicks" | "engagements";

/** Previous-week volume below which a drop is noise (5 → 2 results is not a story). */
export const MIN_PREVIOUS: Record<AttentionMetric, number> = { results: 10, clicks: 20, engagements: 50 };

export type AttentionInput = {
  id: string;
  name: string;
  /** latest ads audit score (0–100), null when never audited */
  auditScore: number | null;
  criticalAlerts: number;
  kpis: { metric: AttentionMetric; current: number; previous: number }[];
};

export type AttentionReason =
  | { kind: "audit"; score: number; points: number }
  | { kind: "alerts"; count: number; points: number }
  | { kind: "kpi"; metric: AttentionMetric; dropPct: number; points: number };

export type AttentionItem = { id: string; name: string; score: number; reasons: AttentionReason[] };

/** Relative drop (0..1) or null when the metric did not drop enough or has too little volume. */
export function kpiDrop(metric: AttentionMetric, current: number, previous: number): number | null {
  if (!(previous >= MIN_PREVIOUS[metric]) || !Number.isFinite(current)) return null;
  const drop = (previous - Math.max(0, current)) / previous;
  return drop >= DROP_MIN ? drop : null;
}

export function attentionScore(input: AttentionInput): AttentionItem {
  const reasons: AttentionReason[] = [];
  if (input.auditScore != null && input.auditScore < AUDIT_OK) {
    reasons.push({
      kind: "audit",
      score: input.auditScore,
      points: AUDIT_OK - Math.max(0, input.auditScore),
    });
  }
  if (input.criticalAlerts > 0) {
    reasons.push({
      kind: "alerts",
      count: input.criticalAlerts,
      points: Math.min(ALERT_CAP, input.criticalAlerts * ALERT_POINTS),
    });
  }
  for (const k of input.kpis) {
    const drop = kpiDrop(k.metric, k.current, k.previous);
    if (drop == null) continue;
    reasons.push({
      kind: "kpi",
      metric: k.metric,
      dropPct: Math.round(drop * 100),
      points: Math.min(DROP_CAP, Math.round(drop * DROP_WEIGHT)),
    });
  }
  reasons.sort((a, b) => b.points - a.points);
  return { id: input.id, name: input.name, score: reasons.reduce((s, r) => s + r.points, 0), reasons };
}

/** Clients with at least one signal, highest score first (ties by name), top `limit`. */
export function rankAttention(inputs: AttentionInput[], limit = 5): AttentionItem[] {
  return inputs
    .map(attentionScore)
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "id"))
    .slice(0, limit);
}
