"use client";

import { Loader2, Sparkles, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { InfoHint } from "@/components/dashboard/info-hint";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/format";
import { AD_PLATFORMS, OBJECTIVES, type AdPlatformKey, type Objective } from "@/features/campaigns/lib";
import { briefDays, dailyFromTotal } from "@/features/campaigns/brief";
import { c } from "@/features/campaigns/strings";
import { Block } from "./block";

export type BriefFields = { offer: string; audienceNotes: string; objective: Objective | null };

type Props = {
  brief: BriefFields;
  onBrief: (next: BriefFields) => void;
  platform: AdPlatformKey;
  onPlatform: (p: AdPlatformKey) => void;
  totalBudget: number | null;
  onTotalBudget: (v: number | null) => void;
  startDate: string;
  endDate: string;
  onDates: (start: string, end: string) => void;
  today: string;
  currency: string;
  disabled: boolean;
  /** Platform is fixed once the draft is submitted; hide the AI buttons for viewers. */
  canAi: boolean;
  pending: "full" | "fill" | null;
  onFull: () => void;
  onFill: () => void;
};

/** Brief → full draft. Also holds the platform choice, which drives the rest of the builder. */
export function BriefPanel(p: Props) {
  const days = briefDays({ startDate: p.startDate, endDate: p.endDate });
  const perDay = p.totalBudget ? dailyFromTotal(p.totalBudget, days, p.currency) : 0;
  return (
    <Block id="step-brief" index="00" title={c.briefTitle} actions={<InfoHint>{c.briefHint}</InfoHint>}>
      <p className="mb-4 text-sm text-muted-foreground">{c.briefDesc}</p>
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{c.platformLabel}</legend>
          <div
            role="radiogroup"
            className="flex flex-wrap gap-1 rounded-[1.25rem] bg-muted p-1 sm:inline-flex sm:rounded-full"
          >
            {AD_PLATFORMS.map((pl) => (
              <button
                key={pl}
                type="button"
                role="radio"
                aria-checked={p.platform === pl}
                disabled={p.disabled}
                onClick={() => p.onPlatform(pl)}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-sm font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                  p.platform === pl && "bg-card text-foreground shadow-(--card-shadow)",
                )}
              >
                {c.platforms[pl]}
              </button>
            ))}
          </div>
          {p.platform !== "META" ? (
            <p className="mt-2 text-xs text-muted-foreground">{c.platformSimNote}</p>
          ) : null}
        </fieldset>

        {p.canAi ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="brief-offer">{c.offerLabel}</Label>
              <Textarea
                id="brief-offer"
                value={p.brief.offer}
                onChange={(e) => p.onBrief({ ...p.brief, offer: e.target.value })}
                placeholder={c.offerPlaceholder}
                maxLength={1000}
                rows={2}
                disabled={p.disabled}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="brief-audience">{c.audienceNotesLabel}</Label>
                <Input
                  id="brief-audience"
                  value={p.brief.audienceNotes}
                  onChange={(e) => p.onBrief({ ...p.brief, audienceNotes: e.target.value })}
                  placeholder={c.audienceNotesPlaceholder}
                  maxLength={500}
                  disabled={p.disabled}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="brief-objective">{c.objectiveLabel}</Label>
                <Select
                  value={p.brief.objective ?? "AUTO"}
                  onValueChange={(v) =>
                    p.onBrief({ ...p.brief, objective: v === "AUTO" ? null : (v as Objective) })
                  }
                  disabled={p.disabled}
                >
                  <SelectTrigger id="brief-objective" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="AUTO">{c.objectiveAuto}</SelectItem>
                    {OBJECTIVES.map((o) => (
                      <SelectItem key={o} value={o}>
                        {c.objectives[o]!.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="brief-total">
                  {c.totalBudgetInput}{" "}
                  <span className="text-xs font-normal text-muted-foreground">({p.currency})</span>
                </Label>
                <Input
                  id="brief-total"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={p.currency === "IDR" ? 10_000 : 1}
                  value={p.totalBudget ?? ""}
                  onChange={(e) => p.onTotalBudget(e.target.value === "" ? null : Number(e.target.value))}
                  disabled={p.disabled}
                />
                {perDay > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {c.adSetPerDay(formatCurrency(perDay, p.currency))}
                  </p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="brief-start">{c.startLabel}</Label>
                <Input
                  id="brief-start"
                  type="date"
                  min={p.today}
                  value={p.startDate}
                  onChange={(e) => p.onDates(e.target.value, p.endDate)}
                  disabled={p.disabled}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="brief-end">{c.endLabel}</Label>
                <Input
                  id="brief-end"
                  type="date"
                  min={p.startDate || p.today}
                  value={p.endDate}
                  onChange={(e) => p.onDates(p.startDate, e.target.value)}
                  disabled={p.disabled}
                />
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={p.onFill}
                disabled={p.disabled || p.pending !== null}
              >
                {p.pending === "fill" ? <Loader2 className="animate-spin" /> : <Wand2 />}
                {p.pending === "fill" ? c.aiFilling : c.aiFillEmpty}
              </Button>
              <Button type="button" size="sm" onClick={p.onFull} disabled={p.disabled || p.pending !== null}>
                {p.pending === "full" ? <Loader2 className="animate-spin" /> : <Sparkles />}
                {p.pending === "full" ? c.aiFullPending : c.aiFull}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Block>
  );
}
