import { db } from "@/lib/db";
import { toISODate } from "@/lib/dates";
import { requireClientAccess } from "@/lib/rbac";
import { loadReportRenderData } from "@/features/reports/pdf/build-data";
import { renderReportPdf } from "@/features/reports/pdf/render";

export const dynamic = "force-dynamic";

/**
 * Download a stored report as PDF. RBAC: session + client access (via the report's client slug).
 * Numbers come from the frozen snapshot when the report has one; a DRAFT prints a watermark.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/reports/[id]/pdf">) {
  const { id } = await ctx.params;
  const report = await db.report.findUnique({ where: { id }, include: { client: true } });
  if (!report) return Response.json({ error: "NOT_FOUND" }, { status: 404 });

  // Redirects to /login or an unauthorized page when the session/membership is missing.
  const { client } = await requireClientAccess(report.client.slug);

  const { data } = await loadReportRenderData(report, client);
  const buffer = await renderReportPdf(data);
  const prefix = report.status === "DRAFT" ? "DRAFT_Laporan" : "Laporan";
  const filename = `${prefix}_${client.slug}_${toISODate(report.dateFrom)}_${toISODate(report.dateTo)}.pdf`;

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
