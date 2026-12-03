import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { CreatedToast } from "@/features/reports/components/report-history-table";
import { ReportReview } from "@/features/reports/components/report-review";
import { buildReportSnapshot } from "@/features/reports/pdf/build-data";
import { readSnapshot } from "@/features/reports/pdf/compose";
import { getReportDetail } from "@/features/reports/queries";
import { editableBlocks, readSections } from "@/features/reports/sections-edit";
import { rs } from "@/features/reports/strings";
import { formatDateRange, formatDateTime } from "@/lib/format";
import { requireClientAccess } from "@/lib/rbac";
import { withClientMode } from "@/lib/client-mode";

export async function generateMetadata(props: PageProps<"/clients/[slug]/reports/[id]">): Promise<Metadata> {
  const { slug, id } = await props.params;
  const { client } = await requireClientAccess(slug);
  const report = await getReportDetail(client.id, id);
  return { title: `${client.name} · ${report?.title ?? rs.review.eyebrow}` };
}

async function ReportReviewPageInner(props: PageProps<"/clients/[slug]/reports/[id]">) {
  const { slug, id } = await props.params;
  const { client, canManage } = await requireClientAccess(slug);
  const report = await getReportDetail(client.id, id);
  if (!report) notFound();

  // Old reports have no snapshot: they keep reading live data until refreshed or finalized.
  const snapshot = readSnapshot(report.snapshot);
  const base = snapshot ?? (await buildReportSnapshot(report, client));
  const sections = readSections(report.sections);
  const isFinal = report.status === "FINAL";

  const facts = [
    formatDateRange(report.dateFrom, report.dateTo),
    snapshot ? rs.review.numbersFrom(base.generatedLabel) : null,
    report.editedAt ? rs.review.editedBy(formatDateTime(report.editedAt)) + (report.editedByName ? ` · ${report.editedByName}` : "") : null,
  ].filter(Boolean);

  return (
    <>
      <CreatedToast message={rs.review.created} />
      <PageHeader
        back={{ href: `/clients/${slug}/reports?tab=history`, label: rs.review.back }}
        eyebrow={rs.review.eyebrow}
        title={report.title}
        description={facts.join(" · ")}
        actions={
          <StatusBadge kind={isFinal ? "good" : "warning"}>{isFinal ? rs.review.final : rs.review.draft}</StatusBadge>
        }
      />
      {isFinal ? (
        <p className="text-sm text-muted-foreground">
          {rs.review.finalHint(report.finalizedAt ? formatDateTime(report.finalizedAt) : "", report.finalizedByName)}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{snapshot ? rs.review.draftHint : rs.review.liveData}</p>
      )}
      <ReportReview
        key={`${report.editedAt?.getTime() ?? 0}-${report.insightId ?? ""}-${report.status}`}
        slug={slug}
        reportId={report.id}
        base={base}
        status={report.status}
        canEdit={canManage}
        aiSummary={report.aiSummary}
        textEdited={sections.blocks != null}
        initial={{
          title: report.title,
          blocks: editableBlocks(report.aiSummary, sections),
          notes: sections.notes,
          hiddenModules: sections.hiddenModules,
        }}
      />
    </>
  );
}

/** Klien demo dirender dalam mode demo: adapter mock + DemoBanner walau kredensial asli terpasang. */
export default async function ReportReviewPage(props: Parameters<typeof ReportReviewPageInner>[0]) {
  const { slug } = await props.params;
  return withClientMode({ slug }, () => ReportReviewPageInner(props));
}
