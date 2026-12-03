"use client";

import { ChartCard } from "@/components/dashboard/chart-card";
import { TimeSeriesChart } from "@/components/dashboard/charts/time-series-chart";
import { formatNumber } from "@/lib/format";
import { aa } from "@/features/ads-automation/strings";

/** Audit score per day (last audit of the day), y locked to 0–100. */
export function AuditScoreChart({ trend }: { trend: { date: string; score: number }[] }) {
  return (
    <ChartCard title={aa.audit.trend} description={aa.audit.trendHint} className="h-full">
      <TimeSeriesChart
        data={trend}
        series={[{ key: "score", label: aa.audit.score, type: "line", format: (v) => formatNumber(v) }]}
        yDomain={[0, 100]}
        yFormat={(v) => formatNumber(v)}
        height={200}
        summary={trend.length ? `${aa.audit.score}: ${trend.map((p) => p.score).join(", ")}` : undefined}
      />
    </ChartCard>
  );
}
