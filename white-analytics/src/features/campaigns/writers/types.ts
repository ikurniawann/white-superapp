/**
 * Writer contract for every ad platform the builder targets. Meta has a real
 * writer (`src/lib/providers/meta-ads-writer`, campaign created PAUSED);
 * Google Ads, TikTok Ads and Shopee Ads only have the simulation writer and a
 * CSV export for bulk upload until API write access exists. Plain,
 * serialisable shapes: the caller maps a `CampaignDraft` row into
 * `PlatformWriterDraft`; writers never touch the database.
 */
import type { AdPlatformKey, Audience, Objective } from "../lib";

export type PlatformWriterCreative = {
  headline: string;
  primaryText: string;
  cta: string;
  mediaUrl: string | null;
  /** Destination URL with UTM, or "" when none. */
  linkUrl: string;
};

export type PlatformWriterAdSet = {
  name: string;
  audience: Audience;
  /** Major units of `currency`. */
  dailyBudget: number;
  creatives: PlatformWriterCreative[];
};

export type PlatformWriterDraft = {
  id: string;
  platform: AdPlatformKey;
  name: string;
  objective: Objective;
  /** Campaign daily budget = sum of the ad set budgets. */
  dailyBudget: number;
  currency: string;
  /** `YYYY-MM-DD` */
  startDate: string;
  endDate: string | null;
  /** Meta placement keys; ignored by other platforms. */
  placements: string[];
  adSets: PlatformWriterAdSet[];
};

export type PlatformWriteResult = {
  /** Platform campaign id, or `sim_…` for a simulation. */
  externalId: string;
  simulated: boolean;
  adSetIds: string[];
  adIds: string[];
};

export interface CampaignWriter {
  readonly platform: AdPlatformKey;
  readonly mode: "real" | "simulation";
  createCampaign(
    draft: PlatformWriterDraft,
    ctx: { adAccountExternalId: string },
  ): Promise<PlatformWriteResult>;
}

/** Why a submission is simulated. Meta reasons come from the Meta writer gate. */
export type BuilderGate = { mode: "real" | "simulation"; reasons: string[] };
