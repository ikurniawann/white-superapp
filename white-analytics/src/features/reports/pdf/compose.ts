/**
 * Turns a frozen snapshot plus the staff corrections into the exact data the
 * PDF and the web preview render (pure, tested in tests/report-sections.test.ts).
 * Numbers always come from the snapshot; only text and notes come from edits.
 */
import { z } from "zod";
import { effectiveSummary, type ReportSectionsEdit } from "@/features/reports/sections-edit";
import type { ReportPdfData } from "./types";

const kpiSchema = z.object({
  label: z.string(),
  value: z.string(),
  delta: z.string().nullish(),
  deltaGood: z.boolean().nullish(),
});
const tableSchema = z.object({
  title: z.string(),
  columns: z.array(z.object({ label: z.string(), width: z.number(), align: z.enum(["left", "right"]).optional() })),
  rows: z.array(z.array(z.string())),
});

/** Shape check for Report.snapshot (a stored ReportPdfData). */
export const snapshotSchema = z.object({
  lang: z.enum(["id", "en"]),
  title: z.string(),
  clientName: z.string(),
  periodLabel: z.string(),
  comparedLabel: z.string().nullable(),
  generatedLabel: z.string(),
  modules: z.array(
    z.object({
      key: z.enum(["SOCIAL", "SEO", "ADS"]),
      title: z.string(),
      kpis: z.array(kpiSchema),
      chart: z.object({ title: z.string(), maxLabel: z.string(), points: z.array(z.object({ date: z.string(), value: z.number() })) }).nullable(),
      tables: z.array(tableSchema),
      sections: z.array(z.object({ title: z.string(), kpis: z.array(kpiSchema), table: tableSchema.nullable() })),
      note: z.string().nullish(),
    }),
  ),
  aiSummary: z.string().nullable(),
  draft: z.boolean().optional(),
});

/** Report.snapshot from the DB, or null for old reports (and anything unreadable). */
export function readSnapshot(json: unknown): ReportPdfData | null {
  const parsed = snapshotSchema.safeParse(json);
  return parsed.success ? (parsed.data as ReportPdfData) : null;
}

export type ReportTextFields = {
  title: string;
  aiSummary: string | null;
  status: "DRAFT" | "FINAL";
};

/** Snapshot (numbers) + report text (title, AI text, edits) → what gets rendered. */
export function applyReportEdits(base: ReportPdfData, report: ReportTextFields, sections: ReportSectionsEdit): ReportPdfData {
  const hidden = new Set(sections.hiddenModules);
  return {
    ...base,
    title: report.title,
    modules: base.modules
      .filter((m) => !hidden.has(m.key))
      .map((m) => ({ ...m, note: sections.notes[m.key]?.trim() || null })),
    aiSummary: effectiveSummary(report.aiSummary, sections),
    draft: report.status === "DRAFT",
  };
}
