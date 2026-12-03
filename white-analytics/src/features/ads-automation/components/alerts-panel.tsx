"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardCheck, Radar, ShieldCheck, Sparkles, UserRound } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InfoHint } from "@/components/dashboard/info-hint";
import { StatusBadge, type StatusKind } from "@/components/dashboard/status-badge";
import { formatDateShort, formatRelative } from "@/lib/format";
import { checkAdAnomalies, reviewAdAlert } from "@/features/ads-automation/actions";
import type { AlertHistoryItem, AlertItem, AlertsPanelData, Pic } from "@/features/ads-automation/queries";
import { ALERT_STATUS_LABEL, aa, ruleLabel } from "@/features/ads-automation/strings";
import { ReviewDialog } from "./review-dialog";

const KIND: Record<string, StatusKind> = { CRITICAL: "critical", WARNING: "warning", INFO: "info" };
const VISIBLE = 3;
const ALERT_STATUSES = (["IN_PROGRESS", "RESOLVED", "DISMISSED", "OPEN"] as const).map((value) => ({
  value,
  label: aa.alerts.statusOptions[value]!,
}));

function CheckNowButton({ slug }: { slug: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const res = await checkAdAnomalies(slug);
      if (res.ok) {
        toast.success(aa.alerts.checked(res.data.created));
        router.refresh();
      } else toast.error(res.error);
    });
  return (
    <Button variant="outline" size="sm" onClick={run} disabled={pending}>
      <Radar className={pending ? "size-4 animate-pulse" : "size-4"} />
      {pending ? aa.alerts.checking : aa.alerts.checkNow}
    </Button>
  );
}

function AlertRow({ alert, slug, canManage, pics }: { alert: AlertItem; slug: string; canManage: boolean; pics: Pic[] }) {
  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <StatusBadge kind={KIND[alert.severity] ?? "neutral"}>{aa.alerts.severity[alert.severity] ?? alert.severity}</StatusBadge>
          {alert.status === "IN_PROGRESS" ? <StatusBadge kind="info">{ALERT_STATUS_LABEL.IN_PROGRESS}</StatusBadge> : null}
          <span className="text-sm font-medium">{ruleLabel(alert.rule)}</span>
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            {alert.campaignName ?? aa.alerts.account} · {formatDateShort(alert.date)}
            {alert.days > 1 ? ` · ${alert.days}×` : ""}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">{alert.message}</p>
        {alert.assigneeName || alert.note ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {alert.assigneeName ? (
              <span className="flex items-center gap-1">
                <UserRound className="size-3.5" />
                {alert.assigneeName}
              </span>
            ) : null}
            {alert.note ? <span className="min-w-0 truncate">“{alert.note}”</span> : null}
          </p>
        ) : null}
      </div>
      {canManage ? (
        <ReviewDialog
          title={aa.alerts.reviewTitle}
          subject={alert.message}
          statuses={ALERT_STATUSES}
          reasonFor={["DISMISSED"]}
          pics={pics}
          initial={{ status: alert.status === "OPEN" ? "IN_PROGRESS" : "RESOLVED", assigneeId: alert.assigneeId, note: alert.note ?? "" }}
          submit={(v) =>
            reviewAdAlert(slug, {
              alertId: alert.id,
              status: v.status as "OPEN" | "IN_PROGRESS" | "RESOLVED" | "DISMISSED",
              note: v.note,
              assigneeId: v.assigneeId,
            })
          }
          successMessage={aa.alerts.reviewed}
          trigger={
            <Button variant="ghost" size="sm" aria-label={`${aa.alerts.review}: ${ruleLabel(alert.rule)}`}>
              <ClipboardCheck className="size-4" />
              <span className="hidden sm:inline">{aa.alerts.review}</span>
            </Button>
          }
        />
      ) : null}
    </li>
  );
}

function HistoryRow({ item }: { item: AlertHistoryItem }) {
  return (
    <li className="space-y-1 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <StatusBadge kind={item.status === "RESOLVED" ? "good" : "neutral"}>{ALERT_STATUS_LABEL[item.status]}</StatusBadge>
        <span className="text-sm font-medium">{ruleLabel(item.rule)}</span>
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          {item.campaignName ?? aa.alerts.account} · {formatDateShort(item.date)}
          {item.days > 1 ? ` · ${item.days}×` : ""}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        {aa.alerts.historyBy(item.resolvedByName ?? aa.review.unknownUser, formatRelative(item.resolvedAt))}
        {item.note ? ` · “${item.note}”` : ""}
      </p>
    </li>
  );
}

function ActiveList({ data, slug, canManage }: { data: AlertsPanelData; slug: string; canManage: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? data.alerts : data.alerts.slice(0, VISIBLE);
  const hidden = data.alerts.length - shown.length;
  if (data.alerts.length === 0)
    return (
      <div className="flex flex-col items-center gap-2 py-4 text-center">
        <span className="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <ShieldCheck className="size-4" />
        </span>
        <p className="text-sm font-medium">{aa.alerts.emptyTitle}</p>
        <p className="text-xs text-muted-foreground">{aa.alerts.emptyDesc}</p>
      </div>
    );
  return (
    <>
      <ul className="divide-y">
        {shown.map((a) => (
          <AlertRow key={a.id} alert={a} slug={slug} canManage={canManage} pics={data.pics} />
        ))}
      </ul>
      {data.alerts.length > VISIBLE ? (
        <Button variant="ghost" size="xs" className="mt-2" onClick={() => setExpanded((v) => !v)}>
          {hidden > 0 ? aa.alerts.more(hidden) : aa.alerts.showLess}
        </Button>
      ) : null}
    </>
  );
}

/** "Peringatan otomatis": compact panel at the top of the Ads page. */
export function AlertsPanel({ slug, canManage, data }: { slug: string; canManage: boolean; data: AlertsPanelData }) {
  return (
    <Card>
      <Tabs defaultValue="active" className="gap-4">
        <CardHeader className="flex min-h-8 flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div className="flex min-w-0 items-center gap-1.5">
            <CardTitle className="truncate text-[15px] font-semibold tracking-[-0.015em]">{aa.alerts.title}</CardTitle>
            <InfoHint>{aa.alerts.hint}</InfoHint>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {data.lastCheckedAt ? `${aa.alerts.lastChecked} ${formatRelative(data.lastCheckedAt)}` : aa.alerts.neverChecked}
            </span>
            <TabsList>
              <TabsTrigger value="active">
                {aa.alerts.active}
                {data.alerts.length ? ` (${data.alerts.length})` : ""}
              </TabsTrigger>
              <TabsTrigger value="history">{aa.alerts.history}</TabsTrigger>
            </TabsList>
            {canManage ? <CheckNowButton slug={slug} /> : null}
          </div>
        </CardHeader>
        <CardContent className="min-w-0">
          <TabsContent value="active">
            <ActiveList data={data} slug={slug} canManage={canManage} />
          </TabsContent>
          <TabsContent value="history">
            {data.history.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">{aa.alerts.historyEmpty}</p>
            ) : (
              <ul className="max-h-80 divide-y overflow-y-auto">
                {data.history.map((h) => (
                  <HistoryRow key={h.id} item={h} />
                ))}
              </ul>
            )}
          </TabsContent>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Sparkles className="size-3.5" />
              {data.weeklyInsight
                ? `${aa.alerts.weeklyInsight} · ${formatRelative(data.weeklyInsight.createdAt)}`
                : aa.alerts.weeklyInsightNone}
            </span>
            {data.weeklyInsight ? (
              <Link href={`/clients/${slug}/reports?tab=insight&preset=7d`} className="font-medium text-brand hover:underline">
                {aa.alerts.weeklyInsightOpen}
              </Link>
            ) : null}
          </div>
        </CardContent>
      </Tabs>
    </Card>
  );
}
