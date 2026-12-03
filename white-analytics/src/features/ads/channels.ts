/**
 * Ads channels (Meta, Google Ads, TikTok Ads, Shopee Ads) as the dashboard
 * names them: URL param, short label, and the metric labels that change per
 * channel (Shopee and TikTok GMV Max report GMV, not purchase value). Pure,
 * safe to import from server and client modules.
 */
import { AD_PLATFORMS, type AdPlatform } from "@/lib/providers/ads-platform/types";

export { AD_PLATFORMS, type AdPlatform };

/** Short channel name for tabs, tables and chips. */
export const CHANNEL_LABEL: Record<AdPlatform, string> = {
  META: "Meta",
  GOOGLE: "Google",
  TIKTOK: "TikTok",
  SHOPEE: "Shopee",
};

/** `?channel=` value per platform (lowercase). */
export function channelParam(platform: AdPlatform): string {
  return platform.toLowerCase();
}

/** Reads `?channel=`; anything unknown (or "all") means every channel. */
export function parseChannel(raw: string | string[] | undefined | null): AdPlatform | null {
  const v = (Array.isArray(raw) ? raw[0] : raw)?.trim().toUpperCase();
  return AD_PLATFORMS.find((p) => p === v) ?? null;
}

/** Campaign objective TikTok GMV Max campaigns are stored under (see sync-map-neutral). */
export const GMV_MAX_OBJECTIVE = "GMV_MAX";

export type ChannelMetricLabels = {
  results: string;
  cpr: string;
  value: string;
  roas: string;
};

const DEFAULT_LABELS: ChannelMetricLabels = {
  results: "Hasil",
  cpr: "Biaya / hasil",
  value: "Nilai konversi",
  roas: "ROAS",
};

/**
 * Metric labels for one channel tab. Shopee always sells through orders and
 * reports GMV; TikTok does the same when GMV Max carries the value.
 * `null` (all channels) keeps the neutral labels.
 */
export function channelMetricLabels(
  platform: AdPlatform | null,
  opts: { gmvMax?: boolean } = {},
): ChannelMetricLabels {
  if (platform === "SHOPEE")
    return { results: "Pesanan", cpr: "Biaya / pesanan", value: "GMV", roas: "ROAS (GMV)" };
  if (platform === "TIKTOK" && opts.gmvMax) return { ...DEFAULT_LABELS, value: "GMV", roas: "ROAS (GMV)" };
  if (platform === "META") return { ...DEFAULT_LABELS, value: "Nilai pembelian" };
  return DEFAULT_LABELS;
}

/**
 * `AdAlert.campaignId` of an account-level alert. Meta keeps "" (as before
 * multi-channel); other channels get `account:<PLATFORM>` because the alert
 * unique key (client, rule, campaign, day) has no platform column.
 */
export function accountAlertCampaignId(platform: AdPlatform): string {
  return platform === "META" ? "" : `account:${platform}`;
}

/** Platform of an account-level alert id, or null for a campaign id. */
export function accountAlertPlatform(campaignId: string): AdPlatform | null {
  if (campaignId === "") return "META";
  return campaignId.startsWith("account:") ? parseChannel(campaignId.slice("account:".length)) : null;
}
