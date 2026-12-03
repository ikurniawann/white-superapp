import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { LEAF_INSIGHT_WHERE } from "@/features/ads/leaf";
import { addDays, previousRange, rangeForPreset, todayUtc, toISODate, type DateRange } from "@/lib/dates";
import type { Delta } from "@/lib/metrics";
import { rankAttention, type AttentionInput, type AttentionItem } from "@/lib/metrics/attention";
import {
  getOverviewAds,
  getOverviewSeo,
  getOverviewSocial,
  NON_CONVERSION_RESULT_TYPES,
} from "@/features/overview/queries";
import { ALERT_WINDOW_DAYS, getAuditSummary, type AuditSummary } from "./queries";
import {
  AUTO_INSIGHT_MODULES,
  autoPeriodLabel,
  isAutoPeriod,
  latestAutoPeriod,
  type AutoInsightModule,
  type InsightCadence,
} from "./auto-insight-schedule";

// ── Overview panel ────────────────────────────────────────────

export type AutoInsightKpi = {
  key: "spend" | "results" | "followers" | "engagement" | "clicks";
  current: number;
  /** null for sources without a real connection (mock numbers get no trend) */
  delta: Delta | null;
};

export type AutoInsightPanelData = {
  insight: {
    module: AutoInsightModule;
    content: string;
    createdAt: string;
    isMock: boolean;
    /** every module analysed for the same period */
    modules: AutoInsightModule[];
  } | null;
  /** the insight's period, or the latest scheduled period when none exists yet (YYYY-MM-DD) */
  period: { from: string; to: string; label: string };
  kpis: AutoInsightKpi[];
  audit: AuditSummary;
  alerts: { open: number; critical: number };
};

/** Open + in-progress alerts of the panel window, collapsed per rule + campaign like the alerts panel. */
async function openAlertCounts(
  clientIds: string[],
): Promise<Map<string, { open: number; critical: number }>> {
  const rows = await db.adAlert.findMany({
    where: {
      clientId: { in: clientIds },
      status: { in: ["OPEN", "IN_PROGRESS"] },
      date: { gte: addDays(todayUtc(), -ALERT_WINDOW_DAYS) },
    },
    select: { clientId: true, rule: true, campaignId: true, severity: true },
  });
  const seen = new Set<string>();
  const out = new Map<string, { open: number; critical: number }>();
  // CRITICAL rows first so a group counts as critical when any of its days was
  const sorted = rows.toSorted(
    (a, b) => Number(b.severity === "CRITICAL") - Number(a.severity === "CRITICAL"),
  );
  for (const r of sorted) {
    const key = `${r.clientId}|${r.rule}|${r.campaignId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const c = out.get(r.clientId) ?? { open: 0, critical: 0 };
    c.open++;
    if (r.severity === "CRITICAL") c.critical++;
    out.set(r.clientId, c);
  }
  return out;
}

const MODULE_ORDER: AutoInsightModule[] = ["OVERVIEW", "ADS", "SOCIAL", "SEO"];

/**
 * Latest insight whose period has the shape of an automatic run (Monday to
 * Sunday, or a whole month), the KPI changes of that period vs the one before,
 * open audit findings and open alerts.
 */
export const getAutoInsightPanel = cache(
  async (clientId: string, cadence: InsightCadence): Promise<AutoInsightPanelData> => {
    const now = new Date();
    const [recent, audit, alerts] = await Promise.all([
      db.aiInsight.findMany({
        where: { clientId, module: { in: AUTO_INSIGHT_MODULES } },
        orderBy: { createdAt: "desc" },
        take: 40,
        select: { module: true, dateFrom: true, dateTo: true, content: true, model: true, createdAt: true },
      }),
      getAuditSummary(clientId),
      openAlertCounts([clientId]),
    ]);

    const latest = recent.find((r) => isAutoPeriod({ from: r.dateFrom, to: r.dateTo }));
    const period: DateRange = latest
      ? { from: latest.dateFrom, to: latest.dateTo }
      : latestAutoPeriod(cadence, now);
    const samePeriod = latest
      ? recent.filter(
          (r) => r.dateFrom.getTime() === period.from.getTime() && r.dateTo.getTime() === period.to.getTime(),
        )
      : [];
    const modules = MODULE_ORDER.filter((m) => samePeriod.some((r) => r.module === m));
    const primary = modules.length ? samePeriod.find((r) => r.module === modules[0])! : null;

    const previous = previousRange(period);
    const [social, seo, ads] = await Promise.all([
      getOverviewSocial(clientId, period, previous),
      getOverviewSeo(clientId, period, previous),
      getOverviewAds(clientId, period, previous),
    ]);
    const kpis: AutoInsightKpi[] = [];
    if (ads.hasData) {
      kpis.push({ key: "spend", current: ads.kpis.spend, delta: ads.isDemo ? null : ads.spendDelta });
      kpis.push({ key: "results", current: ads.kpis.results, delta: ads.isDemo ? null : ads.resultsDelta });
    }
    if (social.hasData) {
      kpis.push({
        key: "followers",
        current: social.followers,
        delta: social.isDemo ? null : social.followersDelta,
      });
      kpis.push({
        key: "engagement",
        current: social.engagementRate,
        delta: social.isDemo ? null : social.engagementRateDelta,
      });
    }
    if (seo.hasData)
      kpis.push({ key: "clicks", current: seo.clicks, delta: seo.isDemo ? null : seo.clicksDelta });

    return {
      insight: primary
        ? {
            module: primary.module as AutoInsightModule,
            content: primary.content,
            createdAt: primary.createdAt.toISOString(),
            isMock: primary.model === "mock",
            modules,
          }
        : null,
      period: { from: toISODate(period.from), to: toISODate(period.to), label: autoPeriodLabel(period) },
      kpis,
      audit,
      alerts: alerts.get(clientId) ?? { open: 0, critical: 0 },
    };
  },
);

// ── Portfolio: clients that need attention ───────────────────

export type AttentionRow = AttentionItem & { slug: string };

/** Sums `value` per owner id through an id → owner map. */
function sumByOwner<T>(
  rows: T[],
  owner: (r: T) => string | undefined,
  value: (r: T) => number,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    const o = owner(r);
    if (!o) continue;
    out.set(o, (out.get(o) ?? 0) + value(r));
  }
  return out;
}

/**
 * Signals for the attention list over the given (already access-filtered)
 * clients: latest ads audit score, open critical alerts, and week-over-week
 * change (last 7 complete days vs the 7 before) of ad results, organic clicks
 * and post engagements. Grouped queries, so the cost does not grow per client.
 */
export async function getAttentionList(
  clients: { id: string; name: string; slug: string }[],
  limit = 5,
  now: Date = new Date(),
): Promise<AttentionRow[]> {
  if (clients.length === 0) return [];
  const ids = clients.map((c) => c.id);
  const week = rangeForPreset("7d", now);
  const prev = previousRange(week);
  const span = { gte: prev.from, lte: week.to };

  const [audits, alerts, adAccounts, seoProps, socialAccounts] = await Promise.all([
    db.adAudit.findMany({
      where: { clientId: { in: ids } },
      orderBy: { createdAt: "desc" },
      distinct: ["clientId"],
      select: { clientId: true, score: true },
    }),
    openAlertCounts(ids),
    db.adAccount.findMany({ where: { clientId: { in: ids } }, select: { id: true, clientId: true } }),
    db.seoProperty.findMany({ where: { clientId: { in: ids } }, select: { id: true, clientId: true } }),
    db.socialAccount.findMany({
      where: { clientId: { in: ids }, isCompetitor: false },
      select: { id: true, clientId: true },
    }),
  ]);
  const accountOwner = new Map(adAccounts.map((a) => [a.id, a.clientId]));
  const propOwner = new Map(seoProps.map((p) => [p.id, p.clientId]));
  const socialOwner = new Map(socialAccounts.map((s) => [s.id, s.clientId]));

  const [adRows, seoRows, postRows] = await Promise.all([
    adAccounts.length
      ? db.adDailyInsight.groupBy({
          by: ["adAccountId", "date"],
          where: {
            adAccountId: { in: adAccounts.map((a) => a.id) },
            AND: [LEAF_INSIGHT_WHERE],
            date: span,
            OR: [{ resultType: null }, { resultType: { notIn: [...NON_CONVERSION_RESULT_TYPES] } }],
          },
          _sum: { results: true },
        })
      : [],
    seoProps.length
      ? db.seoDailyMetric.findMany({
          where: { propertyId: { in: seoProps.map((p) => p.id) }, date: span },
          select: { propertyId: true, date: true, clicks: true },
        })
      : [],
    socialAccounts.length
      ? db.socialPost.findMany({
          where: {
            socialAccountId: { in: socialAccounts.map((s) => s.id) },
            publishedAt: { gte: prev.from, lt: addDays(week.to, 1) },
          },
          select: {
            socialAccountId: true,
            publishedAt: true,
            likes: true,
            comments: true,
            shares: true,
            saves: true,
          },
        })
      : [],
  ]);

  const inWeek = (d: Date) => d.getTime() >= week.from.getTime();
  const split = <T>(rows: T[], date: (r: T) => Date) => ({
    cur: rows.filter((r) => inWeek(date(r))),
    old: rows.filter((r) => !inWeek(date(r))),
  });

  const ad = split(adRows, (r) => r.date);
  const adCur = sumByOwner(
    ad.cur,
    (r) => accountOwner.get(r.adAccountId),
    (r) => r._sum.results ?? 0,
  );
  const adOld = sumByOwner(
    ad.old,
    (r) => accountOwner.get(r.adAccountId),
    (r) => r._sum.results ?? 0,
  );
  const seo = split(seoRows, (r) => r.date);
  const seoCur = sumByOwner(
    seo.cur,
    (r) => propOwner.get(r.propertyId),
    (r) => r.clicks,
  );
  const seoOld = sumByOwner(
    seo.old,
    (r) => propOwner.get(r.propertyId),
    (r) => r.clicks,
  );
  const engagements = (r: (typeof postRows)[number]) => r.likes + r.comments + r.shares + r.saves;
  const posts = split(postRows, (r) => r.publishedAt);
  const socCur = sumByOwner(posts.cur, (r) => socialOwner.get(r.socialAccountId), engagements);
  const socOld = sumByOwner(posts.old, (r) => socialOwner.get(r.socialAccountId), engagements);

  const auditBy = new Map(audits.map((a) => [a.clientId, a.score]));
  const inputs: AttentionInput[] = clients.map((c) => ({
    id: c.id,
    name: c.name,
    auditScore: auditBy.get(c.id) ?? null,
    criticalAlerts: alerts.get(c.id)?.critical ?? 0,
    kpis: [
      { metric: "results", current: adCur.get(c.id) ?? 0, previous: adOld.get(c.id) ?? 0 },
      { metric: "clicks", current: seoCur.get(c.id) ?? 0, previous: seoOld.get(c.id) ?? 0 },
      { metric: "engagements", current: socCur.get(c.id) ?? 0, previous: socOld.get(c.id) ?? 0 },
    ],
  }));
  const slugBy = new Map(clients.map((c) => [c.id, c.slug]));
  return rankAttention(inputs, limit).map((x) => ({ ...x, slug: slugBy.get(x.id) ?? "" }));
}
