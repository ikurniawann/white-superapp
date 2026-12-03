import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardCheck, Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, Section } from "@/components/dashboard/page-header";
import { KpiGrid, KpiTile } from "@/components/dashboard/kpi-tile";
import { StatStrip } from "@/components/dashboard/stat-strip";
import { DemoBanner } from "@/components/dashboard/banners";
import { EmptyState } from "@/components/dashboard/empty-state";
import { CampaignFilter } from "@/features/ads/components/campaign-filter";
import { CsvImportDialog } from "@/features/ads/components/csv-import-dialog";
import { SyncButton } from "@/features/ads/components/sync-button";
import { CampaignShareCard, ResultsDailyCard, SpendDailyCard } from "@/features/ads/components/ads-charts";
import { DemographicsCard } from "@/features/ads/components/demographics-card";
import { CampaignBreakdown } from "@/features/ads/components/campaign-breakdown";
import { TopAds } from "@/features/ads/components/top-ads";
import { AdsDrillSheet } from "@/features/ads/components/ads-drill";
import { DrillBreadcrumb } from "@/features/erp/shared/drill";
import { PERIOD_KEYS, pickQuery, withQuery } from "@/lib/drill-query";
import { getAdAccounts, getAdsDashboard } from "@/features/ads/queries";
import { ChannelTabs } from "@/features/ads/components/channel-tabs";
import { ChannelCompareCard } from "@/features/ads/components/channel-compare";
import { CHANNEL_LABEL, channelMetricLabels, channelParam, parseChannel, type AdPlatform } from "@/features/ads/channels";
import { AlertsPanel } from "@/features/ads-automation/components/alerts-panel";
import { getAlertsPanel, getAuditSummary } from "@/features/ads-automation/queries";
import { aa } from "@/features/ads-automation/strings";
import { resultTypeLabel, s } from "@/features/ads/strings";
import { requireClientAccess } from "@/lib/rbac";
import { getRange } from "@/lib/range-params";
import {
  formatCompact,
  formatCurrency,
  formatDateRange,
  formatNumber,
  formatPercent,
  formatRelative,
} from "@/lib/format";
import { t } from "@/i18n/id";
import { withClientMode } from "@/lib/client-mode";
import { c as campaignStrings } from "@/features/campaigns/strings";

export async function generateMetadata(props: PageProps<"/clients/[slug]/ads">): Promise<Metadata> {
  const { slug } = await props.params;
  const { client } = await requireClientAccess(slug);
  return { title: `${client.name} · ${t.ads.title}` };
}

async function AdsPageInner(props: PageProps<"/clients/[slug]/ads">) {
  const [{ slug }, sp] = await Promise.all([props.params, props.searchParams]);
  const { client, canManage } = await requireClientAccess(slug);
  const { range, previous, compare } = getRange(sp);
  const campaignParam = Array.isArray(sp.campaign) ? sp.campaign[0] : sp.campaign;
  const base = `/clients/${slug}`;
  const keep = pickQuery(sp, [...PERIOD_KEYS, "campaign", "channel"]);
  // ?channel= only counts when the client has an account on that channel
  const requested = parseChannel(sp.channel);
  const accounts = await getAdAccounts(client.id);
  const channel = requested && accounts.some((a) => a.platform === requested) ? requested : null;
  // switching channel drops the campaign filter (campaigns belong to one channel)
  const channelHref = (c: AdPlatform | null) =>
    withQuery(`${base}/ads`, pickQuery(sp, [...PERIOD_KEYS]), { channel: c ? channelParam(c) : null });
  const section = (hash: string, extra: Record<string, string | null> = {}) => withQuery(`${base}/ads`, keep, extra, hash);
  const breakdownHref = section("breakdown", { sort: null });
  const cheapestHref = section("breakdown", { sort: "cpr" });
  const sort = sp.sort === "cpr" ? "cpr" : "spend";

  const [data, alerts, audit] = await Promise.all([
    getAdsDashboard(client.id, range, previous, campaignParam, channel),
    getAlertsPanel(client.id, channel),
    getAuditSummary(client.id),
  ]);
  const { kpis, deltas } = data;
  const activeCampaign = data.campaignOptions.find((c) => c.id === campaignParam);
  const labels = channelMetricLabels(data.channel, { gmvMax: data.gmvMax });
  const multiChannel = data.channels.length > 1;
  const showDemographics = data.channel == null || data.channel === "META";
  const noReach = kpis.reach === 0 && kpis.impressions > 0;
  const title = data.channel ? `${CHANNEL_LABEL[data.channel]} Ads` : multiChannel ? s.titleAll : t.ads.title;
  const subtitle = data.channel
    ? s.subtitleByChannel[data.channel]
    : multiChannel
      ? s.subtitleAll
      : data.channels[0]
        ? s.subtitleByChannel[data.channels[0].platform]
        : t.ads.subtitle;

  const d = (x: { pct: number | null; abs: number; direction: "up" | "down" | "flat" }) =>
    compare && !data.isDemo ? x : null;

  return (
    <>
      <PageHeader
        eyebrow={t.nav.ads}
        title={title}
        description={`${subtitle} · ${formatDateRange(range.from, range.to)}`}
        actions={
          <>
            <Button asChild size="sm" variant="outline">
              <Link href={`${base}/ads/audit`}>
                <ClipboardCheck /> {audit ? aa.audit.badge(audit.score, audit.open) : aa.audit.openAudit}
              </Link>
            </Button>
            {canManage ? (
              <>
                <CsvImportDialog clientId={client.id} />
                <SyncButton clientId={client.id} />
                <Button asChild size="sm"><Link href={`${base}/ads/campaigns`}><Megaphone /> {campaignStrings.openBuilder}</Link></Button>
              </>
            ) : null}
          </>
        }
      />

      {data.isDemo && data.account ? (
        <DemoBanner
          message={data.channel === "META" || (!data.channel && !multiChannel) ? t.ads.demoBanner : s.demoBannerAll}
          settingsHref={`${base}/settings`}
        />
      ) : null}

      {!data.account ? (
        <EmptyState
          icon={<Megaphone className="size-5" />}
          title={t.ads.noAccount}
          description={t.ads.noAccountDesc}
          action={
            <Button asChild size="sm">
              <Link href={`${base}/settings`}>{t.common.connect}</Link>
            </Button>
          }
        />
      ) : (
        <>
          <AdsDrillSheet slug={slug} currency={client.currency} matrix={data.demographics.matrix} />
          {activeCampaign ? (
            <DrillBreadcrumb
              items={[
                { label: s.allCampaignsCrumb, href: withQuery(`${base}/ads`, pickQuery(sp, [...PERIOD_KEYS, "channel"])) },
                { label: activeCampaign.name },
              ]}
            />
          ) : null}
          <ChannelTabs
            channels={data.channels.map((c) => c.platform)}
            current={data.channel}
            hrefFor={channelHref}
            settingsHref={`${base}/settings`}
            canManage={canManage}
          />
          <AlertsPanel slug={slug} canManage={canManage} data={alerts} />
          {/* Baris filter (satu baris, di bawah header, di atas KPI) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CampaignFilter options={data.campaignOptions} />
            <p className="text-xs text-muted-foreground">
              {data.account.name}
              {data.account.lastSyncedAt
                ? ` · ${t.common.lastSynced} ${formatRelative(data.account.lastSyncedAt)}`
                : ` · ${t.common.neverSynced}`}
            </p>
          </div>

          <KpiGrid>
            <KpiTile
              label={t.ads.spend}
              value={formatCurrency(kpis.spend, client.currency, { compact: true })}
              delta={d(deltas.spend)}
              spark={data.spendSpark}
              href={breakdownHref}
            />
            <KpiTile
              label={labels.results}
              value={formatNumber(kpis.results)}
              delta={d(deltas.results)}
              spark={data.resultsSpark}
              caption={
                kpis.results > 0 && data.dominantResultType
                  ? resultTypeLabel(data.dominantResultType)
                  : s.noConversionResults
              }
              hint={s.resultsHint}
              href={breakdownHref}
            />
            <KpiTile
              label={labels.cpr}
              value={kpis.results > 0 ? formatCurrency(kpis.cpr, client.currency) : "–"}
              delta={kpis.results > 0 ? d(deltas.cpr) : null}
              lowerIsBetter
              hint={s.cprHint}
              href={cheapestHref}
            />
            <KpiTile
              label={t.ads.ctr}
              value={formatPercent(kpis.ctr)}
              delta={d(deltas.ctr)}
              hint={s.ctrHint}
              href={section("top-ads")}
            />
          </KpiGrid>

          <StatStrip
            items={[
              {
                label: t.ads.impressions,
                value: formatCompact(kpis.impressions),
                delta: d(deltas.impressions),
                href: breakdownHref,
              },
              {
                label: t.ads.reach,
                value: noReach ? "–" : formatCompact(kpis.reach),
                delta: noReach ? null : d(deltas.reach),
                hint: s.reachHint,
                href: breakdownHref,
              },
              { label: t.ads.linkClicks, value: formatCompact(kpis.linkClicks), delta: d(deltas.linkClicks), href: breakdownHref },
              {
                label: t.ads.cpc,
                value: kpis.linkClicks > 0 ? formatCurrency(kpis.cpc, client.currency) : "–",
                delta: kpis.linkClicks > 0 ? d(deltas.cpc) : null,
                lowerIsBetter: true,
                hint: s.cpcHint,
                href: breakdownHref,
              },
              {
                label: t.ads.cpm,
                value: kpis.impressions > 0 ? formatCurrency(kpis.cpm, client.currency) : "–",
                delta: kpis.impressions > 0 ? d(deltas.cpm) : null,
                lowerIsBetter: true,
                hint: s.cpmHint,
                href: breakdownHref,
              },
              {
                label: t.ads.frequency,
                value: noReach ? "–" : formatNumber(kpis.frequency, 1),
                delta: noReach ? null : d(deltas.frequency),
                lowerIsBetter: true,
                hint: s.frequencyHint,
                href: breakdownHref,
              },
              ...(data.value != null
                ? [
                    {
                      label: labels.value,
                      value: formatCurrency(data.value, client.currency, { compact: true }),
                      hint: labels.value === "GMV" ? s.gmvHint : s.valueHint,
                      href: breakdownHref,
                    },
                  ]
                : []),
              ...(kpis.roas != null
                ? [
                    {
                      label: labels.roas,
                      value: `${formatNumber(kpis.roas, 2)}×`,
                      delta: deltas.roas ? d(deltas.roas) : null,
                      hint: s.roasHint,
                      href: breakdownHref,
                    },
                  ]
                : []),
            ]}
          />

          {data.comparison ? (
            <Section title={s.compareTitle} description={s.compareDesc}>
              <ChannelCompareCard
                rows={data.comparison.rows}
                total={data.comparison.total}
                currency={client.currency}
                hrefFor={(c) => channelHref(c)}
              />
            </Section>
          ) : null}

          {/* Dua small multiples terpisah — bukan dual axis */}
          <div className="grid gap-(--gap) lg:grid-cols-2">
            <SpendDailyCard daily={data.daily} currency={client.currency} compare={compare} />
            <ResultsDailyCard daily={data.daily} />
          </div>

          <div className={showDemographics ? "grid gap-(--gap) lg:grid-cols-2" : "grid gap-(--gap)"}>
            <CampaignShareCard items={data.campaignShare} currency={client.currency} />
            {showDemographics ? (
              <DemographicsCard
                byAge={data.demographics.byAge}
                byGender={data.demographics.byGender}
                matrix={data.demographics.matrix}
                currency={client.currency}
                hasData={data.demographics.hasData}
              />
            ) : null}
          </div>

          <div id="breakdown" className="scroll-mt-24">
            <Section title={t.ads.breakdown} description={t.ads.breakdownDesc}>
              <CampaignBreakdown key={sort} campaigns={data.breakdown} currency={client.currency} initialSort={sort} />
            </Section>
          </div>

          <div id="top-ads" className="scroll-mt-24">
            <Section title={t.ads.topAds} description={t.ads.topAdsDesc}>
              <TopAds ads={data.topAds} currency={client.currency} />
            </Section>
          </div>
        </>
      )}
    </>
  );
}

/** Klien demo dirender dalam mode demo: adapter mock + DemoBanner walau kredensial asli terpasang. */
export default async function AdsPage(props: Parameters<typeof AdsPageInner>[0]) {
  const { slug } = await props.params;
  return withClientMode({ slug }, () => AdsPageInner(props));
}
