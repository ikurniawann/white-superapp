import type { Metadata } from "next";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, Section } from "@/components/dashboard/page-header";
import { KpiGrid, KpiTile } from "@/components/dashboard/kpi-tile";
import { EmptyState } from "@/components/dashboard/empty-state";
import { monthLabel, todayIn } from "@/features/publishing/time";
import type { DashCtx } from "@/features/content/components/dashboard/shared";
import { contentBoardHref } from "@/features/content/components/dashboard/links";
import { ContentDrillSheet } from "@/features/content/components/dashboard/drill";
import { bucketRange } from "@/features/erp/shared/drill/time";
import { RegenerateButton } from "@/features/content/components/reports/report-list";
import { ReportPostsTable } from "@/features/content/components/reports/report-parts";
import { ReportSummary } from "@/features/content/components/reports/report-summary";
import { ReportCharts } from "@/features/content/components/reports/report-charts";
import { kpiDelta } from "@/features/content/dashboard";
import { ContentOffline } from "@/features/content/components/offline";
import { contentFiles, num, shiftMonth } from "@/features/content/lib";
import { contentContext, getReport, listReports, loadContent } from "@/features/content/queries";
import { c, cd } from "@/features/content/strings";
import { formatCompact, formatDateTime, formatDecimal, formatNumber } from "@/lib/format";
import { t } from "@/i18n/id";
import { withClientMode } from "@/lib/client-mode";

export async function generateMetadata(props: PageProps<"/clients/[slug]/content/reports/[reportId]">): Promise<Metadata> {
  const { slug } = await props.params;
  const { client } = await contentContext(slug);
  return { title: `${client.name} · ${t.nav.contentReports}` };
}

const card = "rounded-[1.5rem] bg-card p-(--card-pad) shadow-(--card-shadow)";

async function ContentReportPageInner(props: PageProps<"/clients/[slug]/content/reports/[reportId]">) {
  const { slug, reportId } = await props.params;
  const { client, canWrite, names } = await contentContext(slug);
  const back = { href: `/clients/${slug}/content/reports`, label: t.nav.contentReports };
  const res = await loadContent(() => Promise.all([getReport(client.id, reportId), listReports(client.id)]));
  if (!res.ok) {
    return (
      <>
        <PageHeader eyebrow={c.reportEyebrow} title={c.reportsTitle} back={back} />
        <ContentOffline message={res.message} />
      </>
    );
  }

  const [r, reports] = res.data;
  const prevMonth = shiftMonth(r.month, -1);
  const prev = reports.find((x) => x.month === prevMonth);
  const d = (cur: number | string, before: number | string | undefined) => (prev && before !== undefined ? kpiDelta(cur, before) : null);
  const prevNote = prev ? cd.vsPrevMonth(monthLabel(prevMonth)) : undefined;
  const { from, to } = bucketRange(r.month, "month");
  // drill scope: the report month (items planned in it, like the report counts)
  const ctx: DashCtx = {
    base: `/clients/${slug}/content`,
    clientId: client.id,
    query: "",
    names,
    compare: false,
    plans: [],
    from,
    to,
    periodLabel: monthLabel(r.month),
    today: todayIn(client.timezone),
  };
  const board = (patch: Parameters<typeof contentBoardHref>[1] = {}) => contentBoardHref(ctx, { dateFrom: from, dateTo: to, ...patch });

  return (
    <>
      <PageHeader
        back={back}
        eyebrow={c.reportEyebrow}
        title={monthLabel(r.month)}
        description={`${c.colUpdated} ${formatDateTime(r.updatedAt, client.timezone)}`}
        actions={
          <>
            {canWrite ? <RegenerateButton slug={slug} month={r.month} summaryEdited={r.summaryEdited} /> : null}
            <Button asChild>
              <a href={contentFiles.reportPdf(client.id, r.id)} target="_blank" rel="noreferrer">
                <Download /> {c.pdf}
              </a>
            </Button>
          </>
        }
      />

      <KpiGrid>
        <KpiTile
          label={c.published}
          value={`${r.published} / ${r.planned}`}
          delta={d(r.published, prev?.published)}
          href={board({ status: ["PUBLISHED"] })}
          caption={r.planned ? `${formatDecimal((r.published / r.planned) * 100)}% · ${prevNote ?? ""}` : prevNote}
        />
        <KpiTile label={c.onTime} value={`${formatDecimal(r.onTimeRate)}%`} delta={d(r.onTimeRate, prev?.onTimeRate)} href={board()} caption={c.onTimeCaption(r.deadlinesMet, r.deadlinesTotal)} />
        <KpiTile
          label={c.revisionsTotal}
          value={formatNumber(r.revisionsTotal)}
          delta={d(r.revisionsTotal, prev?.revisionsTotal)}
          lowerIsBetter
          href={board({ rounds: "any" })}
          caption={c.revisionAvg(formatDecimal(r.revisionAvg))}
        />
        <KpiTile label={c.failed} value={formatNumber(r.failed)} delta={d(r.failed, prev?.failed)} lowerIsBetter href={board({ status: ["FAILED"] })} caption={`${c.captionVersions}: ${r.captionVersions}`} />
        {r.engagementAvailable ? (
          <>
            <KpiTile label={c.engagement} value={formatCompact(num(r.totalEngagements))} delta={d(r.totalEngagements, prev?.totalEngagements)} href={board({ status: ["PUBLISHED"] })} caption={prevNote} />
            <KpiTile label={c.reach} value={formatCompact(num(r.totalReach))} delta={d(r.totalReach, prev?.totalReach)} href={board({ status: ["PUBLISHED"] })} caption={prevNote} />
            <KpiTile
              label={cd.er}
              value={`${formatDecimal(num(r.totalReach) ? (num(r.totalEngagements) / num(r.totalReach)) * 100 : 0)}%`}
              caption={cd.measuredPosts((r.posts ?? []).filter((p) => p.hasMetrics).length)}
              href={board({ status: ["PUBLISHED"] })}
            />
            <KpiTile label={c.scheduledCount} value={formatNumber(r.scheduled)} href={board({ status: ["SCHEDULED"] })} caption={`${c.inProgress} ${r.inProgress}`} />
          </>
        ) : null}
      </KpiGrid>

      <ReportCharts report={r} ctx={ctx} />
      <ContentDrillSheet ctx={ctx} posts={r.posts ?? []} granularity="week" />

      <Section index="01" title={c.summary}>
        <div className={card}>
          <ReportSummary slug={slug} reportId={r.id} summary={r.summary} aiModel={r.aiModel} summaryEdited={r.summaryEdited} canWrite={canWrite} />
        </div>
      </Section>

      {r.engagementAvailable ? (
        <>
          <Section index="02" title={c.topPosts}>
            <div className="rounded-[1.5rem] bg-card py-2 shadow-(--card-shadow)">
              <ReportPostsTable posts={r.top ?? []} slug={slug} />
            </div>
          </Section>
          <Section index="03" title={c.bottomPosts}>
            <div className="rounded-[1.5rem] bg-card py-2 shadow-(--card-shadow)">
              <ReportPostsTable posts={r.bottom ?? []} slug={slug} />
            </div>
          </Section>
        </>
      ) : (
        <EmptyState compact title={c.engagementUnavailable} />
      )}
      <Section index="04" title={c.allPosts}>
        <div className="rounded-[1.5rem] bg-card py-2 shadow-(--card-shadow)">
          <ReportPostsTable posts={r.posts ?? []} slug={slug} />
        </div>
      </Section>
    </>
  );
}

/** Klien demo dirender dalam mode demo: adapter mock + DemoBanner walau kredensial asli terpasang. */
export default async function ContentReportPage(props: Parameters<typeof ContentReportPageInner>[0]) {
  const { slug } = await props.params;
  return withClientMode({ slug }, () => ContentReportPageInner(props));
}
