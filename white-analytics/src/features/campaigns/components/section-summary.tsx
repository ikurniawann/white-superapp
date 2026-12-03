"use client";

import { CheckCircle2, CircleAlert, CircleDashed } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { InfoHint } from "@/components/dashboard/info-hint";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { formatCompact, formatCurrency, formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { estimateDailyReach, filledCreatives, scheduleDays, type DraftIssue } from "@/features/campaigns/lib";
import type { PreflightItem } from "@/features/campaigns/preflight";
import type { BuilderGate } from "@/features/campaigns/writers/types";
import { c, objectiveLabel, placementLabel } from "@/features/campaigns/strings";
import type { BuilderState, SetField } from "./builder-state";
import { Block } from "./block";
import { SimulatedBadge } from "./status";

function Row({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <dt className="flex items-center gap-1.5 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm font-medium sm:text-right">{children}</dd>
    </div>
  );
}

export function SectionSummary({
  state,
  set,
  currency,
  gate,
  issues,
  checklist,
  approval,
  disabled,
  submitted,
}: {
  state: BuilderState;
  set: SetField;
  currency: string;
  gate: BuilderGate;
  issues: DraftIssue[];
  checklist: PreflightItem[];
  approval: { name: string | null; at: string } | null;
  disabled: boolean;
  submitted: { externalId: string | null; simulated: boolean; submittedAt: string | null } | null;
}) {
  const days = scheduleDays(state.startDate, state.endDate || null);
  const reach = state.platform === "META" ? estimateDailyReach(state.dailyBudget, currency) : null;
  const messages = Array.from(new Set(issues.map((i) => i.message)));
  const creatives = state.adSets.reduce((n, s) => n + filledCreatives(s.creatives).length, 0);
  return (
    <Block id="step-summary" index="06" title={c.sectionSummary}>
      {submitted ? (
        <div className="mb-4 space-y-2 rounded-2xl bg-muted/60 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge kind="good">{c.status.SUBMITTED}</StatusBadge>
            {submitted.simulated ? <SimulatedBadge platform={state.platform} /> : <StatusBadge kind="info">{c.realBadge}</StatusBadge>}
          </div>
          <p className="text-sm">{submitted.simulated ? c.submittedNote : c.submittedRealNote}</p>
          {submitted.externalId ? (
            <p className="text-xs text-muted-foreground">
              {c.externalIdLabel}: <code className="tabular">{submitted.externalId}</code>
              {submitted.submittedAt ? ` · ${formatDate(submitted.submittedAt)}` : null}
            </p>
          ) : null}
        </div>
      ) : null}

      {approval ? <p className="mb-3 text-sm text-muted-foreground">{c.approvedBy(approval.name ?? "–", formatDateTime(approval.at))}</p> : null}

      <dl className="divide-y divide-border/60">
        <Row label={c.platformLabel}>{c.platforms[state.platform]}</Row>
        <Row label={c.objectiveLabel}>{objectiveLabel(state.objective)}</Row>
        <Row label={c.budgetLabel}>
          {formatCurrency(state.dailyBudget, currency)}
          {c.perDay}
        </Row>
        <Row label={c.totalBudgetLabel}>{days ? `${formatCurrency(state.dailyBudget * days, currency)} · ${c.days(days)}` : c.openEnded}</Row>
        {state.adSets.map((set, i) => (
          <Row key={i} label={state.adSets.length > 1 ? `${c.adSetLabel(i + 1)} · ${Math.round(set.budgetShare * 100)}%` : c.sectionAudience}>
            {[set.audience.locations.join(", ") || "–", `${set.audience.ageMin}–${set.audience.ageMax}`, c.genders[set.audience.genders]].join(" · ")}
            {set.audience.interests.length ? <span className="block text-xs font-normal text-muted-foreground">{set.audience.interests.join(", ")}</span> : null}
          </Row>
        ))}
        {state.platform === "META" ? (
          <Row label={c.sectionPlacements}>{state.placements.length ? state.placements.map(placementLabel).join(", ") : "Advantage+"}</Row>
        ) : null}
        <Row label={c.sectionCreatives}>{c.creativesCount(creatives)}</Row>
        {state.platform === "META" ? (
          <Row
            label={
              <>
                {c.reachLabel} <InfoHint>{c.reachHint}</InfoHint>
              </>
            }
          >
            {reach ? c.reachValue(formatCompact(reach.low), formatCompact(reach.high)) : c.reachUnknown}
          </Row>
        ) : null}
        {!submitted ? (
          <Row label={c.modeLabel}>
            {gate.mode === "real" ? (
              <StatusBadge kind="info">{c.modeReal}</StatusBadge>
            ) : (
              <span className="flex flex-col items-start gap-1 sm:items-end">
                <SimulatedBadge platform={state.platform} />
                <span className="text-xs font-normal text-muted-foreground">{gate.reasons.map((r) => c.gateReasons[r] ?? r).join(" · ")}</span>
              </span>
            )}
          </Row>
        ) : null}
      </dl>

      {!submitted ? (
        <div className="mt-4 rounded-2xl bg-muted/60 p-4" aria-live="polite">
          <h3 className="mb-2 text-sm font-semibold">{c.preflightTitle}</h3>
          <ul className="space-y-2">
            {checklist.map((item) => (
              <li key={item.id} className="flex items-start gap-2 text-sm">
                {item.ok ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[color:var(--status-good)]" />
                ) : item.severity === "block" ? (
                  <CircleAlert className="mt-0.5 size-4 shrink-0 text-[color:var(--status-critical)]" />
                ) : (
                  <CircleDashed className="mt-0.5 size-4 shrink-0 text-[color:var(--status-warning)]" />
                )}
                <div className="min-w-0">
                  <span className={cn("font-medium", item.ok && "text-muted-foreground")}>{item.label}</span>
                  {item.detail ? <span className="block text-xs text-muted-foreground">{item.detail}</span> : null}
                  {item.id === "complete" && messages.length ? (
                    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
                      {messages.slice(0, 8).map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-4 space-y-1.5">
        <Label htmlFor="cmp-notes">{c.aiNotesLabel}</Label>
        <Textarea id="cmp-notes" value={state.aiNotes} onChange={(e) => set("aiNotes", e.target.value)} placeholder={c.aiNotesEmpty} rows={4} maxLength={4000} disabled={disabled} />
      </div>
    </Block>
  );
}
