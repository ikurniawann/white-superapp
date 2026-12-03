/**
 * Daily campaign audit (called from features/sync/daily.ts after anomaly
 * detection, and on demand from "Audit sekarang").
 *
 * Per platform present in the client's AdAccounts it loads the structure, the
 * leaf rows (ad level; campaign level for Shopee and TikTok GMV Max) of the
 * last 7 complete days and the latest demographic window,
 * runs the pure rules in `@/lib/metrics/ads-audit`, and stores one AdAudit with
 * its findings. Review state carries over from the previous audit by
 * platform + fingerprint (`mergeFindingReviews`). Notifies about CRITICAL
 * findings that are new or reopened. One SyncJob ADS_AUDIT per run.
 */
import "server-only";
import { db, type AdPlatform } from "@/lib/db";
import { addDays, latestCompleteDay, toISODate } from "@/lib/dates";
import { inDemoMode } from "@/lib/demo-mode";
import { clientAudience, notify } from "@/lib/notify";
import {
  AUDIT_THRESHOLDS,
  auditScore,
  mergeFindingReviews,
  runAudit,
  type AuditDemographic,
  type AuditFinding,
} from "@/lib/metrics/ads-audit";
import { NON_CONVERSION_RESULT_TYPES } from "@/features/overview/queries";
import { LEAF_INSIGHT_WHERE } from "@/features/ads/leaf";
import { aa, auditRuleLabel } from "./strings";

export type AuditTrigger = "DAILY" | "MANUAL";
export type AuditRunResult = {
  auditId: string | null;
  score: number | null;
  findings: number;
  newCritical: number;
  notified: number;
  platforms: AdPlatform[];
};

type Account = { id: string; platform: AdPlatform; currency: string; connectionId: string | null };
type PlatformWindow = { platform: AdPlatform; accounts: Account[]; from: Date; to: Date };

const EMPTY: AuditRunResult = {
  auditId: null,
  score: null,
  findings: 0,
  newCritical: 0,
  notified: 0,
  platforms: [],
};

/**
 * Audit window per platform: the last `windowDays` ending on the latest complete
 * day. Accounts without a live connection (demo seed, CSV import) end on their
 * latest data day instead, so stale data never reads as "no spend".
 */
export async function resolveAuditWindows(clientId: string, now: Date): Promise<PlatformWindow[]> {
  const accounts = await db.adAccount.findMany({
    where: { clientId },
    select: { id: true, platform: true, currency: true, connectionId: true },
  });
  const byPlatform = new Map<AdPlatform, Account[]>();
  for (const a of accounts) byPlatform.set(a.platform, [...(byPlatform.get(a.platform) ?? []), a]);
  const yesterday = latestCompleteDay(now);
  const out: PlatformWindow[] = [];
  for (const [platform, accs] of byPlatform) {
    const latest = await db.adDailyInsight.aggregate({
      where: { adAccountId: { in: accs.map((a) => a.id) }, AND: [LEAF_INSIGHT_WHERE] },
      _max: { date: true },
    });
    const maxDate = latest._max.date;
    if (!maxDate) continue;
    const live = !inDemoMode() && accs.some((a) => a.connectionId);
    const to = live || maxDate > yesterday ? yesterday : maxDate;
    out.push({ platform, accounts: accs, from: addDays(to, -(AUDIT_THRESHOLDS.windowDays - 1)), to });
  }
  return out.sort((a, b) => a.platform.localeCompare(b.platform));
}

/** Load one platform's data for the window and run the rules. */
async function auditPlatform(
  w: PlatformWindow,
  namingPattern: string | null,
  fallbackCurrency: string,
): Promise<AuditFinding[]> {
  const accountIds = w.accounts.map((a) => a.id);
  const [campaigns, adSets, ads, rows, demoRows] = await Promise.all([
    db.adCampaign.findMany({
      where: { adAccountId: { in: accountIds } },
      select: { id: true, name: true, objective: true, status: true, dailyBudget: true, startTime: true },
    }),
    db.adSet.findMany({
      where: { campaign: { adAccountId: { in: accountIds } } },
      select: { id: true, campaignId: true, name: true, status: true, dailyBudget: true },
    }),
    db.ad.findMany({
      where: { adSet: { campaign: { adAccountId: { in: accountIds } } } },
      select: { id: true, adSetId: true, name: true, status: true },
    }),
    db.adDailyInsight.findMany({
      where: { adAccountId: { in: accountIds }, AND: [LEAF_INSIGHT_WHERE], date: { gte: w.from, lte: w.to } },
      select: {
        date: true,
        campaignId: true,
        adSetId: true,
        adId: true,
        spend: true,
        impressions: true,
        reach: true,
        linkClicks: true,
        results: true,
        resultType: true,
        purchaseValue: true,
      },
    }),
    db.adDemographic.findMany({
      where: { adAccountId: { in: accountIds }, dateTo: { gte: w.from }, dateFrom: { lte: w.to } },
      orderBy: [{ dateTo: "desc" }, { dateFrom: "desc" }],
      select: {
        adAccountId: true,
        campaignId: true,
        dateFrom: true,
        dateTo: true,
        age: true,
        gender: true,
        spend: true,
        impressions: true,
        results: true,
      },
    }),
  ]);
  if (campaigns.length === 0 && rows.length === 0) return [];

  // latest demographic window per account + campaign
  const windowKey = new Map<string, string>();
  const demographics: AuditDemographic[] = [];
  for (const d of demoRows) {
    const scope = `${d.adAccountId}|${d.campaignId ?? ""}`;
    const win = `${d.dateFrom.getTime()}|${d.dateTo.getTime()}`;
    if (!windowKey.has(scope)) windowKey.set(scope, win);
    if (windowKey.get(scope) !== win) continue;
    demographics.push({
      campaignId: d.campaignId,
      age: d.age,
      gender: d.gender,
      spend: d.spend,
      impressions: d.impressions,
      results: d.results,
    });
  }

  return runAudit(
    {
      campaigns: campaigns.map((c) => ({ ...c, startTime: c.startTime ? toISODate(c.startTime) : null })),
      adSets,
      ads,
      rows: rows.map((r) => ({ ...r, date: toISODate(r.date) })),
      demographics,
      window: { from: toISODate(w.from), to: toISODate(w.to) },
    },
    {
      currency: w.accounts[0]?.currency ?? fallbackCurrency,
      namingPattern,
      nonConversionResultTypes: NON_CONVERSION_RESULT_TYPES,
    },
  );
}

export async function runAdAudit(
  client: { id: string },
  opts: { trigger: AuditTrigger; userId?: string | null; now?: Date },
): Promise<AuditRunResult> {
  const now = opts.now ?? new Date();
  const row = await db.client.findUnique({
    where: { id: client.id },
    select: { id: true, slug: true, currency: true, adNamingPattern: true },
  });
  if (!row) return EMPTY;
  const windows = await resolveAuditWindows(row.id, now);
  if (windows.length === 0) return EMPTY;

  const job = await db.syncJob.create({
    data: {
      clientId: row.id,
      kind: "ADS_AUDIT",
      status: "RUNNING",
      message: opts.trigger === "MANUAL" ? "manual" : null,
    },
  });
  try {
    const found: (AuditFinding & { platform: AdPlatform })[] = [];
    const platforms: AdPlatform[] = [];
    for (const w of windows) {
      const findings = await auditPlatform(w, row.adNamingPattern, row.currency);
      platforms.push(w.platform);
      found.push(...findings.map((f) => ({ ...f, platform: w.platform })));
    }

    const prevAudit = await db.adAudit.findFirst({
      where: { clientId: row.id },
      orderBy: { createdAt: "desc" },
      select: {
        findings: {
          select: {
            platform: true,
            fingerprint: true,
            status: true,
            assigneeId: true,
            note: true,
            reviewedById: true,
            reviewedAt: true,
          },
        },
      },
    });
    const merged = mergeFindingReviews(prevAudit?.findings ?? [], found);
    const score = auditScore(merged.filter((f) => f.status !== "DISMISSED"));

    const audit = await db.$transaction(async (tx) => {
      const a = await tx.adAudit.create({
        data: {
          clientId: row.id,
          platform: platforms.length === 1 ? platforms[0] : null,
          score,
          trigger: opts.trigger,
          createdById: opts.userId ?? null,
        },
      });
      if (merged.length > 0)
        await tx.adAuditFinding.createMany({
          data: merged.map((f) => ({
            auditId: a.id,
            clientId: row.id,
            platform: f.platform,
            rule: f.rule,
            category: f.category,
            severity: f.severity,
            fingerprint: f.fingerprint,
            entityType: f.entityType,
            entityId: f.entityId,
            entityName: f.entityName.slice(0, 300),
            metric: f.metric,
            current: f.current,
            expected: f.expected,
            estSaving: Math.round(f.estSaving * 100) / 100,
            message: f.message,
            recommendation: f.recommendation,
            status: f.status,
            assigneeId: f.assigneeId,
            note: f.note,
            reviewedById: f.reviewedById,
            reviewedAt: f.reviewedAt,
          })),
        });
      return a;
    });

    // Notify about CRITICAL findings that are new or came back after "selesai".
    const fresh = merged.filter(
      (f) => f.severity === "CRITICAL" && (f.isNew || f.reopened) && f.status !== "DISMISSED",
    );
    let notified = 0;
    if (fresh.length > 0) {
      const sample = fresh
        .slice(0, 2)
        .map((f) => `${auditRuleLabel(f.rule)}: ${f.entityName}`)
        .join(", ");
      notified = await notify(await clientAudience(row.id, opts.userId ?? undefined), {
        type: "ADS_AUDIT",
        title: aa.notif.auditTitle(fresh.length),
        body: aa.notif.auditBody(sample, fresh.length - 2),
        href: `/clients/${row.slug}/ads/audit`,
        clientId: row.id,
      });
    }

    const critical = merged.filter((f) => f.severity === "CRITICAL").length;
    await db.syncJob.update({
      where: { id: job.id },
      data: {
        status: "SUCCESS",
        finishedAt: new Date(),
        message: `skor ${score} · ${merged.length} temuan, ${critical} kritis`,
      },
    });
    return {
      auditId: audit.id,
      score,
      findings: merged.length,
      newCritical: fresh.length,
      notified,
      platforms,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db.syncJob.update({
      where: { id: job.id },
      data: { status: "FAILED", finishedAt: new Date(), error: message.slice(0, 900) },
    });
    throw e;
  }
}

/** Recompute stored scores after a review changed which findings are dismissed. */
export async function refreshAuditScores(auditIds: string[]): Promise<void> {
  for (const id of new Set(auditIds)) {
    const findings = await db.adAuditFinding.findMany({
      where: { auditId: id, status: { not: "DISMISSED" } },
      select: { severity: true },
    });
    await db.adAudit.update({ where: { id }, data: { score: auditScore(findings) } });
  }
}
