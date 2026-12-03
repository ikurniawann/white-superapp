/**
 * Writer picker for the non-Meta platforms. Google Ads, TikTok Ads and Shopee
 * Ads have no real write adapter yet, so every submission there is a
 * simulation (labelled "Simulasi" in the UI) and the CSV export is the way to
 * get the campaign into the platform. Meta goes through `../submit.ts`.
 */
import type { AdPlatformKey } from "../lib";
import { mockPlatformWriter } from "./mock";
import type { BuilderGate, CampaignWriter } from "./types";

export const SIMULATION_ONLY_REASON = "PLATFORM_NO_WRITER";

/** Gate for a platform without a real writer. */
export const platformGate = (): BuilderGate => ({ mode: "simulation", reasons: [SIMULATION_ONLY_REASON] });

export function pickPlatformWriter(platform: Exclude<AdPlatformKey, "META">): CampaignWriter {
  return mockPlatformWriter(platform);
}

export { exportCampaignCsv } from "./csv";
export { toPlatformDraft } from "./draft";
export * from "./types";
