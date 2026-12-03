import Link from "next/link";
import { ArrowUpRight, BellRing, ClipboardCheck, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DeltaBadge } from "@/components/dashboard/delta-badge";
import { InfoHint } from "@/components/dashboard/info-hint";
import { StatusBadge } from "@/components/dashboard/status-badge";
import {
  formatCompact,
  formatCurrency,
  formatNumber,
  formatPercent,
  formatRelative,
  truncate,
} from "@/lib/format";
import {
  nextRunDay,
  type AutoInsightModule,
  type InsightCadence,
} from "@/features/ads-automation/auto-insight-schedule";
import type { AutoInsightKpi, AutoInsightPanelData } from "@/features/ads-automation/auto-insight-queries";
import { ai } from "@/features/ads-automation/auto-insight-strings";
import { AutoInsightCadenceForm } from "./auto-insight-cadence-form";

/** First prose lines of a markdown insight, headings and list markers removed. */
export function insightExcerpt(content: string, max = 320): string {
  const text = content
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.replace(/^([-*]|\d+\.)\s+/, "").replace(/\*\*|__|`/g, ""))
    .join(" ");
  return truncate(text, max);
}

function moduleHref(base: string, module: AutoInsightModule, q: string): string {
  if (module === "OVERVIEW") return `${base}/reports?tab=insight&${q}`;
  return `${base}/${module === "ADS" ? "ads" : module === "SEO" ? "seo" : "social"}?${q}`;
}

function kpiValue(k: AutoInsightKpi, currency: string): string {
  switch (k.key) {
    case "spend":
      return formatCurrency(k.current, currency, { compact: true });
    case "followers":
      return formatCompact(k.current);
    case "engagement":
      return formatPercent(k.current);
    default:
      return formatNumber(k.current);
  }
}

/**
 * "Analisa otomatis" on the client overview: latest automatic insight, what
 * changed vs the period before, open audit findings and open alerts, plus the
 * cadence (managers can change it inline).
 */
export function AutoInsightPanel({
  slug,
  data,
  cadence,
  canManage,
  currency,
}: {
  slug: string;
  data: AutoInsightPanelData;
  cadence: InsightCadence;
  canManage: boolean;
  currency: string;
}) {
  const base = `/clients/${slug}`;
  const q = `from=${data.period.from}&to=${data.period.to}`;
  const { insight, audit, alerts } = data;

  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-start justify-between gap-3 px-6 pt-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.015em]">
            <Sparkles className="size-4 text-muted-foreground" /> {ai.panel.title}
            <InfoHint>{ai.panel.hint}</InfoHint>
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">{ai.panel.period(data.period.label)}</p>
        </div>
        <AutoInsightCadenceForm slug={slug} cadence={cadence} canManage={canManage} variant="inline" />
      </div>

      <div className="grid gap-6 px-6 pt-4 pb-6 lg:grid-cols-5">
        <div className="flex min-h-40 flex-col lg:col-span-3">
          {insight ? (
            <>
              <p className="text-sm leading-relaxed text-foreground/90">{insightExcerpt(insight.content)}</p>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {insight.modules.map((m) => (
                  <Badge key={m} variant="secondary" asChild>
                    <Link href={moduleHref(base, m, q)}>{ai.moduleLabel[m]}</Link>
                  </Badge>
                ))}
              </div>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
                <p className="text-xs text-muted-foreground">
                  {insight.isMock ? `${ai.panel.mock} ` : null}
                  {formatRelative(insight.createdAt)}
                </p>
                <Button asChild variant="outline" size="xs" className="group/nudge">
                  <Link href={`${base}/reports?tab=insight&${q}`}>
                    {ai.panel.open} <ArrowUpRight className="nudge size-3.5" />
                  </Link>
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center">
              <span className="flex size-11 items-center justify-center rounded-full bg-brand/8 text-brand ring-1 ring-brand/20">
                <Sparkles className="size-5" />
              </span>
              <div>
                <p className="text-sm font-medium">{ai.panel.emptyTitle}</p>
                <p className="mt-1 max-w-sm text-xs text-muted-foreground" suppressHydrationWarning>
                  {cadence === "OFF"
                    ? ai.panel.emptyOff
                    : ai.panel.emptyOn(ai.cadence.summary(cadence, nextRunDay(cadence, new Date())))}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-5 lg:col-span-2">
          <div>
            <p className="label-mono text-muted-foreground">{ai.panel.changes}</p>
            {data.kpis.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">{ai.panel.noChanges}</p>
            ) : (
              <ul className="mt-2 divide-y">
                {data.kpis.map((k) => (
                  <li key={k.key} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                    <span className="text-muted-foreground">{ai.panel.kpi[k.key]}</span>
                    <span className="flex items-center gap-2">
                      <span className="tabular font-medium">{kpiValue(k, currency)}</span>
                      <DeltaBadge delta={k.delta} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
            <Link
              href={`${base}/ads/audit`}
              className="lift flex items-center justify-between gap-3 rounded-2xl bg-muted/60 px-4 py-3 text-sm"
            >
              <span className="flex items-center gap-2">
                <ClipboardCheck className="size-4 text-muted-foreground" />
                {ai.panel.findings}
              </span>
              {!audit ? (
                <span className="text-xs text-muted-foreground">{ai.panel.noAudit}</span>
              ) : audit.open === 0 ? (
                <StatusBadge kind="good">{ai.panel.findingsNone}</StatusBadge>
              ) : (
                <span className="flex items-center gap-1.5">
                  <span className="tabular font-semibold">{formatNumber(audit.open)}</span>
                  {audit.critical > 0 ? (
                    <StatusBadge kind="critical">{ai.panel.critical(audit.critical)}</StatusBadge>
                  ) : null}
                </span>
              )}
            </Link>
            <Link
              href={`${base}/ads`}
              className="lift flex items-center justify-between gap-3 rounded-2xl bg-muted/60 px-4 py-3 text-sm"
            >
              <span className="flex items-center gap-2">
                <BellRing className="size-4 text-muted-foreground" />
                {ai.panel.alerts}
              </span>
              {alerts.open === 0 ? (
                <StatusBadge kind="good">{ai.panel.alertsNone}</StatusBadge>
              ) : (
                <span className="flex items-center gap-1.5">
                  <span className="tabular font-semibold">{formatNumber(alerts.open)}</span>
                  {alerts.critical > 0 ? (
                    <StatusBadge kind="critical">{ai.panel.critical(alerts.critical)}</StatusBadge>
                  ) : null}
                </span>
              )}
            </Link>
          </div>
        </div>
      </div>
    </Card>
  );
}
