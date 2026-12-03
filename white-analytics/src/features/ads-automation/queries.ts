import "server-only";
import { cache } from "react";
import { db, type AdPlatform } from "@/lib/db";
import { addDays, todayUtc, toISODate } from "@/lib/dates";
import { severityRank, type AnomalySeverity } from "@/lib/metrics/ads-anomaly";
import { CHANNEL_LABEL, accountAlertPlatform } from "@/features/ads/channels";
import { aa } from "./strings";
import {
  auditScore,
  auditSeverityRank,
  type AuditCategory,
  type AuditSeverity,
  type FindingStatus,
} from "@/lib/metrics/ads-audit";

/** Unresolved alerts shown in the panel: the last 14 days. */
export const ALERT_WINDOW_DAYS = 14;
/** "Riwayat": resolved or dismissed alerts of the last 30 days. */
export const ALERT_HISTORY_DAYS = 30;

export type Pic = { id: string; name: string };

export type AlertItem = {
  id: string;
  rule: string;
  severity: AnomalySeverity;
  campaignId: string;
  campaignName: string | null;
  /** latest day this rule fired for this campaign (YYYY-MM-DD) */
  date: string;
  /** how many days in the window it fired */
  days: number;
  message: string;
  status: "OPEN" | "IN_PROGRESS";
  assigneeId: string | null;
  assigneeName: string | null;
  note: string | null;
};

export type AlertHistoryItem = {
  id: string;
  rule: string;
  severity: AnomalySeverity;
  campaignName: string | null;
  date: string;
  days: number;
  status: "RESOLVED" | "DISMISSED";
  resolvedAt: string;
  resolvedByName: string | null;
  note: string | null;
};

export type AlertsPanelData = {
  alerts: AlertItem[];
  history: AlertHistoryItem[];
  pics: Pic[];
  lastCheckedAt: string | null;
  weeklyInsight: { createdAt: string; isMock: boolean } | null;
};

/** People who can be PIC on a client: active admins + active client members. */
export const listPics = cache(async (clientId: string): Promise<Pic[]> => {
  const users = await db.user.findMany({
    where: { isActive: true, OR: [{ role: "ADMIN" }, { memberships: { some: { clientId } } }] },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });
  return users.map((u) => ({ id: u.id, name: u.name || u.email }));
});

async function userNames(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (unique.length === 0) return new Map();
  const users = await db.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, email: true } });
  return new Map(users.map((u) => [u.id, u.name || u.email]));
}

/**
 * Open and in-progress alerts collapsed per rule + campaign (latest day wins,
 * `days` counts repeats), worst first. A group is IN_PROGRESS when any of its
 * rows is; PIC and note come from the latest row that has them. Plus the
 * resolved/dismissed history, PIC options, last detection run and ADS insight.
 */
export const getAlertsPanel = cache(async (clientId: string, platform: AdPlatform | null = null): Promise<AlertsPanelData> => {
  const since = addDays(todayUtc(), -ALERT_WINDOW_DAYS);
  const historySince = addDays(todayUtc(), -ALERT_HISTORY_DAYS);
  const scope = platform ? { platform } : {};
  const [rows, doneRows, job, insight, pics, platformCount] = await Promise.all([
    db.adAlert.findMany({
      where: { clientId, ...scope, status: { in: ["OPEN", "IN_PROGRESS"] }, date: { gte: since } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    db.adAlert.findMany({
      where: { clientId, ...scope, status: { in: ["RESOLVED", "DISMISSED"] }, resolvedAt: { gte: historySince } },
      orderBy: [{ resolvedAt: "desc" }, { date: "desc" }],
      take: 300,
    }),
    db.syncJob.findFirst({
      where: { clientId, kind: "ADS_ANOMALY", status: "SUCCESS" },
      orderBy: { startedAt: "desc" },
      select: { finishedAt: true, startedAt: true },
    }),
    db.aiInsight.findFirst({ where: { clientId, module: "ADS" }, orderBy: { createdAt: "desc" }, select: { createdAt: true, model: true } }),
    listPics(clientId),
    db.adAccount.groupBy({ by: ["platform"], where: { clientId } }).then((g) => g.length),
  ]);

  const campaignIds = [
    ...new Set([...rows, ...doneRows].map((r) => r.campaignId).filter((id) => id && !accountAlertPlatform(id))),
  ];
  const [campaigns, names] = await Promise.all([
    campaignIds.length ? db.adCampaign.findMany({ where: { id: { in: campaignIds } }, select: { id: true, name: true } }) : [],
    userNames([...rows.map((r) => r.assigneeId), ...doneRows.map((r) => r.resolvedById)]),
  ]);
  const campaignNames = new Map(campaigns.map((c) => [c.id, c.name]));
  // Account-level alerts read "Akun" (null); with several channels they name the channel.
  const nameOf = (campaignId: string): string | null => {
    const acct = accountAlertPlatform(campaignId);
    if (acct) return platformCount > 1 ? `${aa.alerts.account} ${CHANNEL_LABEL[acct]}` : null;
    return campaignNames.get(campaignId) ?? null;
  };

  const grouped = new Map<string, AlertItem>();
  for (const r of rows) {
    const key = `${r.rule}|${r.campaignId}`;
    const hit = grouped.get(key);
    if (hit) {
      hit.days++;
      if (r.status === "IN_PROGRESS") hit.status = "IN_PROGRESS";
      if (!hit.assigneeId && r.assigneeId) {
        hit.assigneeId = r.assigneeId;
        hit.assigneeName = names.get(r.assigneeId) ?? null;
      }
      if (!hit.note && r.note) hit.note = r.note;
      continue;
    }
    grouped.set(key, {
      id: r.id,
      rule: r.rule,
      severity: r.severity,
      campaignId: r.campaignId,
      campaignName: nameOf(r.campaignId),
      date: toISODate(r.date),
      days: 1,
      message: r.message,
      status: r.status === "IN_PROGRESS" ? "IN_PROGRESS" : "OPEN",
      assigneeId: r.assigneeId,
      assigneeName: r.assigneeId ? (names.get(r.assigneeId) ?? null) : null,
      note: r.note,
    });
  }
  const alerts = [...grouped.values()].sort(
    (a, b) => severityRank(b.severity) - severityRank(a.severity) || b.date.localeCompare(a.date),
  );

  // one history row per review action (same rule + campaign + resolvedAt)
  const history = new Map<string, AlertHistoryItem>();
  for (const r of doneRows) {
    const at = r.resolvedAt!;
    const key = `${r.rule}|${r.campaignId}|${at.getTime()}`;
    const hit = history.get(key);
    if (hit) {
      hit.days++;
      continue;
    }
    history.set(key, {
      id: r.id,
      rule: r.rule,
      severity: r.severity,
      campaignName: nameOf(r.campaignId),
      date: toISODate(r.date),
      days: 1,
      status: r.status === "DISMISSED" ? "DISMISSED" : "RESOLVED",
      resolvedAt: at.toISOString(),
      resolvedByName: r.resolvedById ? (names.get(r.resolvedById) ?? null) : null,
      note: r.note,
    });
  }

  return {
    alerts,
    history: [...history.values()],
    pics,
    lastCheckedAt: (job?.finishedAt ?? job?.startedAt)?.toISOString() ?? null,
    weeklyInsight: insight ? { createdAt: insight.createdAt.toISOString(), isMock: insight.model === "mock" } : null,
  };
});

// ── Audit ─────────────────────────────────────────────────────

export type AuditFindingItem = {
  id: string;
  auditId: string;
  platform: string;
  rule: string;
  category: AuditCategory;
  severity: AuditSeverity;
  entityType: string;
  entityName: string;
  metric: string;
  current: number | null;
  expected: number | null;
  estSaving: number;
  message: string;
  recommendation: string;
  status: FindingStatus;
  assigneeId: string | null;
  assigneeName: string | null;
  note: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
};

export type AuditHistoryItem = {
  id: string;
  createdAt: string;
  trigger: string;
  score: number;
  critical: number;
  warning: number;
  info: number;
  reviewed: number;
  total: number;
  createdByName: string | null;
};

export type AuditPageData = {
  latest: {
    id: string;
    createdAt: string;
    trigger: string;
    /** score for the selected platform (overall when no filter) */
    score: number;
    /** previous audit's score for the same filter */
    previousScore: number | null;
    summary: string | null;
    isMock: boolean;
  } | null;
  /** platforms with ad accounts or findings, for the filter */
  platforms: string[];
  findings: AuditFindingItem[];
  trend: { date: string; score: number }[];
  history: AuditHistoryItem[];
  pics: Pic[];
  currency: string;
  namingPattern: string | null;
};

const TREND_AUDITS = 30;
const HISTORY_AUDITS = 15;

const isFindingStatus = (s: string): s is FindingStatus => s === "OPEN" || s === "ACCEPTED" || s === "DISMISSED" || s === "DONE";

/** Latest audit + findings (optionally one platform), score trend and history. */
export const getAuditPage = cache(async (clientId: string, platform: AdPlatform | null): Promise<AuditPageData> => {
  const [client, accounts, audits, pics] = await Promise.all([
    db.client.findUnique({ where: { id: clientId }, select: { currency: true, adNamingPattern: true } }),
    db.adAccount.findMany({ where: { clientId }, select: { platform: true, currency: true } }),
    db.adAudit.findMany({
      where: { clientId },
      orderBy: { createdAt: "desc" },
      take: TREND_AUDITS,
      select: {
        id: true,
        createdAt: true,
        trigger: true,
        score: true,
        summary: true,
        model: true,
        createdById: true,
        findings: { select: { platform: true, severity: true, status: true } },
      },
    }),
    listPics(clientId),
  ]);
  const currency = accounts[0]?.currency ?? client?.currency ?? "IDR";
  const base = { pics, currency, namingPattern: client?.adNamingPattern ?? null };
  const platformSet = new Set<string>(accounts.map((a) => a.platform));
  for (const a of audits) for (const f of a.findings) platformSet.add(f.platform);
  const platforms = [...platformSet].sort();

  if (audits.length === 0) return { latest: null, platforms, findings: [], trend: [], history: [], ...base };

  const scoped = (fs: { platform: string; severity: AuditSeverity; status: string }[]) =>
    platform ? fs.filter((f) => f.platform === platform) : fs;
  const scoreOf = (a: (typeof audits)[number]) =>
    platform ? auditScore(scoped(a.findings).filter((f) => f.status !== "DISMISSED")) : a.score;

  const latestAudit = audits[0]!;
  const rows = await db.adAuditFinding.findMany({
    where: { auditId: latestAudit.id, ...(platform ? { platform } : {}) },
  });
  const names = await userNames([
    ...rows.flatMap((r) => [r.assigneeId, r.reviewedById]),
    ...audits.map((a) => a.createdById),
  ]);

  const findings: AuditFindingItem[] = rows
    .map((r) => ({
      id: r.id,
      auditId: r.auditId,
      platform: r.platform,
      rule: r.rule,
      category: r.category as AuditCategory,
      severity: r.severity,
      entityType: r.entityType,
      entityName: r.entityName,
      metric: r.metric,
      current: r.current,
      expected: r.expected,
      estSaving: r.estSaving,
      message: r.message,
      recommendation: r.recommendation,
      status: isFindingStatus(r.status) ? r.status : "OPEN",
      assigneeId: r.assigneeId,
      assigneeName: r.assigneeId ? (names.get(r.assigneeId) ?? null) : null,
      note: r.note,
      reviewedByName: r.reviewedById ? (names.get(r.reviewedById) ?? null) : null,
      reviewedAt: r.reviewedAt?.toISOString() ?? null,
    }))
    .sort((a, b) => auditSeverityRank(b.severity) - auditSeverityRank(a.severity) || b.estSaving - a.estSaving);

  // trend: last audit per day, oldest first
  const perDay = new Map<string, number>();
  for (const a of [...audits].reverse()) perDay.set(toISODate(a.createdAt), scoreOf(a));
  const trend = [...perDay.entries()].map(([date, score]) => ({ date, score }));

  const history: AuditHistoryItem[] = audits.slice(0, HISTORY_AUDITS).map((a) => {
    const fs = scoped(a.findings);
    return {
      id: a.id,
      createdAt: a.createdAt.toISOString(),
      trigger: a.trigger,
      score: scoreOf(a),
      critical: fs.filter((f) => f.severity === "CRITICAL").length,
      warning: fs.filter((f) => f.severity === "WARNING").length,
      info: fs.filter((f) => f.severity === "INFO").length,
      reviewed: fs.filter((f) => f.status !== "OPEN").length,
      total: fs.length,
      createdByName: a.createdById ? (names.get(a.createdById) ?? null) : null,
    };
  });

  return {
    latest: {
      id: latestAudit.id,
      createdAt: latestAudit.createdAt.toISOString(),
      trigger: latestAudit.trigger,
      score: scoreOf(latestAudit),
      previousScore: audits[1] ? scoreOf(audits[1]) : null,
      summary: latestAudit.summary,
      isMock: latestAudit.model === "mock",
    },
    platforms,
    findings,
    trend,
    history,
    ...base,
  };
});

export type AuditSummary = { score: number; open: number; critical: number; createdAt: string } | null;

/** Small badge for the ads dashboard: latest score and findings that still need action. */
export const getAuditSummary = cache(async (clientId: string): Promise<AuditSummary> => {
  const audit = await db.adAudit.findFirst({
    where: { clientId },
    orderBy: { createdAt: "desc" },
    select: { score: true, createdAt: true, findings: { where: { status: { in: ["OPEN", "ACCEPTED"] } }, select: { severity: true } } },
  });
  if (!audit) return null;
  return {
    score: audit.score,
    open: audit.findings.length,
    critical: audit.findings.filter((f) => f.severity === "CRITICAL").length,
    createdAt: audit.createdAt.toISOString(),
  };
});

export type ScheduleItem = {
  id: string;
  name: string;
  cadence: "WEEKLY" | "MONTHLY";
  modules: ("SOCIAL" | "SEO" | "ADS")[];
  withInsight: boolean;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string;
};

export const listSchedules = cache(async (clientId: string): Promise<ScheduleItem[]> => {
  const rows = await db.reportSchedule.findMany({ where: { clientId }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    cadence: r.cadence,
    modules: r.modules,
    withInsight: r.withInsight,
    enabled: r.enabled,
    lastRunAt: r.lastRunAt?.toISOString() ?? null,
    nextRunAt: r.nextRunAt.toISOString(),
  }));
});
