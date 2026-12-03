/**
 * Builder form state (plain module: importable from server pages and client
 * components alike). `FormState` is what the builder stores; `BuilderState`
 * is the view the sections edit: the form plus the audience and creatives of
 * the ad set currently selected.
 */
import type { DraftDTO } from "@/features/campaigns/queries";
import type { AdSetVariant } from "@/features/campaigns/adsets";
import {
  CREATIVE_SLOTS,
  DEFAULT_AUDIENCE,
  OBJECTIVE_DEFAULTS,
  emptyCreative,
  isObjective,
  type AdPlatformKey,
  type Audience,
  type Creative,
  type DraftInput,
  type Objective,
  type Placement,
} from "@/features/campaigns/lib";

export type FormState = {
  platform: AdPlatformKey;
  name: string;
  objective: Objective;
  dailyBudget: number;
  /** Total budget from the brief, kept in `budgetPlan`. */
  totalBudget: number | null;
  startDate: string;
  /** "" = open-ended */
  endDate: string;
  adAccountId: string | null;
  placements: Placement[];
  adSets: AdSetVariant[];
  aiNotes: string;
};

export type BuilderState = FormState & { audience: Audience; creatives: Creative[] };

export type SetField = <K extends keyof BuilderState>(key: K, value: BuilderState[K]) => void;

export const newAdSet = (): AdSetVariant => ({
  name: "",
  audience: { ...DEFAULT_AUDIENCE },
  budgetShare: 1,
  creatives: Array.from({ length: CREATIVE_SLOTS }, emptyCreative),
});

export function initialFormState(
  initial: DraftDTO | null,
  opts: { today: string; defaultAdAccountId: string | null; defaultBudget: number; platform?: AdPlatformKey },
): FormState {
  if (initial) {
    return {
      platform: initial.platform,
      name: initial.name,
      objective: isObjective(initial.objective) ? initial.objective : "OUTCOME_TRAFFIC",
      dailyBudget: initial.dailyBudget,
      totalBudget: initial.totalBudget,
      startDate: initial.startDate,
      endDate: initial.endDate ?? "",
      adAccountId: initial.adAccountId,
      placements: initial.placements,
      adSets: initial.adSets,
      aiNotes: initial.aiNotes,
    };
  }
  const platform = opts.platform ?? "META";
  return {
    platform,
    name: "",
    objective: "OUTCOME_TRAFFIC",
    dailyBudget: opts.defaultBudget,
    totalBudget: null,
    startDate: opts.today,
    endDate: "",
    adAccountId: opts.defaultAdAccountId,
    placements: platform === "META" ? [...OBJECTIVE_DEFAULTS.OUTCOME_TRAFFIC.placements] : [],
    adSets: [newAdSet()],
    aiNotes: "",
  };
}

/** The view for ad set `active`. */
export function viewOf(s: FormState, active: number): BuilderState {
  const a = s.adSets[active] ?? s.adSets[0] ?? newAdSet();
  return { ...s, audience: a.audience, creatives: a.creatives };
}

/** Apply a section edit: audience/creatives go to the active ad set, the rest to the form. */
export function applyField<K extends keyof BuilderState>(
  s: FormState,
  active: number,
  key: K,
  value: BuilderState[K],
): FormState {
  if (key === "audience" || key === "creatives") {
    return { ...s, adSets: s.adSets.map((a, i) => (i === active ? { ...a, [key]: value } : a)) };
  }
  return { ...s, [key]: value };
}

export const toDraftInput = (s: FormState, currency: string): DraftInput => ({
  name: s.name,
  objective: s.objective,
  dailyBudget: s.dailyBudget,
  currency,
  startDate: s.startDate,
  endDate: s.endDate || null,
  adAccountId: s.adAccountId,
  audience: s.adSets[0]?.audience ?? DEFAULT_AUDIENCE,
  placements: s.placements,
  creatives: s.adSets[0]?.creatives ?? [],
  platform: s.platform,
});
