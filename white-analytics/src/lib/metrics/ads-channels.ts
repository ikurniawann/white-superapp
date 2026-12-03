/**
 * Channel comparison for the ads dashboard (Meta, Google Ads, TikTok Ads,
 * Shopee Ads). Pure and tested in tests/ads-channel-compare.test.ts. Import
 * directly from `@/lib/metrics/ads-channels`.
 *
 * Same rules as the account KPIs (`kpisWithConversion`):
 * - spend counts every row;
 * - results, CPR, value and ROAS only count conversion rows, so awareness
 *   campaigns (reach, impressions …) never mix units;
 * - CPR = conversion spend ÷ results; ROAS = value ÷ conversion spend;
 * - share = channel spend ÷ total spend × 100.
 */

export const DEFAULT_CHANNEL_NON_CONVERSION: ReadonlySet<string> = new Set([
  "reach",
  "impressions",
  "video_view",
  "thruplay",
]);

export type ChannelInsight = {
  platform: string;
  spend: number;
  results: number;
  resultType: string | null;
  purchaseValue: number | null;
};

export type ChannelTotals = {
  spend: number;
  /** conversion results only */
  results: number;
  /** null when there are no conversion results */
  cpr: number | null;
  /** attributed revenue (purchase value, conversion value or GMV); null when none reported */
  value: number | null;
  roas: number | null;
  /** percent of total spend, 0–100 */
  share: number;
};

export type ChannelCompareRow = ChannelTotals & {
  platform: string;
  /** what most of the results count (purchase, order, conversion …) */
  resultType: string | null;
};

export type ChannelComparison = { rows: ChannelCompareRow[]; total: ChannelTotals };

type Acc = {
  spend: number;
  convSpend: number;
  results: number;
  value: number;
  hasValue: boolean;
  types: Map<string, number>;
};

const emptyAcc = (): Acc => ({
  spend: 0,
  convSpend: 0,
  results: 0,
  value: 0,
  hasValue: false,
  types: new Map(),
});

function totals(a: Acc, grandSpend: number): ChannelTotals {
  return {
    spend: a.spend,
    results: a.results,
    cpr: a.results > 0 ? a.convSpend / a.results : null,
    value: a.hasValue ? a.value : null,
    roas: a.hasValue && a.convSpend > 0 ? a.value / a.convSpend : null,
    share: grandSpend > 0 ? (a.spend / grandSpend) * 100 : 0,
  };
}

function dominant(types: Map<string, number>): string | null {
  let best: string | null = null;
  let max = -1;
  for (const [k, v] of types) {
    if (v > max) {
      max = v;
      best = k;
    }
  }
  return best;
}

/**
 * One row per channel, biggest spend first (ties keep `order`). Channels listed
 * in `include` appear even without rows, so a connected channel that spent
 * nothing still shows up as zero.
 */
export function compareChannels(
  rows: readonly ChannelInsight[],
  opts: { nonConversion?: ReadonlySet<string>; include?: readonly string[]; order?: readonly string[] } = {},
): ChannelComparison {
  const nonConv = opts.nonConversion ?? DEFAULT_CHANNEL_NON_CONVERSION;
  const by = new Map<string, Acc>();
  for (const p of opts.include ?? []) by.set(p, emptyAcc());
  const all = emptyAcc();
  for (const r of rows) {
    const acc = by.get(r.platform) ?? emptyAcc();
    by.set(r.platform, acc);
    const conversion = !nonConv.has(r.resultType ?? "");
    for (const a of [acc, all]) {
      a.spend += r.spend;
      if (!conversion) continue;
      a.convSpend += r.spend;
      a.results += r.results;
      if (r.purchaseValue != null) {
        a.value += r.purchaseValue;
        a.hasValue = true;
      }
      if (r.resultType) a.types.set(r.resultType, (a.types.get(r.resultType) ?? 0) + r.results);
    }
  }
  const order = opts.order ?? [];
  const rank = (p: string) => (order.includes(p) ? order.indexOf(p) : order.length);
  const out = [...by.entries()]
    .map(([platform, a]) => ({ platform, resultType: dominant(a.types), ...totals(a, all.spend) }))
    .sort((x, y) => y.spend - x.spend || rank(x.platform) - rank(y.platform));
  return { rows: out, total: totals(all, all.spend) };
}
