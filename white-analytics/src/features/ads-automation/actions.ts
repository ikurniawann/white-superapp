"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { withClientMode } from "@/lib/client-mode";
import { fail, isProviderError, ok, type ActionResult } from "@/lib/action-result";
import { getSessionUser, requireClientAccess } from "@/lib/rbac";
import { t } from "@/i18n/id";
import { toISODate } from "@/lib/dates";
import { generateAuditReview } from "@/lib/providers/openrouter";
import { DEFAULT_NAMING_PATTERN } from "@/lib/metrics/ads-audit";
import { refreshAuditScores, resolveAuditWindows, runAdAudit } from "./audit";
import { BACKFILL_DAYS, detectAdAnomalies } from "./detect";
import { listPics } from "./queries";
import { computeNextRun } from "./lib";
import { runScheduleNow } from "./schedules";
import { aa } from "./strings";

/** Managers/admins only. Returns the client or null. */
async function manageable(slug: string) {
  const { client, canManage } = await requireClientAccess(slug);
  return canManage ? client : null;
}

function revalidateAll(slug: string) {
  revalidatePath(`/clients/${slug}/ads`);
  revalidatePath(`/clients/${slug}/reports`);
}

// ── Alerts ────────────────────────────────────────────────────

/** "Periksa sekarang": run detection over the last 7 days on demand. */
async function checkAdAnomaliesInner(slug: string): Promise<ActionResult<{ created: number; found: number }>> {
  const client = await manageable(slug);
  if (!client) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  try {
    const r = await detectAdAnomalies({ clientId: client.id, lookbackDays: BACKFILL_DAYS });
    revalidateAll(slug);
    return ok({ created: r.created, found: r.found });
  } catch (e) {
    console.error("checkAdAnomalies failed", e);
    return fail(t.errors.UNKNOWN);
  }
}

// ── Review (alerts + audit findings) ──────────────────────────

const NOTE_MAX = 1000;

/** Undefined keeps the stored value; "" clears it. */
const noteField = z.string().max(NOTE_MAX).optional();
const assigneeField = z.string().min(1).nullable().optional();

async function validPic(clientId: string, assigneeId: string | null | undefined): Promise<boolean> {
  if (assigneeId == null) return true;
  const pics = await listPics(clientId);
  return pics.some((p) => p.id === assigneeId);
}

const alertReviewSchema = z.object({
  alertId: z.string().min(1),
  status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "DISMISSED"]),
  note: noteField,
  assigneeId: assigneeField,
});
export type AlertReviewInput = z.input<typeof alertReviewSchema>;

/**
 * Review an alert group (all OPEN/IN_PROGRESS rows with the same rule + campaign).
 * RESOLVED/DISMISSED stamp resolvedAt + resolvedById; OPEN/IN_PROGRESS clear them.
 * Dismissing needs a reason in `note`.
 */
async function reviewAdAlertInner(slug: string, input: AlertReviewInput): Promise<ActionResult<{ count: number }>> {
  const client = await manageable(slug);
  if (!client) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const parsed = alertReviewSchema.safeParse(input);
  if (!parsed.success) return fail(t.errors.VALIDATION, "VALIDATION");
  const { alertId, status, note, assigneeId } = parsed.data;
  if (status === "DISMISSED" && !note?.trim()) return fail(aa.review.reasonRequired, "VALIDATION");
  if (!(await validPic(client.id, assigneeId))) return fail(aa.review.invalidPic, "VALIDATION");
  const alert = await db.adAlert.findUnique({ where: { id: alertId }, select: { clientId: true, rule: true, campaignId: true } });
  if (!alert || alert.clientId !== client.id) return fail(t.errors.NOT_FOUND);
  const user = await getSessionUser();
  const closing = status === "RESOLVED" || status === "DISMISSED";
  const res = await db.adAlert.updateMany({
    where: { clientId: client.id, rule: alert.rule, campaignId: alert.campaignId, status: { in: ["OPEN", "IN_PROGRESS"] } },
    data: {
      status,
      resolvedAt: closing ? new Date() : null,
      resolvedById: closing ? (user?.id ?? null) : null,
      ...(note !== undefined ? { note: note.trim() || null } : {}),
      ...(assigneeId !== undefined ? { assigneeId } : {}),
    },
  });
  revalidatePath(`/clients/${slug}/ads`);
  return ok({ count: res.count });
}

const findingReviewSchema = z.object({
  findingId: z.string().min(1),
  status: z.enum(["OPEN", "ACCEPTED", "DISMISSED", "DONE"]),
  note: noteField,
  assigneeId: assigneeField,
});
export type FindingReviewInput = z.input<typeof findingReviewSchema>;

/**
 * Review an audit finding. Also applies to the same finding (platform +
 * fingerprint) in any newer audit, so a review made while an audit ran is kept.
 * Stored scores are refreshed because dismissed findings do not count.
 */
async function reviewAuditFindingInner(slug: string, input: FindingReviewInput): Promise<ActionResult<{ count: number }>> {
  const client = await manageable(slug);
  if (!client) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const parsed = findingReviewSchema.safeParse(input);
  if (!parsed.success) return fail(t.errors.VALIDATION, "VALIDATION");
  const { findingId, status, note, assigneeId } = parsed.data;
  if (status === "DISMISSED" && !note?.trim()) return fail(aa.review.reasonRequired, "VALIDATION");
  if (!(await validPic(client.id, assigneeId))) return fail(aa.review.invalidPic, "VALIDATION");
  const finding = await db.adAuditFinding.findUnique({
    where: { id: findingId },
    select: { clientId: true, platform: true, fingerprint: true, audit: { select: { createdAt: true } } },
  });
  if (!finding || finding.clientId !== client.id) return fail(t.errors.NOT_FOUND);
  const user = await getSessionUser();
  const targets = await db.adAuditFinding.findMany({
    where: {
      clientId: client.id,
      platform: finding.platform,
      fingerprint: finding.fingerprint,
      audit: { createdAt: { gte: finding.audit.createdAt } },
    },
    select: { id: true, auditId: true },
  });
  const reviewed = status !== "OPEN";
  await db.adAuditFinding.updateMany({
    where: { id: { in: targets.map((x) => x.id) } },
    data: {
      status,
      reviewedById: reviewed ? (user?.id ?? null) : null,
      reviewedAt: reviewed ? new Date() : null,
      ...(note !== undefined ? { note: note.trim() || null } : {}),
      ...(assigneeId !== undefined ? { assigneeId } : {}),
    },
  });
  await refreshAuditScores(targets.map((x) => x.auditId));
  revalidateAudit(slug);
  return ok({ count: targets.length });
}

// ── Audit ─────────────────────────────────────────────────────

function revalidateAudit(slug: string) {
  revalidatePath(`/clients/${slug}/ads/audit`);
  revalidatePath(`/clients/${slug}/ads`);
}

/** "Audit sekarang". */
async function runAdAuditNowInner(slug: string): Promise<ActionResult<{ score: number | null; findings: number }>> {
  const client = await manageable(slug);
  if (!client) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  try {
    const user = await getSessionUser();
    const r = await runAdAudit(client, { trigger: "MANUAL", userId: user?.id ?? null });
    if (!r.auditId) return fail(aa.audit.noData, "NOT_FOUND");
    revalidateAudit(slug);
    return ok({ score: r.score, findings: r.findings });
  } catch (e) {
    console.error("runAdAuditNow failed", e);
    return fail(t.errors.UNKNOWN);
  }
}

/** "Review dengan AI": summary + 5 priority actions from open/accepted findings. */
async function reviewAuditWithAiInner(slug: string, auditId: string): Promise<ActionResult<{ model: string }>> {
  const client = await manageable(slug);
  if (!client) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const audit = await db.adAudit.findUnique({
    where: { id: auditId },
    select: {
      id: true,
      clientId: true,
      score: true,
      createdAt: true,
      findings: { where: { status: { in: ["OPEN", "ACCEPTED"] } } },
    },
  });
  if (!audit || audit.clientId !== client.id) return fail(t.errors.NOT_FOUND);
  try {
    const windows = await resolveAuditWindows(client.id, audit.createdAt);
    const from = windows.length ? toISODate(new Date(Math.min(...windows.map((w) => w.from.getTime())))) : toISODate(audit.createdAt);
    const to = windows.length ? toISODate(new Date(Math.max(...windows.map((w) => w.to.getTime())))) : toISODate(audit.createdAt);
    const account = await db.adAccount.findFirst({ where: { clientId: client.id }, select: { currency: true } });
    const { content, model } = await generateAuditReview({
      clientName: client.name,
      currency: account?.currency ?? client.currency,
      score: audit.score,
      window: { from, to },
      findings: audit.findings.map((f) => ({
        platform: f.platform,
        category: f.category,
        severity: f.severity,
        rule: f.rule,
        entity: f.entityName,
        message: f.message,
        recommendation: f.recommendation,
        estSaving: f.estSaving,
        status: f.status,
      })),
    });
    await db.adAudit.update({ where: { id: audit.id }, data: { summary: content, model } });
    revalidateAudit(slug);
    return ok({ model });
  } catch (e) {
    if (isProviderError(e)) return fail(t.errors[e.code] ?? t.errors.UNKNOWN, e.code);
    console.error("reviewAuditWithAi failed", e);
    return fail(t.errors.UNKNOWN);
  }
}

/** Client naming convention for the NAMING rule ("" = default pattern). */
async function updateAdNamingPatternInner(slug: string, pattern: string): Promise<ActionResult<{ pattern: string | null }>> {
  const client = await manageable(slug);
  if (!client) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const value = typeof pattern === "string" ? pattern.trim() : "";
  if (value.length > 120) return fail(aa.naming.tooLong, "VALIDATION");
  const stored = value === "" || value === DEFAULT_NAMING_PATTERN ? null : value;
  await db.client.update({ where: { id: client.id }, data: { adNamingPattern: stored } });
  revalidatePath(`/clients/${slug}/settings`);
  revalidateAudit(slug);
  return ok({ pattern: stored });
}

// ── Report schedules ──────────────────────────────────────────

const scheduleSchema = z.object({
  name: z.string().trim().min(1, aa.schedules.nameRequired).max(120),
  cadence: z.enum(["WEEKLY", "MONTHLY"]),
  modules: z.array(z.enum(["SOCIAL", "SEO", "ADS"])).min(1, aa.schedules.noModules),
  withInsight: z.boolean(),
});
export type ScheduleInput = z.input<typeof scheduleSchema>;

type Parsed = { valid: true; data: z.output<typeof scheduleSchema> } | { valid: false; error: ActionResult<never> };

function parseSchedule(input: unknown): Parsed {
  const parsed = scheduleSchema.safeParse(input);
  if (parsed.success) return { valid: true, data: parsed.data };
  const flat = z.flattenError(parsed.error);
  const first = Object.values(flat.fieldErrors).flat()[0] ?? t.errors.VALIDATION;
  return { valid: false, error: fail<never>(first, "VALIDATION", flat.fieldErrors as Record<string, string[]>) };
}

async function createReportScheduleInner(slug: string, input: ScheduleInput): Promise<ActionResult<{ id: string }>> {
  const client = await manageable(slug);
  if (!client) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const p = parseSchedule(input);
  if (!p.valid) return p.error;
  const session = await getSessionUser();
  const row = await db.reportSchedule.create({
    data: { clientId: client.id, ...p.data, nextRunAt: computeNextRun(p.data.cadence, new Date()), createdById: session?.id ?? null },
  });
  revalidatePath(`/clients/${slug}/reports`);
  return ok({ id: row.id });
}

async function updateReportScheduleInner(slug: string, id: string, input: ScheduleInput): Promise<ActionResult<{ id: string }>> {
  const client = await manageable(slug);
  if (!client) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const p = parseSchedule(input);
  if (!p.valid) return p.error;
  const existing = await db.reportSchedule.findUnique({ where: { id }, select: { clientId: true, cadence: true } });
  if (!existing || existing.clientId !== client.id) return fail(t.errors.NOT_FOUND);
  await db.reportSchedule.update({
    where: { id },
    data: { ...p.data, ...(existing.cadence !== p.data.cadence ? { nextRunAt: computeNextRun(p.data.cadence, new Date()) } : {}) },
  });
  revalidatePath(`/clients/${slug}/reports`);
  return ok({ id });
}

async function toggleReportScheduleInner(slug: string, id: string, enabled: boolean): Promise<ActionResult<{ enabled: boolean }>> {
  const client = await manageable(slug);
  if (!client) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const existing = await db.reportSchedule.findUnique({ where: { id }, select: { clientId: true, cadence: true, nextRunAt: true } });
  if (!existing || existing.clientId !== client.id) return fail(t.errors.NOT_FOUND);
  const now = new Date();
  // Re-enabling after a long pause continues from the next period, not a stale one.
  const nextRunAt = enabled && existing.nextRunAt < now ? computeNextRun(existing.cadence, now) : existing.nextRunAt;
  await db.reportSchedule.update({ where: { id }, data: { enabled: Boolean(enabled), nextRunAt } });
  revalidatePath(`/clients/${slug}/reports`);
  return ok({ enabled: Boolean(enabled) });
}

async function deleteReportScheduleInner(slug: string, id: string): Promise<ActionResult<{ id: string }>> {
  const client = await manageable(slug);
  if (!client) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const existing = await db.reportSchedule.findUnique({ where: { id }, select: { clientId: true } });
  if (!existing || existing.clientId !== client.id) return fail(t.errors.NOT_FOUND);
  await db.reportSchedule.delete({ where: { id } });
  revalidatePath(`/clients/${slug}/reports`);
  return ok({ id });
}

/** "Jalankan sekarang": generate this schedule's report immediately (demo affordance). */
async function runReportScheduleNowInner(slug: string, id: string): Promise<ActionResult<{ reportId: string; withAi: boolean }>> {
  const client = await manageable(slug);
  if (!client) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const existing = await db.reportSchedule.findUnique({ where: { id }, select: { clientId: true } });
  if (!existing || existing.clientId !== client.id) return fail(t.errors.NOT_FOUND);
  try {
    const run = await runScheduleNow(id);
    if (!run) return fail(t.errors.NOT_FOUND);
    revalidatePath(`/clients/${slug}/reports`);
    return ok({ reportId: run.reportId, withAi: run.withAi });
  } catch (e) {
    if (isProviderError(e)) return fail(t.errors[e.code] ?? t.errors.UNKNOWN, e.code);
    console.error("runReportScheduleNow failed", e);
    return fail(t.errors.UNKNOWN);
  }
}

// ── Mode demo per klien: klien isDemo selalu memakai adapter mock ──

export async function checkAdAnomalies(...args: Parameters<typeof checkAdAnomaliesInner>): ReturnType<typeof checkAdAnomaliesInner> {
  return withClientMode({ slug: args[0] }, () => checkAdAnomaliesInner(...args));
}
export async function reviewAdAlert(...args: Parameters<typeof reviewAdAlertInner>): ReturnType<typeof reviewAdAlertInner> {
  return withClientMode({ slug: args[0] }, () => reviewAdAlertInner(...args));
}
export async function reviewAuditFinding(...args: Parameters<typeof reviewAuditFindingInner>): ReturnType<typeof reviewAuditFindingInner> {
  return withClientMode({ slug: args[0] }, () => reviewAuditFindingInner(...args));
}
export async function runAdAuditNow(...args: Parameters<typeof runAdAuditNowInner>): ReturnType<typeof runAdAuditNowInner> {
  return withClientMode({ slug: args[0] }, () => runAdAuditNowInner(...args));
}
export async function reviewAuditWithAi(...args: Parameters<typeof reviewAuditWithAiInner>): ReturnType<typeof reviewAuditWithAiInner> {
  return withClientMode({ slug: args[0] }, () => reviewAuditWithAiInner(...args));
}
export async function updateAdNamingPattern(...args: Parameters<typeof updateAdNamingPatternInner>): ReturnType<typeof updateAdNamingPatternInner> {
  return withClientMode({ slug: args[0] }, () => updateAdNamingPatternInner(...args));
}
export async function createReportSchedule(...args: Parameters<typeof createReportScheduleInner>): ReturnType<typeof createReportScheduleInner> {
  return withClientMode({ slug: args[0] }, () => createReportScheduleInner(...args));
}
export async function updateReportSchedule(...args: Parameters<typeof updateReportScheduleInner>): ReturnType<typeof updateReportScheduleInner> {
  return withClientMode({ slug: args[0] }, () => updateReportScheduleInner(...args));
}
export async function toggleReportSchedule(...args: Parameters<typeof toggleReportScheduleInner>): ReturnType<typeof toggleReportScheduleInner> {
  return withClientMode({ slug: args[0] }, () => toggleReportScheduleInner(...args));
}
export async function deleteReportSchedule(...args: Parameters<typeof deleteReportScheduleInner>): ReturnType<typeof deleteReportScheduleInner> {
  return withClientMode({ slug: args[0] }, () => deleteReportScheduleInner(...args));
}
export async function runReportScheduleNow(...args: Parameters<typeof runReportScheduleNowInner>): ReturnType<typeof runReportScheduleNowInner> {
  return withClientMode({ slug: args[0] }, () => runReportScheduleNowInner(...args));
}
