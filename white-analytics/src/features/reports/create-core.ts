/**
 * Auth-free cores of report creation and insight generation. The server actions
 * in ./actions.ts run RBAC and form parsing, then call these; the report
 * scheduler and the weekly auto insight (features/ads-automation) call them
 * directly from the cron. Provider errors are thrown (ProviderError) so each
 * caller decides how to surface them.
 */
import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { previousRange, type DateRange } from "@/lib/dates";
import { generateInsight as providerGenerate, type InsightLanguage } from "@/lib/providers/openrouter";
import { buildInsightPayload, toRangeInfo } from "@/features/reports/insights";
import type { InsightModule } from "@/features/reports/queries";
import { buildReportSnapshot } from "@/features/reports/pdf/build-data";

type ReportModule = "SOCIAL" | "SEO" | "ADS";

/** Generate an insight for a module + range and cache it in AiInsight. */
export async function generateInsightCore(input: {
  clientId: string;
  clientName: string;
  module: InsightModule;
  range: DateRange;
  language: InsightLanguage;
  modules?: ReportModule[];
}): Promise<{ id: string; content: string; model: string }> {
  const previous = previousRange(input.range);
  const data = await buildInsightPayload(input.clientId, input.module, input.range, previous, input.modules);
  const { content, model } = await providerGenerate({
    module: input.module,
    language: input.language,
    clientName: input.clientName,
    range: toRangeInfo(input.range, previous),
    data,
  });
  const row = await db.aiInsight.create({
    data: {
      clientId: input.clientId,
      module: input.module,
      dateFrom: input.range.from,
      dateTo: input.range.to,
      language: input.language,
      model,
      content,
    },
  });
  return { id: row.id, content, model };
}

/**
 * The OVERVIEW insight a new report reuses: the one shown in the builder preview
 * (`insightId`) when it matches client, range and language, else the latest
 * matching one. Null means a new insight has to be generated.
 */
async function findReusableInsight(input: {
  clientId: string;
  range: DateRange;
  language: InsightLanguage;
  insightId?: string | null;
}): Promise<{ id: string; content: string } | null> {
  const where = { clientId: input.clientId, module: "OVERVIEW", dateFrom: input.range.from, dateTo: input.range.to, language: input.language };
  if (input.insightId) {
    const picked = await db.aiInsight.findFirst({ where: { ...where, id: input.insightId }, select: { id: true, content: true } });
    if (picked) return picked;
  }
  return db.aiInsight.findFirst({ where, orderBy: { createdAt: "desc" }, select: { id: true, content: true } });
}

/**
 * Create a DRAFT Report: the numbers are frozen in `snapshot` (so a later sync
 * does not change a report under review), and the OVERVIEW AI summary reuses
 * the insight already generated for this range. The AI is only called when no
 * insight exists yet. `createdById` is verified to exist (sessions can outlive
 * a re-seeded DB).
 */
export async function createReportCore(input: {
  clientId: string;
  clientName: string;
  currency: string;
  title: string;
  range: DateRange;
  modules: ReportModule[];
  compare: boolean;
  includeAi: boolean;
  language: InsightLanguage;
  createdById?: string | null;
  /** The insight shown in the builder preview. */
  insightId?: string | null;
}): Promise<{ id: string; aiSummary: string | null; reusedInsight: boolean }> {
  let aiSummary: string | null = null;
  let insightId: string | null = null;
  let reusedInsight = false;
  if (input.includeAi) {
    const existing = await findReusableInsight(input);
    const res =
      existing ??
      (await generateInsightCore({
        clientId: input.clientId,
        clientName: input.clientName,
        module: "OVERVIEW",
        range: input.range,
        language: input.language,
        modules: input.modules,
      }));
    reusedInsight = existing != null;
    aiSummary = res.content;
    insightId = res.id;
  }
  const snapshot = await buildReportSnapshot(
    { title: input.title, dateFrom: input.range.from, dateTo: input.range.to, compare: input.compare, modules: input.modules, language: input.language },
    { id: input.clientId, name: input.clientName, currency: input.currency },
  );
  const creator = input.createdById
    ? await db.user.findUnique({ where: { id: input.createdById }, select: { id: true } })
    : null;
  const report = await db.report.create({
    data: {
      clientId: input.clientId,
      title: input.title,
      dateFrom: input.range.from,
      dateTo: input.range.to,
      compare: input.compare,
      modules: input.modules,
      language: input.language,
      aiSummary,
      insightId,
      status: "DRAFT",
      snapshot: snapshot as unknown as Prisma.InputJsonValue,
      createdById: creator?.id ?? null,
    },
  });
  return { id: report.id, aiSummary, reusedInsight };
}
