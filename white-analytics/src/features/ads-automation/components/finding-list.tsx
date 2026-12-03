"use client";

import { ClipboardCheck, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge, type StatusKind } from "@/components/dashboard/status-badge";
import { formatCurrency, formatNumber, formatRelative } from "@/lib/format";
import { AUDIT_CATEGORIES } from "@/lib/metrics/ads-audit";
import { reviewAuditFinding } from "@/features/ads-automation/actions";
import type { AuditFindingItem, Pic } from "@/features/ads-automation/queries";
import { CATEGORY_LABEL, FINDING_STATUS_LABEL, PLATFORM_LABEL, aa, auditRuleLabel } from "@/features/ads-automation/strings";
import { ReviewDialog } from "./review-dialog";

const SEVERITY_KIND: Record<string, StatusKind> = { CRITICAL: "critical", WARNING: "warning", INFO: "info" };
const STATUS_KIND: Record<string, StatusKind> = { ACCEPTED: "info", DISMISSED: "neutral", DONE: "good" };
const FINDING_STATUSES = (["ACCEPTED", "DISMISSED", "DONE", "OPEN"] as const).map((value) => ({ value, label: aa.audit.actions[value]! }));

function FindingRow({
  f,
  slug,
  canManage,
  pics,
  currency,
  showPlatform,
}: {
  f: AuditFindingItem;
  slug: string;
  canManage: boolean;
  pics: Pic[];
  currency: string;
  showPlatform: boolean;
}) {
  return (
    <li className="flex items-start gap-3 py-4 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <StatusBadge kind={SEVERITY_KIND[f.severity] ?? "neutral"}>{aa.alerts.severity[f.severity] ?? f.severity}</StatusBadge>
          {f.status !== "OPEN" ? <StatusBadge kind={STATUS_KIND[f.status] ?? "neutral"}>{FINDING_STATUS_LABEL[f.status]}</StatusBadge> : null}
          <span className="text-sm font-medium">{auditRuleLabel(f.rule)}</span>
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            {showPlatform ? `${PLATFORM_LABEL[f.platform] ?? f.platform} · ` : ""}
            {f.entityName}
          </span>
        </div>
        <p className="text-sm">{f.message}</p>
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground/80">{aa.audit.recommendation}:</span> {f.recommendation}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {f.estSaving > 0 ? (
            <span className="font-medium text-foreground/80">{aa.audit.estSaving(formatCurrency(f.estSaving, currency))}</span>
          ) : null}
          {f.assigneeName ? (
            <span className="flex items-center gap-1">
              <UserRound className="size-3.5" />
              {f.assigneeName}
            </span>
          ) : null}
          {f.reviewedAt ? <span>{aa.review.reviewedBy(f.reviewedByName ?? aa.review.unknownUser, formatRelative(f.reviewedAt))}</span> : null}
        </div>
        {f.note ? <p className="rounded-2xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{f.note}</p> : null}
      </div>
      {canManage ? (
        <ReviewDialog
          title={aa.audit.reviewTitle}
          subject={f.message}
          statuses={FINDING_STATUSES}
          reasonFor={["DISMISSED"]}
          pics={pics}
          initial={{ status: f.status === "OPEN" ? "ACCEPTED" : f.status, assigneeId: f.assigneeId, note: f.note ?? "" }}
          submit={(v) =>
            reviewAuditFinding(slug, {
              findingId: f.id,
              status: v.status as "OPEN" | "ACCEPTED" | "DISMISSED" | "DONE",
              note: v.note,
              assigneeId: v.assigneeId,
            })
          }
          successMessage={aa.audit.reviewed}
          trigger={
            <Button variant="ghost" size="sm" aria-label={`${aa.alerts.review}: ${auditRuleLabel(f.rule)}`}>
              <ClipboardCheck className="size-4" />
              <span className="hidden sm:inline">{aa.alerts.review}</span>
            </Button>
          }
        />
      ) : null}
    </li>
  );
}

/** Findings grouped per category (Budget, Materi, Tracking, Targeting, Struktur). */
export function FindingList({
  findings,
  slug,
  canManage,
  pics,
  currency,
  showPlatform,
}: {
  findings: AuditFindingItem[];
  slug: string;
  canManage: boolean;
  pics: Pic[];
  currency: string;
  showPlatform: boolean;
}) {
  const groups = AUDIT_CATEGORIES.map((c) => ({ category: c, items: findings.filter((f) => f.category === c) })).filter((g) => g.items.length > 0);
  return (
    <div className="grid gap-(--gap)">
      {groups.map((g) => (
        <Card key={g.category}>
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
            <CardTitle className="text-[15px] font-semibold tracking-[-0.015em]">{CATEGORY_LABEL[g.category]}</CardTitle>
            <span className="text-xs text-muted-foreground tabular">{formatNumber(g.items.length)}</span>
          </CardHeader>
          <CardContent className="min-w-0">
            <ul className="divide-y">
              {g.items.map((f) => (
                <FindingRow key={f.id} f={f} slug={slug} canManage={canManage} pics={pics} currency={currency} showPlatform={showPlatform} />
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
