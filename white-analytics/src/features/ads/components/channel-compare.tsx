import Link from "next/link";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CHANNEL_LABEL, parseChannel } from "@/features/ads/channels";
import { resultTypeLabel, s } from "@/features/ads/strings";
import type { AdPlatform } from "@/features/ads/channels";
import type { ChannelCompareRow, ChannelTotals } from "@/lib/metrics/ads-channels";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import { t } from "@/i18n/id";

/**
 * "Semua" tab: one row per channel (spend, results, CPR, ROAS, spend share)
 * plus a total row. The channel name opens that channel's tab.
 */
export function ChannelCompareCard({
  rows,
  total,
  currency,
  hrefFor,
}: {
  rows: ChannelCompareRow[];
  total: ChannelTotals;
  currency: string;
  hrefFor: (channel: AdPlatform) => string;
}) {
  const money = (v: number | null) => (v == null ? "–" : formatCurrency(v, currency));
  const roas = (v: number | null) => (v == null ? "–" : `${formatNumber(v, 2)}×`);
  return (
    <Card>
      <div className="px-(--card-spacing)">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{s.compareChannel}</TableHead>
              <TableHead className="text-right">{t.ads.spend}</TableHead>
              <TableHead className="text-right">{t.ads.results}</TableHead>
              <TableHead className="text-right">{t.ads.cpr}</TableHead>
              <TableHead className="text-right">{t.ads.roas}</TableHead>
              <TableHead className="min-w-36">{s.compareShare}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const platform = parseChannel(r.platform);
              const label = platform ? CHANNEL_LABEL[platform] : r.platform;
              return (
                <TableRow key={r.platform}>
                  <TableCell className="font-medium">
                    {platform ? (
                      <Link href={hrefFor(platform)} scroll={false} className="hover:underline">
                        {label}
                      </Link>
                    ) : (
                      label
                    )}
                  </TableCell>
                  <TableCell className="tabular text-right">
                    {r.spend > 0 ? formatCurrency(r.spend, currency, { compact: true }) : s.compareNoSpend}
                  </TableCell>
                  <TableCell className="tabular text-right">
                    {formatNumber(r.results)}
                    {r.results > 0 && r.resultType ? (
                      <span className="block text-xs text-muted-foreground">
                        {resultTypeLabel(r.resultType)}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="tabular text-right">{money(r.cpr)}</TableCell>
                  <TableCell className="tabular text-right">{roas(r.roas)}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <div
                          className="h-full rounded-full bg-brand"
                          style={{ width: `${Math.min(100, r.share)}%` }}
                        />
                      </div>
                      <span className="tabular text-xs">{formatPercent(r.share, 1)}</span>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell>{s.compareTotal}</TableCell>
              <TableCell className="tabular text-right">
                {formatCurrency(total.spend, currency, { compact: true })}
              </TableCell>
              <TableCell className="tabular text-right">{formatNumber(total.results)}</TableCell>
              <TableCell className="tabular text-right">{money(total.cpr)}</TableCell>
              <TableCell className="tabular text-right">{roas(total.roas)}</TableCell>
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </Card>
  );
}
