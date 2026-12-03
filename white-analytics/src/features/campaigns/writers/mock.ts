/**
 * Simulation writer for platforms without a real write API yet (Google Ads,
 * TikTok Ads, Shopee Ads). Creates nothing and spends nothing; ids are
 * deterministic per draft (`sim_<platform>_<hash>`). A draft name containing
 * `[fail]` throws, so the error path can be tried from the UI.
 */
import { ProviderError } from "@/lib/action-result";
import type { AdPlatformKey } from "../lib";
import type { CampaignWriter, PlatformWriteResult, PlatformWriterDraft } from "./types";

export const MOCK_PLATFORM_FAIL_MARKER = "[fail]";

function hash36(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).padStart(7, "0");
}

export function mockPlatformCreate(
  draft: PlatformWriterDraft,
  ctx: { adAccountExternalId: string },
): PlatformWriteResult {
  if (draft.name.includes(MOCK_PLATFORM_FAIL_MARKER)) {
    throw new ProviderError(
      "campaign-writer",
      "UNKNOWN",
      "Simulasi gagal (penanda [fail] di nama kampanye).",
      { requiresReconnect: false },
    );
  }
  const base = `sim_${draft.platform.toLowerCase()}_${hash36(`${draft.platform}|${ctx.adAccountExternalId}|${draft.id}`)}`;
  return {
    externalId: base,
    simulated: true,
    adSetIds: draft.adSets.map((_, i) => `${base}_as${i + 1}`),
    adIds: draft.adSets.flatMap((a, i) => a.creatives.map((_, j) => `${base}_as${i + 1}_ad${j + 1}`)),
  };
}

export function mockPlatformWriter(platform: AdPlatformKey): CampaignWriter {
  return {
    platform,
    mode: "simulation",
    async createCampaign(draft, ctx) {
      return mockPlatformCreate(draft, ctx);
    },
  };
}
