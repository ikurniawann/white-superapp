import Link from "next/link";
import { ArrowUpRight, ShieldCheck, Siren } from "lucide-react";
import { Card } from "@/components/ui/card";
import { InfoHint } from "@/components/dashboard/info-hint";
import { StatusBadge, type StatusKind } from "@/components/dashboard/status-badge";
import type { AttentionReason } from "@/lib/metrics/attention";
import type { AttentionRow } from "@/features/ads-automation/auto-insight-queries";
import { ai } from "@/features/ads-automation/auto-insight-strings";

function reasonView(r: AttentionReason): { label: string; kind: StatusKind; path: string } {
  if (r.kind === "audit")
    return {
      label: ai.attention.audit(r.score),
      kind: r.score < 60 ? "critical" : "warning",
      path: "ads/audit",
    };
  if (r.kind === "alerts") return { label: ai.attention.alerts(r.count), kind: "critical", path: "ads" };
  const path = r.metric === "results" ? "ads" : r.metric === "clicks" ? "seo" : "social";
  return { label: ai.attention.dropLabel(ai.attention.drop[r.metric], r.dropPct), kind: "warning", path };
}

/** Portfolio: top clients by attention score (pure ranking in lib/metrics/attention). */
export function AttentionList({ rows }: { rows: AttentionRow[] }) {
  return (
    <Card className="gap-0 py-0">
      <div className="flex items-center gap-2 px-6 pt-5">
        <Siren className="size-4 text-muted-foreground" />
        <h2 className="text-[15px] font-semibold tracking-[-0.015em]">{ai.attention.title}</h2>
        <InfoHint>{ai.attention.hint}</InfoHint>
      </div>
      <div className="px-6 pt-2 pb-5">
        {rows.length === 0 ? (
          <div className="flex items-center gap-3 py-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand/8 text-brand ring-1 ring-brand/20">
              <ShieldCheck className="size-4" />
            </span>
            <div>
              <p className="text-sm font-medium">{ai.attention.empty}</p>
              <p className="text-xs text-muted-foreground">{ai.attention.emptyDesc}</p>
            </div>
          </div>
        ) : (
          <ol className="divide-y">
            {rows.map((row, i) => (
              <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                <span className="label-mono w-5 text-muted-foreground tabular">{i + 1}</span>
                <Link
                  href={`/clients/${row.slug}`}
                  className="min-w-0 flex-1 truncate text-sm font-medium hover:underline"
                >
                  {row.name}
                </Link>
                <span className="flex flex-wrap items-center gap-1.5">
                  {row.reasons.slice(0, 3).map((r) => {
                    const v = reasonView(r);
                    return (
                      <Link key={`${r.kind}-${v.label}`} href={`/clients/${row.slug}/${v.path}`}>
                        <StatusBadge kind={v.kind}>{v.label}</StatusBadge>
                      </Link>
                    );
                  })}
                </span>
                <Link
                  href={`/clients/${row.slug}`}
                  aria-label={`${ai.attention.open} ${row.name}`}
                  className="group/nudge text-muted-foreground hover:text-foreground"
                >
                  <ArrowUpRight className="nudge size-4" />
                </Link>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Card>
  );
}
