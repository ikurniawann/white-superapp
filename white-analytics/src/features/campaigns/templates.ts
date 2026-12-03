/**
 * Campaign templates (pure): what a draft looks like when saved as a
 * `CampaignTemplate.payload`, and how a template becomes a new draft.
 * A template keeps the setup (objective, budget, duration, ad sets, audience,
 * placements, creatives, notes) and drops what belongs to one run: dates,
 * ad account, status, approval and external ids.
 */
import { z } from "zod";
import { adSetsFromDraft, normalizeShares, variantsForStorage, type AdSetVariant } from "./adsets";
import {
  AD_PLATFORMS,
  OBJECTIVES,
  isPlacement,
  parseAudience,
  parseCreatives,
  scheduleDays,
  type AdPlatformKey,
  type Audience,
  type Creative,
  type Objective,
  type Placement,
} from "./lib";

export const TEMPLATE_VERSION = 1;
export const TEMPLATE_NAME_MAX = 120;

const looseAudience = z
  .unknown()
  .optional()
  .transform((v) => parseAudience(v));
const looseCreatives = z
  .unknown()
  .optional()
  .transform((v) => parseCreatives(v));

const payloadSchema = z.object({
  version: z.literal(TEMPLATE_VERSION).catch(TEMPLATE_VERSION),
  platform: z.enum(AD_PLATFORMS).catch("META"),
  objective: z.enum(OBJECTIVES).catch("OUTCOME_TRAFFIC"),
  dailyBudget: z.number().finite().min(0).catch(0),
  durationDays: z.number().int().min(1).max(366).nullable().catch(null),
  audience: looseAudience,
  placements: z
    .array(z.string())
    .catch([])
    .transform((v) => Array.from(new Set(v.filter(isPlacement)))),
  creatives: looseCreatives,
  adSets: z
    .array(
      z.object({
        name: z.string().catch(""),
        audience: looseAudience,
        budgetShare: z.number().catch(0),
        creatives: looseCreatives,
      }),
    )
    .max(3)
    .nullable()
    .catch(null),
  aiNotes: z.string().max(4000).catch(""),
});

export type TemplatePayload = {
  version: typeof TEMPLATE_VERSION;
  platform: AdPlatformKey;
  objective: Objective;
  dailyBudget: number;
  durationDays: number | null;
  audience: Audience;
  placements: Placement[];
  creatives: Creative[];
  adSets: AdSetVariant[] | null;
  aiNotes: string;
};

export type TemplateSource = {
  platform: AdPlatformKey;
  objective: Objective;
  dailyBudget: number;
  startDate: string;
  endDate: string | null;
  audience: Audience;
  placements: Placement[];
  creatives: Creative[];
  adSets: AdSetVariant[];
  aiNotes: string;
};

/** Draft → payload. Images stay (they live in the client's media library). */
export function toTemplatePayload(d: TemplateSource): TemplatePayload {
  const adSets = variantsForStorage(d.adSets);
  return {
    version: TEMPLATE_VERSION,
    platform: d.platform,
    objective: d.objective,
    dailyBudget: d.dailyBudget,
    durationDays: scheduleDays(d.startDate, d.endDate),
    audience: d.adSets[0]?.audience ?? d.audience,
    placements: d.platform === "META" ? d.placements : [],
    creatives: d.adSets[0]?.creatives ?? d.creatives,
    adSets,
    aiNotes: d.aiNotes,
  };
}

/** Tolerant parse of a stored payload (never throws; bad fields fall back to defaults). */
export function parseTemplatePayload(json: unknown): TemplatePayload {
  const parsed = payloadSchema.safeParse(json && typeof json === "object" ? json : {});
  const p = parsed.success ? parsed.data : payloadSchema.parse({});
  const adSets = p.adSets?.length
    ? (() => {
        const shares = normalizeShares(p.adSets.map((a) => a.budgetShare));
        return p.adSets.map((a, i) => ({ ...a, name: a.name.slice(0, 160), budgetShare: shares[i]! }));
      })()
    : null;
  return { ...p, version: TEMPLATE_VERSION, placements: p.platform === "META" ? p.placements : [], adSets };
}

const addDaysKey = (key: string, days: number) =>
  new Date(Date.parse(`${key}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export type DraftFromTemplate = {
  platform: AdPlatformKey;
  name: string;
  objective: Objective;
  dailyBudget: number;
  startDate: string;
  endDate: string | null;
  audience: Audience;
  placements: Placement[];
  creatives: Creative[];
  variants: AdSetVariant[] | null;
  aiNotes: string;
};

/** Payload → fields of a new DRAFT starting `today`, keeping the template's duration. */
export function applyTemplatePayload(
  p: TemplatePayload,
  opts: { today: string; name: string },
): DraftFromTemplate {
  const adSets = adSetsFromDraft({
    name: opts.name,
    audience: p.audience,
    creatives: p.creatives,
    variants: p.adSets,
  });
  return {
    platform: p.platform,
    name: opts.name,
    objective: p.objective,
    dailyBudget: p.dailyBudget,
    startDate: opts.today,
    endDate: p.durationDays ? addDaysKey(opts.today, p.durationDays - 1) : null,
    audience: adSets[0]!.audience,
    placements: p.placements,
    creatives: adSets[0]!.creatives,
    variants: variantsForStorage(adSets),
    aiNotes: p.aiNotes,
  };
}
