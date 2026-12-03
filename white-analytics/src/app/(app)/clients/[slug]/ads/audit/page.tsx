import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardCheck, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, Section } from "@/components/dashboard/page-header";
import { EmptyState } from "@/components/dashboard/empty-state";
import { InfoHint } from "@/components/dashboard/info-hint";
import { ScoreRing } from "@/components/dashboard/charts/score-ring";
import { MarkdownLite } from "@/features/reports/components/ai-insight-card";
import { AiReviewButton, RunAuditButton } from "@/features/ads-automation/components/audit-controls";
import { AuditScoreChart } from "@/features/ads-automation/components/audit-score-chart";
import { FindingList } from "@/features/ads-automation/components/finding-list";
import { getAuditPage } from "@/features/ads-automation/queries";
import { PLATFORM_LABEL, aa } from "@/features/ads-automation/strings";
import { AdPlatform } from "@/generated/prisma/enums";
import { requireClientAccess } from "@/lib/rbac";
import { withClientMode } from "@/lib/client-mode";
import { pickQuery, withQuery } from "@/lib/drill-query";
import { cn } from "@/lib/utils";
import { formatCurrency, formatDateTime, formatNumber, formatRelative } from "@/lib/format";
import { t } from "@/i18n/id";

export async function generateMetadata(props: PageProps<"/clients/[slug]/ads/audit">): Promise<Metadata> {
  const { slug } = await props.params;
  const { client } = await requireClientAccess(slug);
  return { title: `${client.name} · ${aa.audit.title}` };
}

const STATUS_FILTERS = ["open", "all", "OPEN", "ACCEPTED", "DISMISSED", "DONE"] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];
const PLATFORMS = Object.values(AdPlatform);

function FilterPills({ items }: { items: { key: string; label: string; href: string; active: boolean }[] }) {
  return (
    <nav className="flex flex-wrap items-center gap-1.5" aria-label={aa.audit.findings}>
      {items.map((i) => (
        <Button key={i.key} asChild size="xs" variant={i.active ? "default" : "ghost"}>
          <Link href={i.href} scroll={false} aria-current={i.active ? "page" : undefined}>
            {i.label}
          </Link>
        </Button>
      ))}
    </nav>
  );
}

async function AdsAuditPageInner(props: PageProps<"/clients/[slug]/ads/audit">) {
  const [{ slug }, sp] = await Promise.all([props.params, props.searchParams]);
  const { client, canManage } = await requireClientAccess(slug);
  const basePath = `/clients/${slug}/ads/audit`;
  const platformParam = typeof sp.platform === "string" ? sp.platform.toUpperCase() : null;
  const platform = PLATFORMS.find((p) => p === platformParam) ?? null;
  const statusParam = typeof sp.status === "string" ? sp.status : "open";
  const status: StatusFilter = (STATUS_FILTERS as readonly string[]).includes(statusParam) ? (statusParam as StatusFilter) : "open";
  const href = (extra: Record<string, string | null>) => withQuery(basePath, pickQuery(sp, ["platform", "status"]), extra);

  const data = await getAuditPage(client.id, platform);
  const latest = data.latest;

  const header = (
    <PageHeader
      eyebrow={t.nav.ads}
      title={aa.audit.title}
      description={latest ? `${aa.audit.lastRun} ${formatRelative(latest.createdAt)} · ${aa.audit.trigger[latest.trigger] ?? latest.trigger}` : aa.audit.subtitle}
      actions={canManage && data.platforms.length > 0 ? <RunAuditButton slug={slug} /> : undefined}
    />
  );

  if (!latest) {
    const noData = data.platforms.length === 0;
    return (
      <>
        {header}
        <EmptyState
          icon={<ClipboardCheck className="size-5" />}
          title={noData ? aa.audit.noData : aa.audit.noAudit}
          description={noData ? aa.audit.noDataDesc : aa.audit.noAuditDesc}
          action={
            noData ? (
              <Button asChild size="sm">
                <Link href={`/clients/${slug}/settings`}>{t.common.connect}</Link>
              </Button>
            ) : undefined
          }
        />
      </>
    );
  }

  const actionable = data.findings.filter((f) => f.status === "OPEN" || f.status === "ACCEPTED");
  const saving = actionable.reduce((sum, f) => sum + f.estSaving, 0);
  const shown =
    status === "all" ? data.findings : status === "open" ? actionable : data.findings.filter((f) => f.status === status);
  const delta = latest.previousScore == null ? null : latest.score - latest.previousScore;
  const countFor = (s: StatusFilter) =>
    s === "all" ? data.findings.length : s === "open" ? actionable.length : data.findings.filter((f) => f.status === s).length;

  return (
    <>
      {header}

      {data.platforms.length > 1 ? (
        <FilterPills
          items={[
            { key: "all", label: aa.audit.allPlatforms, href: href({ platform: null }), active: platform == null },
            ...data.platforms.map((p) => ({
              key: p,
              label: PLATFORM_LABEL[p] ?? p,
              href: href({ platform: p }),
              active: platform === p,
            })),
          ]}
        />
      ) : null}

      <div className="grid gap-(--gap) lg:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center gap-1.5 space-y-0">
            <CardTitle className="text-[15px] font-semibold tracking-[-0.015em]">{aa.audit.score}</CardTitle>
            <InfoHint>{aa.audit.hint}</InfoHint>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-6">
            <ScoreRing score={latest.score} size={104} stroke={8} />
            <dl className="min-w-0 flex-1 space-y-3 text-sm">
              {delta != null ? <p className="text-xs text-muted-foreground">{aa.audit.scoreDelta(delta)}</p> : null}
              <div>
                <dt className="text-xs text-muted-foreground">{aa.audit.openFindings}</dt>
                <dd className="text-lg font-semibold">{formatNumber(actionable.length)}</dd>
              </div>
              <div>
                <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                  {aa.audit.saving}
                  <InfoHint>{aa.audit.savingHint}</InfoHint>
                </dt>
                <dd className="text-lg font-semibold">{formatCurrency(saving, data.currency, { compact: true })}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
        <div className="lg:col-span-2">
          <AuditScoreChart trend={data.trend} />
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div className="flex items-center gap-1.5">
            <Sparkles className="size-4 text-muted-foreground" />
            <CardTitle className="text-[15px] font-semibold tracking-[-0.015em]">{aa.audit.ai}</CardTitle>
            <InfoHint>{aa.audit.aiHint}</InfoHint>
          </div>
          {canManage ? <AiReviewButton slug={slug} auditId={latest.id} hasSummary={Boolean(latest.summary)} /> : null}
        </CardHeader>
        <CardContent>
          {latest.summary ? (
            <>
              <div className="prose prose-sm max-w-none text-sm text-foreground/90 dark:prose-invert [&_h3]:mt-3 [&_h3]:text-sm [&_ol]:pl-4 [&_ul]:pl-4">
                <MarkdownLite text={latest.summary} />
              </div>
              {latest.isMock ? <p className="mt-3 text-xs text-muted-foreground">{aa.audit.aiMock}</p> : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{aa.audit.aiEmpty}</p>
          )}
        </CardContent>
      </Card>

      <Section
        title={aa.audit.findings}
        description={aa.audit.findingsHint}
        actions={
          <FilterPills
            items={STATUS_FILTERS.map((s) => ({
              key: s,
              label: `${aa.audit.statusFilter[s]} ${formatNumber(countFor(s))}`,
              href: href({ status: s === "open" ? null : s }),
              active: status === s,
            }))}
          />
        }
      >
        {shown.length === 0 ? (
          <EmptyState
            compact
            icon={<ShieldCheck className="size-5" />}
            title={data.findings.length === 0 ? aa.audit.emptyClean : aa.audit.empty}
          />
        ) : (
          <FindingList
            findings={shown}
            slug={slug}
            canManage={canManage}
            pics={data.pics}
            currency={data.currency}
            showPlatform={data.platforms.length > 1 && platform == null}
          />
        )}
      </Section>

      <Section title={aa.audit.history} description={aa.audit.historyHint}>
        <Card className="py-0">
          <CardContent className="overflow-x-auto px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">{aa.audit.col.date}</TableHead>
                  <TableHead>{aa.audit.col.trigger}</TableHead>
                  <TableHead className="text-right">{aa.audit.col.score}</TableHead>
                  <TableHead className="text-right">{aa.audit.col.critical}</TableHead>
                  <TableHead className="text-right">{aa.audit.col.warning}</TableHead>
                  <TableHead className="text-right">{aa.audit.col.info}</TableHead>
                  <TableHead className="text-right">{aa.audit.col.reviewed}</TableHead>
                  <TableHead className="pr-6">{aa.audit.col.by}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.history.map((h, i) => (
                  <TableRow key={h.id} className={cn(i === 0 && "font-medium")}>
                    <TableCell className="pl-6 whitespace-nowrap">{formatDateTime(h.createdAt)}</TableCell>
                    <TableCell>{aa.audit.trigger[h.trigger] ?? h.trigger}</TableCell>
                    <TableCell className="text-right tabular">{h.score}</TableCell>
                    <TableCell className="text-right tabular">{h.critical}</TableCell>
                    <TableCell className="text-right tabular">{h.warning}</TableCell>
                    <TableCell className="text-right tabular">{h.info}</TableCell>
                    <TableCell className="text-right tabular">
                      {h.reviewed}/{h.total}
                    </TableCell>
                    <TableCell className="pr-6">{h.createdByName ?? aa.audit.system}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </Section>
    </>
  );
}

/** Klien demo dirender dalam mode demo: adapter mock + DemoBanner walau kredensial asli terpasang. */
export default async function AdsAuditPage(props: Parameters<typeof AdsAuditPageInner>[0]) {
  const { slug } = await props.params;
  return withClientMode({ slug }, () => AdsAuditPageInner(props));
}
