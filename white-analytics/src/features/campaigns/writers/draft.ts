/** Map draft fields into the writer contract (pure). */
import { adSetDailyBudgets, type AdSetVariant } from "../adsets";
import { filledCreatives, isObjective, type AdPlatformKey } from "../lib";
import { creativeLink } from "../preflight";
import type { PlatformWriterDraft } from "./types";

export type PlatformDraftSource = {
  id: string;
  platform: AdPlatformKey;
  name: string;
  objective: string;
  dailyBudget: number;
  currency: string;
  startDate: string;
  endDate: string | null;
  placements: string[];
  adSets: AdSetVariant[];
  websiteUrl: string | null;
};

export function toPlatformDraft(s: PlatformDraftSource): PlatformWriterDraft {
  const budgets = adSetDailyBudgets(s.dailyBudget, s.adSets);
  return {
    id: s.id,
    platform: s.platform,
    name: s.name,
    objective: isObjective(s.objective) ? s.objective : "OUTCOME_TRAFFIC",
    dailyBudget: s.dailyBudget,
    currency: s.currency,
    startDate: s.startDate,
    endDate: s.endDate,
    placements: s.platform === "META" ? s.placements : [],
    adSets: s.adSets.map((a, i) => ({
      name: a.name,
      audience: a.audience,
      dailyBudget: budgets[i] ?? 0,
      creatives: filledCreatives(a.creatives).map((cr) => ({
        headline: cr.headline,
        primaryText: cr.primaryText,
        cta: cr.cta,
        mediaUrl: cr.mediaUrl,
        linkUrl: s.platform === "SHOPEE" ? (cr.linkUrl ?? "").trim() : creativeLink(cr, s.websiteUrl),
      })),
    })),
  };
}
