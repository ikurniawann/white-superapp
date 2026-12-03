import { KpiGrid, KpiTile } from "@/components/dashboard/kpi-tile";
import { formatCompact, formatCurrency, formatDate, formatDecimal } from "@/lib/format";
import type { DraftPerformance } from "@/features/campaigns/queries";
import { c } from "@/features/campaigns/strings";
import { Block } from "./block";

/** Actual results of the AdCampaign linked to a submitted draft (linked by the daily sync). */
export function PerformanceCard({ perf, simulated }: { perf: DraftPerformance | null; simulated: boolean }) {
  return (
    <Block
      title={c.performanceTitle}
      actions={
        perf?.firstDate ? (
          <span className="text-xs text-muted-foreground">
            {c.performanceSince(formatDate(perf.firstDate))}
          </span>
        ) : null
      }
    >
      {perf ? (
        <>
          <p className="mb-3 truncate text-sm text-muted-foreground">
            {perf.campaignName} · {perf.status}
          </p>
          <KpiGrid>
            <KpiTile
              label={c.performanceSpend}
              value={formatCurrency(perf.spend, perf.currency, { compact: true })}
              delta={null}
            />
            <KpiTile label={c.performanceResults} value={formatCompact(perf.results)} delta={null} />
            <KpiTile
              label={c.performanceCpr}
              value={perf.results > 0 ? formatCurrency(perf.cpr, perf.currency) : "–"}
              delta={null}
              lowerIsBetter
            />
            <KpiTile
              label={c.performanceRoas}
              value={perf.roas !== null ? `${formatDecimal(perf.roas)}×` : "–"}
              delta={null}
            />
          </KpiGrid>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {simulated ? c.performanceSimulated : c.performanceWaiting}
        </p>
      )}
    </Block>
  );
}
