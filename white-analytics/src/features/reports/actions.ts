"use server";

import { withClientMode } from "@/lib/client-mode";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { fail, isProviderError, ok, type ActionResult } from "@/lib/action-result";
import { parseISODate } from "@/lib/dates";
import { getSessionUser, requireClientAccess } from "@/lib/rbac";
import type { InsightLanguage } from "@/lib/providers/openrouter";
import { createReportCore, generateInsightCore } from "@/features/reports/create-core";
import type { InsightModule } from "@/features/reports/queries";
import { buildReportSnapshot } from "@/features/reports/pdf/build-data";
import {
  cleanNotes,
  MAX_NOTE,
  readSections,
  REPORT_MODULES,
  sameAsAi,
  summaryBlockSchema,
  type ReportSectionsEdit,
} from "@/features/reports/sections-edit";
import { t } from "@/i18n/id";
import { rs } from "@/features/reports/strings";

const MODULES = ["OVERVIEW", "SOCIAL", "SEO", "ADS"] as const;

function parseRange(rangeFrom: string, rangeTo: string) {
  const from = parseISODate(rangeFrom);
  const to = parseISODate(rangeTo);
  if (!from || !to || from > to) return null;
  return { from, to };
}

/**
 * Generate (or regenerate) the strategic insight for a module + range and cache it
 * in AiInsight. Accepts the client slug so RBAC runs through requireClientAccess.
 */
async function generateInsightInner(
  slug: string,
  module: InsightModule,
  rangeFrom: string,
  rangeTo: string,
  language: InsightLanguage = "id",
): Promise<ActionResult<{ content: string }>> {
  const { client } = await requireClientAccess(slug);
  if (!MODULES.includes(module)) return fail(t.errors.VALIDATION, "VALIDATION");
  const range = parseRange(rangeFrom, rangeTo);
  if (!range) return fail(rs.builder.invalidRange, "VALIDATION");
  const lang: InsightLanguage = language === "en" ? "en" : "id";

  try {
    const { content } = await generateInsightCore({ clientId: client.id, clientName: client.name, module, range, language: lang });
    revalidatePath(`/clients/${slug}`);
    revalidatePath(`/clients/${slug}/reports`);
    return ok({ content });
  } catch (e) {
    if (isProviderError(e)) return fail(t.errors[e.code] ?? t.errors.UNKNOWN, e.code);
    console.error("generateInsight failed", e);
    return fail(t.errors.UNKNOWN);
  }
}

const createReportSchema = z.object({
  title: z.string().trim().min(1, rs.builder.titleRequired).max(160),
  modules: z.array(z.enum(["SOCIAL", "SEO", "ADS"])).min(1, rs.builder.noModules),
  compare: z.boolean(),
  includeAi: z.boolean(),
  language: z.enum(["id", "en"]),
  from: z.string(),
  to: z.string(),
  insightId: z.string().max(64).optional(),
});

export type CreateReportState = ActionResult<{ id: string }> | null;

/** Create a DRAFT report from the builder form; on success opens it for review. */
async function createReportInner(slug: string, _prev: CreateReportState, formData: FormData): Promise<CreateReportState> {
  const { client } = await requireClientAccess(slug);

  const parsed = createReportSchema.safeParse({
    title: formData.get("title"),
    modules: formData.getAll("modules").map(String),
    compare: formData.get("compare") === "on" || formData.get("compare") === "true",
    includeAi: formData.get("includeAi") === "on" || formData.get("includeAi") === "true",
    language: formData.get("language") ?? "id",
    from: formData.get("from") ?? "",
    to: formData.get("to") ?? "",
    insightId: formData.get("insightId") || undefined,
  });
  if (!parsed.success) {
    const flat = z.flattenError(parsed.error);
    const firstError = Object.values(flat.fieldErrors).flat()[0] ?? t.errors.VALIDATION;
    return fail(firstError, "VALIDATION", flat.fieldErrors as Record<string, string[]>);
  }
  const input = parsed.data;
  const range = parseRange(input.from, input.to);
  if (!range) return fail(rs.builder.invalidRange, "VALIDATION");

  let reportId: string;
  try {
    const session = await getSessionUser();
    const report = await createReportCore({
      clientId: client.id,
      clientName: client.name,
      currency: client.currency,
      title: input.title,
      range,
      modules: input.modules,
      compare: input.compare,
      includeAi: input.includeAi,
      language: input.language,
      createdById: session?.id ?? null,
      insightId: input.insightId ?? null,
    });
    reportId = report.id;
  } catch (e) {
    if (isProviderError(e)) return fail(t.errors[e.code] ?? t.errors.UNKNOWN, e.code);
    console.error("createReport failed", e);
    return fail(t.errors.UNKNOWN);
  }

  revalidatePath(`/clients/${slug}/reports`);
  redirect(`/clients/${slug}/reports/${reportId}?created=1`);
}

/** Delete a report (MANAGER/ADMIN only). */
export async function deleteReport(slug: string, reportId: string): Promise<ActionResult<{ id: string }>> {
  const { client, canManage } = await requireClientAccess(slug);
  if (!canManage) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const report = await db.report.findUnique({ where: { id: reportId }, select: { id: true, clientId: true } });
  if (!report || report.clientId !== client.id) return fail(t.errors.NOT_FOUND);
  await db.report.delete({ where: { id: reportId } });
  revalidatePath(`/clients/${slug}/reports`);
  return ok({ id: reportId });
}

// ── Review of a DRAFT report (text and notes only; numbers come from the snapshot) ──

/** The report of this client, for a manager, still in DRAFT. Same access rule as deleteReport. */
async function loadDraftReport(slug: string, reportId: string) {
  const { client, canManage } = await requireClientAccess(slug);
  if (!canManage) return fail<never>(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const report = await db.report.findUnique({ where: { id: reportId } });
  if (!report || report.clientId !== client.id) return fail<never>(t.errors.NOT_FOUND);
  if (report.status === "FINAL") return fail<never>(rs.review.alreadyFinal, "VALIDATION");
  return ok({ client, report });
}

function revalidateReport(slug: string, reportId: string) {
  revalidatePath(`/clients/${slug}/reports`);
  revalidatePath(`/clients/${slug}/reports/${reportId}`);
}

const updateSectionsSchema = z.object({
  title: z.string().trim().min(1, rs.builder.titleRequired).max(160),
  blocks: z.array(summaryBlockSchema).max(30),
  notes: z.partialRecord(z.enum(REPORT_MODULES), z.string().max(MAX_NOTE, rs.review.noteTooLong)),
  hiddenModules: z.array(z.enum(REPORT_MODULES)),
});
export type UpdateReportSectionsInput = z.input<typeof updateSectionsSchema>;

/** Save corrected text: title, AI blocks, notes per module, hidden module pages. */
async function updateReportSectionsInner(slug: string, reportId: string, input: UpdateReportSectionsInput): Promise<ActionResult<{ id: string }>> {
  const loaded = await loadDraftReport(slug, reportId);
  if (!loaded.ok) return loaded;
  const { report } = loaded.data;
  const parsed = updateSectionsSchema.safeParse(input);
  if (!parsed.success) {
    const flat = z.flattenError(parsed.error);
    return fail(Object.values(flat.fieldErrors).flat()[0] ?? t.errors.VALIDATION, "VALIDATION");
  }
  const { title, blocks, notes, hiddenModules } = parsed.data;
  const sections: ReportSectionsEdit = {
    version: 1,
    // Untouched AI text is not stored, so "edited" stays meaningful.
    blocks: sameAsAi(report.aiSummary, blocks) ? null : blocks,
    notes: cleanNotes(notes),
    hiddenModules: REPORT_MODULES.filter((m) => hiddenModules.includes(m)),
  };
  const session = await getSessionUser();
  await db.report.update({
    where: { id: report.id },
    data: { title, sections: sections as unknown as Prisma.InputJsonValue, editedById: session?.id ?? null, editedAt: new Date() },
  });
  revalidateReport(slug, report.id);
  return ok({ id: report.id });
}

/** "Muat ulang angka": freeze the latest synced numbers; text and notes stay. */
async function refreshReportSnapshotInner(slug: string, reportId: string): Promise<ActionResult<{ id: string }>> {
  const loaded = await loadDraftReport(slug, reportId);
  if (!loaded.ok) return loaded;
  const { client, report } = loaded.data;
  try {
    const snapshot = await buildReportSnapshot(report, client);
    await db.report.update({ where: { id: report.id }, data: { snapshot: snapshot as unknown as Prisma.InputJsonValue } });
  } catch (e) {
    if (isProviderError(e)) return fail(t.errors[e.code] ?? t.errors.UNKNOWN, e.code);
    console.error("refreshReportSnapshot failed", e);
    return fail(t.errors.UNKNOWN);
  }
  revalidateReport(slug, report.id);
  return ok({ id: report.id });
}

/** "Buat ulang analisa AI": new OVERVIEW insight; corrected AI text is dropped, notes stay. */
async function regenerateReportInsightInner(slug: string, reportId: string): Promise<ActionResult<{ id: string }>> {
  const loaded = await loadDraftReport(slug, reportId);
  if (!loaded.ok) return loaded;
  const { client, report } = loaded.data;
  const language: InsightLanguage = report.language === "en" ? "en" : "id";
  try {
    const res = await generateInsightCore({
      clientId: client.id,
      clientName: client.name,
      module: "OVERVIEW",
      range: { from: report.dateFrom, to: report.dateTo },
      language,
      modules: report.modules,
    });
    const sections = readSections(report.sections);
    await db.report.update({
      where: { id: report.id },
      data: {
        aiSummary: res.content,
        insightId: res.id,
        sections: { ...sections, blocks: null } as unknown as Prisma.InputJsonValue,
      },
    });
  } catch (e) {
    if (isProviderError(e)) return fail(t.errors[e.code] ?? t.errors.UNKNOWN, e.code);
    console.error("regenerateReportInsight failed", e);
    return fail(t.errors.UNKNOWN);
  }
  revalidateReport(slug, report.id);
  revalidatePath(`/clients/${slug}`);
  return ok({ id: report.id });
}

/** "Finalkan": the PDF prints clean and the report is locked. */
async function finalizeReportInner(slug: string, reportId: string): Promise<ActionResult<{ id: string }>> {
  const loaded = await loadDraftReport(slug, reportId);
  if (!loaded.ok) return loaded;
  const { client, report } = loaded.data;
  const session = await getSessionUser();
  // Old reports without a snapshot get one now, so a FINAL report never moves again.
  const snapshot = report.snapshot ?? ((await buildReportSnapshot(report, client)) as unknown as Prisma.InputJsonValue);
  const done = await db.report.updateMany({
    where: { id: report.id, status: "DRAFT" },
    data: { status: "FINAL", finalizedById: session?.id ?? null, finalizedAt: new Date(), snapshot },
  });
  if (done.count === 0) return fail(rs.review.alreadyFinal, "VALIDATION");
  revalidateReport(slug, report.id);
  return ok({ id: report.id });
}

// ── Mode demo per klien: klien isDemo selalu memakai adapter mock ──

export async function generateInsight(...args: Parameters<typeof generateInsightInner>): ReturnType<typeof generateInsightInner> {
  return withClientMode({ slug: args[0] }, () => generateInsightInner(...args));
}

export async function createReport(...args: Parameters<typeof createReportInner>): ReturnType<typeof createReportInner> {
  return withClientMode({ slug: args[0] }, () => createReportInner(...args));
}

export async function updateReportSections(...args: Parameters<typeof updateReportSectionsInner>): ReturnType<typeof updateReportSectionsInner> {
  return withClientMode({ slug: args[0] }, () => updateReportSectionsInner(...args));
}

export async function refreshReportSnapshot(...args: Parameters<typeof refreshReportSnapshotInner>): ReturnType<typeof refreshReportSnapshotInner> {
  return withClientMode({ slug: args[0] }, () => refreshReportSnapshotInner(...args));
}

export async function regenerateReportInsight(...args: Parameters<typeof regenerateReportInsightInner>): ReturnType<typeof regenerateReportInsightInner> {
  return withClientMode({ slug: args[0] }, () => regenerateReportInsightInner(...args));
}

export async function finalizeReport(...args: Parameters<typeof finalizeReportInner>): ReturnType<typeof finalizeReportInner> {
  return withClientMode({ slug: args[0] }, () => finalizeReportInner(...args));
}
