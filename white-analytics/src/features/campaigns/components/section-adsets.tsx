"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/format";
import {
  MAX_AD_SETS,
  adSetDailyBudgets,
  addAdSet,
  normalizeShares,
  removeAdSet,
  type AdSetVariant,
} from "@/features/campaigns/adsets";
import { minDailyBudget, type AdPlatformKey } from "@/features/campaigns/lib";
import { c } from "@/features/campaigns/strings";
import { Block, FieldIssues } from "./block";

type Props = {
  adSets: AdSetVariant[];
  onChange: (next: AdSetVariant[]) => void;
  active: number;
  onActive: (i: number) => void;
  dailyBudget: number;
  currency: string;
  platform: AdPlatformKey;
  disabled: boolean;
  issues: (field: string) => string[];
};

/** A/B ad sets: name, budget share, pick which one the audience and creative sections edit. */
export function SectionAdSets({
  adSets,
  onChange,
  active,
  onActive,
  dailyBudget,
  currency,
  platform,
  disabled,
  issues,
}: Props) {
  const budgets = adSetDailyBudgets(dailyBudget, adSets);
  const min = minDailyBudget(currency, platform);
  const patch = (i: number, next: Partial<AdSetVariant>) =>
    onChange(adSets.map((a, j) => (j === i ? { ...a, ...next } : a)));
  const setShare = (i: number, pct: number) => {
    const raw = adSets.map((a, j) => (j === i ? Math.max(0, Math.min(100, pct)) / 100 : a.budgetShare));
    // Re-spread the remainder over the other ad sets so the total stays 100%.
    const rest = 1 - raw[i]!;
    const others = raw.reduce((s, v, j) => (j === i ? s : s + v), 0);
    const next = raw.map((v, j) =>
      j === i ? v : others > 0 ? (v / others) * rest : rest / (raw.length - 1),
    );
    const shares = normalizeShares(next);
    onChange(adSets.map((a, j) => ({ ...a, budgetShare: shares[j]! })));
  };

  return (
    <Block
      id="step-adsets"
      index="02"
      title={c.sectionAdSets}
      actions={
        !disabled && adSets.length < MAX_AD_SETS ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              onChange(addAdSet(adSets, active));
              onActive(adSets.length);
            }}
          >
            <Plus /> {c.adSetAdd}
          </Button>
        ) : null
      }
    >
      <div role="tablist" className="grid gap-2 sm:grid-cols-3">
        {adSets.map((a, i) => {
          const on = i === active;
          const low = budgets[i]! < min;
          return (
            <div
              key={i}
              className={cn("rounded-2xl bg-muted/60 p-3 transition-shadow", on && "ring-2 ring-brand/40")}
              onFocusCapture={() => onActive(i)}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => onActive(i)}
                  className="label-mono text-left font-semibold"
                >
                  {c.adSetLabel(i + 1)}
                </button>
                {!disabled && adSets.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={c.adSetRemove(i + 1)}
                    onClick={() => {
                      onChange(removeAdSet(adSets, i));
                      onActive(Math.max(0, Math.min(active, adSets.length - 2)));
                    }}
                  >
                    <Trash2 />
                  </Button>
                ) : null}
              </div>
              <Input
                aria-label={c.adSetNamePlaceholder}
                placeholder={c.adSetNamePlaceholder}
                value={a.name}
                onChange={(e) => patch(i, { name: e.target.value })}
                maxLength={160}
                disabled={disabled}
                className="mb-2"
              />
              <div className="flex items-center gap-2">
                <Input
                  aria-label={`${c.adSetShare} ${c.adSetLabel(i + 1)}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={100}
                  value={Math.round(a.budgetShare * 100)}
                  onChange={(e) => setShare(i, Number(e.target.value))}
                  disabled={disabled || adSets.length === 1}
                  className="w-20"
                />
                <span className="text-sm text-muted-foreground">%</span>
                <span
                  className={cn(
                    "ml-auto text-xs tabular",
                    low ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {c.adSetPerDay(formatCurrency(budgets[i]!, currency))}
                </span>
              </div>
              <FieldIssues messages={issues(`adset-${i}`)} />
            </div>
          );
        })}
      </div>
      {adSets.length > 1 ? (
        <p className="mt-3 text-xs text-muted-foreground">{c.adSetEditing(active + 1)}</p>
      ) : null}
    </Block>
  );
}
