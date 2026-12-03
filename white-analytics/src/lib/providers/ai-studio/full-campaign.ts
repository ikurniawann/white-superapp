/**
 * Full campaign draft from one brief: input type, the JSON contract the model
 * must return (validated with zod) and the prompt. Shared by the real and mock
 * adapters so both produce the same shape. Names are not asked from the model:
 * the app builds them from `audienceLabel` with the client's naming pattern.
 */
import { z } from "zod";
import type { BrandContext, CampaignObjective } from "./types";

export const FULL_CAMPAIGN_OBJECTIVES = [
  "OUTCOME_AWARENESS",
  "OUTCOME_TRAFFIC",
  "OUTCOME_ENGAGEMENT",
  "OUTCOME_LEADS",
  "OUTCOME_SALES",
] as const;
export const FULL_CAMPAIGN_PLATFORMS = ["META", "GOOGLE", "TIKTOK", "SHOPEE"] as const;
export type FullCampaignPlatform = (typeof FULL_CAMPAIGN_PLATFORMS)[number];

export type FullCampaignInput = {
  brand: BrandContext;
  platform: FullCampaignPlatform;
  /** null = let the AI choose. */
  objective: CampaignObjective | null;
  offer: string;
  audienceNotes: string;
  /** Total budget for the whole period, major units. */
  totalBudget: number;
  days: number;
  currency: string;
};

const trimmed = (max: number) => z.string().trim().max(max);

const audienceSchema = z.object({
  locations: z.array(trimmed(80).min(1)).min(1).max(10),
  ageMin: z.coerce.number().int().min(13).max(65),
  ageMax: z.coerce.number().int().min(13).max(65),
  genders: z.enum(["ALL", "MALE", "FEMALE"]).catch("ALL"),
  interests: z.array(trimmed(80).min(1)).max(10).catch([]),
});

const creativeSchema = z.object({
  headline: trimmed(120).min(1),
  primaryText: trimmed(800).min(1),
  cta: trimmed(40).catch("LEARN_MORE"),
});

const adSetSchema = z.object({
  audienceLabel: trimmed(60).min(1),
  audience: audienceSchema,
  budgetShare: z.coerce.number().min(0).max(1),
  creatives: z.array(creativeSchema).min(1).max(5),
});

export const fullCampaignSchema = z.object({
  objective: z.enum(FULL_CAMPAIGN_OBJECTIVES),
  placements: z.array(trimmed(60)).max(12).catch([]),
  adSets: z.array(adSetSchema).min(2).max(3),
  notes: trimmed(2000).catch(""),
});

export type FullCampaignSuggestion = z.infer<typeof fullCampaignSchema>;

/** Validate a model answer. Returns null when the shape does not hold. */
export function parseFullCampaign(raw: unknown): FullCampaignSuggestion | null {
  const r = fullCampaignSchema.safeParse(raw);
  return r.success ? r.data : null;
}

const PLATFORM_HINT: Record<FullCampaignPlatform, string> = {
  META: "Meta Ads (Facebook + Instagram). Placement memakai kode: instagram_feed, instagram_stories, instagram_reels, instagram_explore, facebook_feed, facebook_stories, facebook_reels, facebook_marketplace, audience_network.",
  GOOGLE:
    "Google Ads (Search/Display). Kosongkan placements. Judul maks 30 karakter, teks utama maks 90 karakter.",
  TIKTOK: "TikTok Ads. Kosongkan placements. Teks iklan maks 100 karakter, gaya santai dan langsung.",
  SHOPEE: "Iklan Shopee. Kosongkan placements. interests berisi kata kunci pencarian produk.",
};

export function fullCampaignPrompt(
  input: FullCampaignInput,
  brandBrief: string,
): { system: string; user: string } {
  return {
    system:
      "Kamu media buyer senior untuk pasar Indonesia. Susun struktur campaign lengkap yang realistis untuk diuji A/B: 2–3 ad set dengan variasi audiens yang jelas berbeda, masing-masing 3 materi iklan.",
    user: [
      brandBrief,
      "",
      `Platform: ${PLATFORM_HINT[input.platform]}`,
      `Objektif: ${input.objective ?? "pilih yang paling cocok dari " + FULL_CAMPAIGN_OBJECTIVES.join("/")}`,
      `Produk/penawaran: ${input.offer || "-"}`,
      `Catatan target audiens: ${input.audienceNotes || "-"}`,
      `Budget total: ${input.totalBudget} ${input.currency} selama ${input.days} hari.`,
      'Kembalikan JSON {"objective": salah satu kode objektif, "placements": [...], "adSets": [2-3 objek {"audienceLabel": label audiens singkat tanpa spasi mis. "Wanita25-34" atau "PecintaKopi", "audience": {"locations":[...],"ageMin":n,"ageMax":n,"genders":"ALL|MALE|FEMALE","interests":[...]}, "budgetShare": porsi 0-1 (total semua ad set = 1), "creatives": [3 objek {"headline": maks 40 karakter, "primaryText": maks 125 karakter, "cta": kode CTA seperti SHOP_NOW/LEARN_MORE/SIGN_UP/SEND_MESSAGE/WHATSAPP_MESSAGE}]}], "notes": saran optimasi dan cara membaca hasil A/B, singkat}',
    ].join("\n"),
  };
}
