"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Megaphone, Search, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TimeSeriesChart } from "@/components/dashboard/charts/time-series-chart";
import { DeltaBadge } from "@/components/dashboard/delta-badge";
import { EmptyState } from "@/components/dashboard/empty-state";
import { InfoHint } from "@/components/dashboard/info-hint";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { cn } from "@/lib/utils";
import {
  formatCompact,
  formatCurrency,
  formatDateRange,
  formatNumber,
  formatPercent,
  formatRelative,
} from "@/lib/format";
import { t } from "@/i18n/id";
import type { Delta } from "@/lib/metrics";
import type { DataQuality, OverviewAds, OverviewSeo, OverviewSocial } from "@/features/overview/queries";
import { PlatformIcon } from "@/features/social/components/platform-icon";
import { withParam } from "@/lib/drill-query";
import { CHANNEL_LABEL, channelParam, parseChannel } from "@/features/ads/channels";
import { s as adsStrings } from "@/features/ads/strings";

/** Module page href with extra params (and an optional hash), keeping the period query. */
function moduleHref(href: string, params: Record<string, string>, hash?: string): string {
  let out = href;
  for (const [k, v] of Object.entries(params)) out = withParam(out, k, v);
  return hash ? `${out}#${hash}` : out;
}

/** Click on a daily point opens that day's drill sheet on the module page. */
function useDayDrillTo(href: string) {
  const router = useRouter();
  return {
    onSelect: (p: { date: string }) => router.push(withParam(href, "drill", `day:${p.date}`)),
    selectLabel: "Lihat rincian hari ini",
  };
}

/**
 * One shape for all three module panels: header · flex-1 body · two-stat footer.
 * Equal heights and aligned baselines across the row — no ragged bottoms.
 */
function ModulePanel({
  icon,
  title,
  meta,
  href,
  children,
  footer,
  index,
  quality,
}: {
  icon: ReactNode;
  title: string;
  meta: string;
  href: string;
  children: ReactNode;
  footer?: ReactNode;
  index: string;
  quality: DataQuality;
}) {
  return (
    <Card className="lift flex min-h-[330px] flex-col gap-0 overflow-hidden py-0 hover:ring-brand/25">
      <div className="flex items-start justify-between gap-3 px-(--card-pad) pt-(--card-pad) pb-3">
        <div className="min-w-0">
          <span className="label-mono text-brand">{index}</span>
          <h3 className="mt-1 flex items-center gap-2 text-[15px] font-semibold tracking-[-0.02em]">
            {icon}
            {title}
          </h3>
          <p className="mt-1 truncate text-xs text-muted-foreground">{meta}</p>
        </div>
        <Button asChild variant="ghost" size="xs" className="group/nudge shrink-0">
          <Link href={href}>
            Buka rincian <ArrowUpRight className="nudge size-3.5" />
          </Link>
        </Button>
      </div>

      <DataQualityLine quality={quality} href={href} />

      <div className="flex flex-1 flex-col justify-center px-(--card-pad) pb-(--card-pad)">{children}</div>

      {footer ? <div className="grid grid-cols-2 divide-x border-t">{footer}</div> : null}
    </Card>
  );
}

const QUALITY_COPY: Record<DataQuality["state"], { label: string; kind: "good" | "warning" | "critical" | "neutral" }> = {
  healthy: { label: "Koneksi sehat", kind: "good" },
  stale: { label: "Data terlambat", kind: "warning" },
  failed: { label: "Sinkronisasi gagal", kind: "critical" },
  demo: { label: "Data demo", kind: "neutral" },
  empty: { label: "Belum ada data", kind: "warning" },
  not_connected: { label: "Belum terhubung", kind: "neutral" },
};

function DataQualityLine({ quality, href }: { quality: DataQuality; href: string }) {
  const copy = QUALITY_COPY[quality.state];
  const range =
    quality.dataFrom && quality.dataTo ? `Data ${formatDateRange(new Date(quality.dataFrom), new Date(quality.dataTo))}` : null;
  return (
    <div className="mx-6 mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
      <StatusBadge kind={copy.kind}>{copy.label}</StatusBadge>
      <span>{quality.lastSyncedAt ? `Sinkron ${formatRelative(quality.lastSyncedAt)}` : "Belum disinkronkan"}</span>
      {range ? <InfoHint>{range}</InfoHint> : null}
      {quality.state === "failed" ? (
        <Link href={href} className="font-medium text-destructive underline-offset-4 hover:underline">
          Sinkronkan ulang
        </Link>
      ) : null}
    </div>
  );
}

function FooterStat({
  label,
  value,
  delta,
  lowerIsBetter,
  href,
}: {
  label: string;
  value: string;
  delta?: Delta | null;
  lowerIsBetter?: boolean;
  href?: string;
}) {
  const body = (
    <>
      <div className="label-mono truncate text-muted-foreground">{label}</div>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <span className="text-[17px] font-bold tracking-[-0.02em] tabular">{value}</span>
        {delta ? <DeltaBadge delta={delta} lowerIsBetter={lowerIsBetter} /> : null}
      </div>
    </>
  );
  return href ? (
    <Link
      href={href}
      className="min-w-0 px-(--card-pad) py-3.5 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {body}
    </Link>
  ) : (
    <div className="min-w-0 px-(--card-pad) py-3.5">{body}</div>
  );
}

function ConnectEmpty({ title, description, href }: { title: string; description: string; href: string }) {
  return (
    <EmptyState
      compact
      state="disconnected"
      title={title}
      description={description}
      action={
        <Button asChild size="sm">
          <Link href={href}>{t.common.connect}</Link>
        </Button>
      }
    />
  );
}

function NoDataEmpty({ href }: { href: string }) {
  return (
    <EmptyState
      compact
      state="zero"
      title="Belum ada data pada periode ini"
      description="Sumber data sudah tersedia, tetapi periode yang dipilih belum memiliki metrik. Coba periode lain atau sinkronkan ulang."
      action={
        <Button asChild size="sm" variant="outline">
          <Link href={href}>Buka modul</Link>
        </Button>
      }
    />
  );
}

export function SocialModuleCard({
  data,
  href,
  settingsHref,
}: {
  data: OverviewSocial;
  href: string;
  settingsHref: string;
}) {
  const max = Math.max(1, ...data.accounts.map((a) => a.followers));
  return (
    <ModulePanel
      index="01 · Social"
      icon={<Share2 className="size-4 text-muted-foreground" />}
      title={t.overview.socialCard}
      meta={data.hasData ? `${formatNumber(data.followers)} followers · ${data.posts} ${t.social.posts.toLowerCase()}` : `${formatNumber(data.followers)} followers terakhir tersedia · belum ada data baru`}
      href={href}
      quality={data.quality}
      footer={
        data.hasData ? (
          <>
            <FooterStat
              label={t.social.engagementRate}
              value={formatPercent(data.engagementRate)}
              delta={data.isDemo ? null : data.engagementRateDelta}
              href={moduleHref(href, { sort: "er" }, "posts")}
            />
            <FooterStat
              label={t.social.reach}
              value={formatCompact(data.reach)}
              delta={data.isDemo ? null : data.reachDelta}
              href={moduleHref(href, { sort: "reach" }, "posts")}
            />
          </>
        ) : undefined
      }
    >
      {!data.hasSource ? (
        <ConnectEmpty title={t.social.noAccount} description={t.social.noAccountDesc} href={settingsHref} />
      ) : !data.hasData ? (
        <NoDataEmpty href={href} />
      ) : (
        <ul className="space-y-2">
          {data.accounts.map((a) => (
            <li key={`${a.platform}-${a.username}`}>
              <Link
                href={moduleHref(href, { platform: a.platform })}
                className="-mx-2 block rounded-lg px-2 py-1 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <PlatformIcon platform={a.platform} className="size-4 shrink-0" />
                    <span className="truncate text-muted-foreground">@{a.username}</span>
                  </span>
                  <span className="shrink-0 font-semibold tabular">{formatCompact(a.followers)}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-muted">
                  <div
                    className="h-1.5 rounded-full"
                    style={{ width: `${(a.followers / max) * 100}%`, background: "var(--chart-1)" }}
                  />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </ModulePanel>
  );
}

export function SeoModuleCard({
  data,
  href,
  settingsHref,
}: {
  data: OverviewSeo;
  href: string;
  settingsHref: string;
}) {
  const drill = useDayDrillTo(href);
  const keywords = href.replace(/\/seo(?=\?|$)/, "/seo/keywords");
  return (
    <ModulePanel
      index="02 · SEO"
      icon={<Search className="size-4 text-muted-foreground" />}
      title={t.overview.seoCard}
      meta={data.hasData ? `${formatNumber(data.clicks)} ${t.seo.clicks.toLowerCase()} · ${formatCompact(data.impressions)} ${t.seo.impressions.toLowerCase()}` : "Belum ada data pada periode ini"}
      href={href}
      quality={data.quality}
      footer={
        data.hasData ? (
          <>
            <FooterStat
              label={t.seo.ctr}
              value={formatPercent(data.ctr)}
              delta={data.isDemo ? null : data.ctrDelta}
              href={moduleHref(keywords, { view: "low_ctr" })}
            />
            <FooterStat
              label={t.seo.position}
              value={formatNumber(data.position, 1)}
              delta={data.isDemo ? null : data.positionDelta}
              lowerIsBetter
              href={moduleHref(keywords, { view: "striking" })}
            />
          </>
        ) : undefined
      }
    >
      {!data.hasSource ? (
        <ConnectEmpty title={t.seo.noProperty} description={t.seo.noPropertyDesc} href={settingsHref} />
      ) : !data.hasData ? (
        <NoDataEmpty href={href} />
      ) : (
        <TimeSeriesChart
          data={data.daily}
          series={[{ key: "clicks", label: t.seo.clicks, type: "area", format: (v) => formatNumber(v) }]}
          height={168}
          {...drill}
        />
      )}
    </ModulePanel>
  );
}

export function AdsModuleCard({
  data,
  href,
  settingsHref,
  currency,
}: {
  data: OverviewAds;
  href: string;
  settingsHref: string;
  currency: string;
}) {
  const drill = useDayDrillTo(href);
  const ctrDelta: Delta | null =
    data.prev.ctr === 0
      ? null
      : {
          abs: data.kpis.ctr - data.prev.ctr,
          pct: ((data.kpis.ctr - data.prev.ctr) / data.prev.ctr) * 100,
          direction: data.kpis.ctr >= data.prev.ctr ? "up" : "down",
        };
  return (
    <ModulePanel
      index="03 · Ads"
      icon={<Megaphone className="size-4 text-muted-foreground" />}
      title={t.overview.adsCard}
      meta={data.hasData ? `${formatCurrency(data.kpis.spend, currency, { compact: true })} · ${formatNumber(data.kpis.results)} ${t.ads.results.toLowerCase()}` : "Belum ada data pada periode ini"}
      href={href}
      quality={data.quality}
      footer={
        data.hasData ? (
          <>
            <FooterStat
              label={t.ads.cpr}
              value={formatCurrency(data.kpis.cpr, currency)}
              delta={data.isDemo ? null : data.cprDelta}
              lowerIsBetter
              href={moduleHref(href, { sort: "cpr" }, "breakdown")}
            />
            <FooterStat
              label={t.ads.ctr}
              value={formatPercent(data.kpis.ctr)}
              delta={data.isDemo ? null : ctrDelta}
              href={moduleHref(href, {}, "top-ads")}
            />
          </>
        ) : undefined
      }
    >
      {!data.hasSource ? (
        <ConnectEmpty title={t.ads.noAccount} description={t.ads.noAccountDesc} href={settingsHref} />
      ) : !data.hasData ? (
        <NoDataEmpty href={href} />
      ) : (
        <>
          <TimeSeriesChart
            data={data.daily}
            series={[
              {
                key: "spend",
                label: t.ads.spend,
                type: "bar",
                color: "var(--chart-2)",
                format: (v) => formatCurrency(v, currency, { compact: true }),
              },
            ]}
            height={168}
            yFormat={(v) => formatCompact(v)}
            {...drill}
          />
          <ChannelShareLine rows={data.byPlatform} href={href} />
        </>
      )}
    </ModulePanel>
  );
}

/** Spend share per ads channel, each linking to that channel's tab. Hidden with one channel. */
function ChannelShareLine({ rows, href }: { rows: OverviewAds["byPlatform"]; href: string }) {
  const shown = rows.filter((r) => r.spend > 0);
  if (shown.length < 2) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground" aria-label={adsStrings.channelShareLabel}>
      {shown.map((r) => {
        const platform = parseChannel(r.platform);
        const label = platform ? CHANNEL_LABEL[platform] : r.platform;
        return (
          <li key={r.platform}>
            {platform ? (
              <Link href={moduleHref(href, { channel: channelParam(platform) })} className="hover:text-foreground">
                {label} <span className="tabular text-foreground">{formatPercent(r.share, 0)}</span>
              </Link>
            ) : (
              <>
                {label} <span className="tabular text-foreground">{formatPercent(r.share, 0)}</span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export { ModulePanel as OverviewModulePanel };
export const moduleCardClass = cn();
