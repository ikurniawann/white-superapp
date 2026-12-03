"use client";

import { CircleAlert } from "lucide-react";
import { InfoHint } from "@/components/dashboard/info-hint";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { formatCompact, formatCurrency, formatDecimal } from "@/lib/format";
import type { Forecast } from "@/features/campaigns/forecast";
import { c } from "@/features/campaigns/strings";
import { Block } from "./block";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string | null }) {
  return (
    <div className="min-w-0 rounded-2xl bg-muted/60 p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate text-base font-semibold tabular">{value}</div>
      {sub ? <div className="truncate text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

/** Results range for the entered budget, from the client's own 90-day history (`forecast.ts`). */
export function ForecastCard({
  forecast,
  currency,
  openEnded,
}: {
  forecast: Forecast;
  currency: string;
  openEnded: boolean;
}) {
  const f = forecast;
  return (
    <Block
      title={c.forecastTitle}
      actions={
        <div className="flex items-center gap-1.5">
          {f.confidence ? (
            <StatusBadge kind="neutral">{c.forecastConfidence[f.confidence]}</StatusBadge>
          ) : null}
          <InfoHint>{c.forecastHint}</InfoHint>
        </div>
      }
    >
      {f.results ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label={c.forecastResults}
              value={c.forecastRange(formatCompact(f.results.low), formatCompact(f.results.high))}
              sub={c.forecastExpected(formatCompact(f.results.expected))}
            />
            {f.revenue ? (
              <Stat
                label={c.forecastRevenue}
                value={c.forecastRange(
                  formatCurrency(f.revenue.low, currency, { compact: true }),
                  formatCurrency(f.revenue.high, currency, { compact: true }),
                )}
                sub={c.forecastExpected(formatCurrency(f.revenue.expected, currency, { compact: true }))}
              />
            ) : null}
            <Stat
              label={c.forecastCpr}
              value={f.cpr !== null ? formatCurrency(f.cpr, currency) : "–"}
              sub={c.forecastBasis[f.basis]}
            />
            {f.roas !== null ? <Stat label={c.forecastRoas} value={`${formatDecimal(f.roas)}×`} /> : null}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {c.totalBudgetLabel}: {formatCurrency(f.totalBudget, currency)} ·{" "}
            {c.forecastHorizon(f.horizonDays, openEnded)}
          </p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{c.forecastNone}</p>
      )}
      {f.belowMinimum.length ? (
        <p role="alert" className="mt-3 flex items-start gap-1.5 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />{" "}
          {c.forecastBelowMin(formatCurrency(f.minimum, currency), f.belowMinimum)}
        </p>
      ) : null}
    </Block>
  );
}
