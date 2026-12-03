import { FileText, StickyNote } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MarkdownLite } from "@/features/reports/components/ai-insight-card";
import type { PdfChart, PdfKpi, PdfModuleBlock, PdfTable, ReportPdfData } from "@/features/reports/pdf/types";
import { pdfLabels, rs } from "@/features/reports/strings";
import { cn } from "@/lib/utils";

/**
 * Web twin of the PDF (pdf/report-document.tsx). It renders the same
 * ReportPdfData, so what staff check here is what the client receives.
 * No hooks: the review editor renders it live while text is typed.
 */

function Kpis({ kpis }: { kpis: PdfKpi[] }) {
  if (kpis.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {kpis.map((k, i) => (
        <div key={i} className="rounded-xl bg-muted/40 px-3 py-2.5">
          <p className="text-xs text-muted-foreground">{k.label}</p>
          <p className="mt-1 text-lg font-semibold">{k.value}</p>
          {k.delta ? (
            <p className={cn("text-xs", k.deltaGood === true ? "text-positive" : k.deltaGood === false ? "text-negative" : "text-muted-foreground")}>{k.delta}</p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Same bars as the PDF: positives above the baseline, negatives below. */
function Bars({ chart }: { chart: PdfChart }) {
  const values = chart.points.map((p) => p.value);
  const maxPos = Math.max(0, ...values);
  const maxNeg = Math.max(0, ...values.map((v) => -v));
  const span = maxPos + maxNeg || 1;
  const H = 72;
  const posH = maxNeg === 0 ? H : (maxPos / span) * H;
  const negH = (maxNeg / span) * H;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <span className="font-semibold">{chart.title}</span>
        <span className="text-muted-foreground">maks {chart.maxLabel}</span>
      </div>
      <div className="flex items-end gap-px" style={{ height: posH }}>
        {chart.points.map((p, i) => (
          <div key={i} className="flex-1 rounded-t-[1px] bg-(--chart-1)" style={{ height: p.value > 0 && maxPos > 0 ? Math.max(1, (p.value / maxPos) * posH) : 0 }} />
        ))}
      </div>
      <div className="border-b border-foreground/60" />
      {negH > 0 ? (
        <div className="flex items-start gap-px" style={{ height: negH }}>
          {chart.points.map((p, i) => (
            <div key={i} className="flex-1 rounded-b-[1px] bg-muted-foreground/50" style={{ height: p.value < 0 ? Math.max(1, (-p.value / maxNeg) * negH) : 0 }} />
          ))}
        </div>
      ) : null}
      <div className="flex justify-between text-[11px] text-muted-foreground">
        <span>{chart.points[0]?.date}</span>
        <span>{chart.points[chart.points.length - 1]?.date}</span>
      </div>
    </div>
  );
}

function DataTablePreview({ table }: { table: PdfTable }) {
  if (table.rows.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold">{table.title}</p>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {table.columns.map((c, i) => (
                <TableHead key={i} className={c.align === "right" ? "text-right" : undefined}>
                  {c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.rows.map((row, ri) => (
              <TableRow key={ri}>
                {row.map((cell, ci) => (
                  <TableCell key={ci} className={table.columns[ci]?.align === "right" ? "tabular text-right" : "max-w-[16rem] truncate"}>
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function ModuleCard({ block, lang }: { block: PdfModuleBlock; lang: ReportPdfData["lang"] }) {
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="text-base">{block.title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <Kpis kpis={block.kpis} />
        {block.chart && block.chart.points.length > 1 ? <Bars chart={block.chart} /> : null}
        {block.tables.map((tb, i) => (
          <DataTablePreview key={i} table={tb} />
        ))}
        {block.sections.map((sec, i) => (
          <div key={i} className="space-y-3 border-t pt-4">
            <h4 className="text-sm font-semibold">{sec.title}</h4>
            <Kpis kpis={sec.kpis} />
            {sec.table ? <DataTablePreview table={sec.table} /> : null}
          </div>
        ))}
        {block.note ? (
          <div className="rounded-xl border-l-2 border-foreground bg-muted/40 px-3 py-2.5">
            <p className="flex items-center gap-1.5 text-xs font-semibold">
              <StickyNote className="size-3.5" /> {pdfLabels[lang].teamNote}
            </p>
            <p className="mt-1 text-sm whitespace-pre-line">{block.note}</p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function ReportSnapshotPreview({ data }: { data: ReportPdfData }) {
  const L = pdfLabels[data.lang];
  return (
    <div className="space-y-5">
      <Card className="gap-2">
        <CardContent className="space-y-3">
          <p className="label-mono flex items-center gap-1.5">
            <FileText className="size-3.5" /> {data.draft ? `${L.report} · ${L.draftNote}` : L.report}
          </p>
          <h2 className="text-xl font-semibold text-balance">{data.title}</h2>
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted-foreground">{L.preparedFor}</dt>
              <dd className="font-medium">{data.clientName}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{L.period}</dt>
              <dd>{data.periodLabel}</dd>
              {data.comparedLabel ? <dd className="text-xs text-muted-foreground">{data.comparedLabel}</dd> : null}
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{L.generatedOn}</dt>
              <dd>{data.generatedLabel}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>
      {data.modules.length === 0 ? <p className="text-sm text-muted-foreground">{rs.review.noModules}</p> : null}
      {data.modules.map((m) => (
        <ModuleCard key={m.key} block={m} lang={data.lang} />
      ))}
      {data.aiSummary ? (
        <Card className="gap-3">
          <CardHeader>
            <CardTitle className="text-base">{L.executiveSummary}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="prose prose-sm max-w-none text-sm text-foreground/90 dark:prose-invert [&_h3]:mt-3 [&_h3]:text-sm [&_ol]:pl-4 [&_ul]:pl-4">
              <MarkdownLite text={data.aiSummary} />
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
