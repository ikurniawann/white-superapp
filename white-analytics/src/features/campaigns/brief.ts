/**
 * Full draft from one brief (pure): turn the AI's campaign structure into
 * builder fields. Follows the `mergeSuggestion` rule: what the user already
 * typed is kept, only empty parts are filled. Names follow the client's
 * naming pattern. Tested in tests/campaign-brief.test.ts.
 */
import type { FullCampaignSuggestion } from "@/lib/providers/ai-studio/full-campaign";
import { MAX_AD_SETS, normalizeShares, type AdSetVariant } from "./adsets";
import {
  CREATIVE_SLOTS,
  OBJECTIVE_DEFAULTS,
  emptyCreative,
  mergeSuggestion,
  parsePlacements,
  scheduleDays,
  DEFAULT_AUDIENCE,
  type AdPlatformKey,
  type Objective,
  type Placement,
} from "./lib";
import { buildName } from "./naming";
import { OPEN_ENDED_DAYS } from "./forecast";

export type Brief = {
  offer: string;
  audienceNotes: string;
  /** Total budget for the period (major units). */
  totalBudget: number;
  startDate: string;
  /** "" = open-ended (the budget is spread over 30 days). */
  endDate: string;
  platform: AdPlatformKey;
  /** null = let the AI choose. */
  objective: Objective | null;
};

/** Days the total budget is spread over. */
export const briefDays = (b: Pick<Brief, "startDate" | "endDate">) =>
  scheduleDays(b.startDate, b.endDate || null) ?? OPEN_ENDED_DAYS;

/** Daily budget from a total, rounded to 1.000 for IDR and to whole units otherwise. */
export function dailyFromTotal(total: number, days: number, currency: string): number {
  if (!Number.isFinite(total) || total <= 0 || days <= 0) return 0;
  const step = currency.toUpperCase() === "IDR" ? 1000 : 1;
  return Math.max(step, Math.floor(total / days / step) * step);
}

export type BriefCurrent = { name: string; placements: Placement[]; adSets: AdSetVariant[]; aiNotes: string };

export type BriefResult = {
  name: string;
  objective: Objective;
  dailyBudget: number;
  totalBudget: number;
  startDate: string;
  endDate: string;
  placements: Placement[];
  adSets: AdSetVariant[];
  aiNotes: string;
};

const isUntouched = (a: AdSetVariant) =>
  !a.name.trim() &&
  a.audience.locations.length === 0 &&
  a.audience.interests.length === 0 &&
  a.audience.ageMin === DEFAULT_AUDIENCE.ageMin &&
  a.audience.ageMax === DEFAULT_AUDIENCE.ageMax &&
  a.audience.genders === "ALL" &&
  a.creatives.every((cr) => !cr.headline.trim() && !cr.primaryText.trim() && !cr.mediaUrl);

export function applyFullSuggestion(
  current: BriefCurrent,
  s: FullCampaignSuggestion,
  ctx: { brief: Brief; namingPattern: string | null; currency: string },
): BriefResult {
  const { brief } = ctx;
  const objective: Objective = brief.objective ?? s.objective;
  const days = briefDays(brief);
  const date = brief.startDate;
  const userSplit = current.adSets.length > 1;

  const count = Math.min(MAX_AD_SETS, Math.max(current.adSets.length, s.adSets.length));
  const adSets: AdSetVariant[] = Array.from({ length: count }, (_, i) => {
    const mine = current.adSets[i];
    const theirs = s.adSets[i];
    if (!theirs) return mine!;
    const base = mine ?? {
      name: "",
      audience: { ...DEFAULT_AUDIENCE },
      budgetShare: 0,
      creatives: Array.from({ length: CREATIVE_SLOTS }, emptyCreative),
    };
    const merged = mergeSuggestion(
      { audience: base.audience, placements: [], creatives: base.creatives },
      { audience: theirs.audience, placements: [], creatives: theirs.creatives, notes: "" },
      objective,
    );
    return {
      name:
        base.name.trim() || buildName(ctx.namingPattern, { objective, audience: theirs.audienceLabel, date }),
      audience: merged.audience,
      budgetShare: userSplit && mine ? mine.budgetShare : theirs.budgetShare,
      creatives: merged.creatives,
    };
  });
  const shares = normalizeShares(adSets.map((a) => a.budgetShare));

  const aiPlacements = parsePlacements(s.placements);
  const placements =
    brief.platform !== "META"
      ? []
      : current.placements.length && !(current.adSets.length === 1 && isUntouched(current.adSets[0]!))
        ? current.placements
        : aiPlacements.length
          ? aiPlacements
          : OBJECTIVE_DEFAULTS[objective].placements;

  const campaignAudience = adSets.length > 1 ? "ABTest" : (s.adSets[0]?.audienceLabel ?? "Semua");
  return {
    name:
      current.name.trim() || buildName(ctx.namingPattern, { objective, audience: campaignAudience, date }),
    objective,
    dailyBudget: dailyFromTotal(brief.totalBudget, days, ctx.currency),
    totalBudget: brief.totalBudget,
    startDate: brief.startDate,
    endDate: brief.endDate,
    placements,
    adSets: adSets.map((a, i) => ({ ...a, budgetShare: shares[i]! })),
    aiNotes: s.notes.trim() || current.aiNotes,
  };
}
