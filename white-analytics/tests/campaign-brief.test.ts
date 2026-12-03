import { describe, expect, it } from "vitest";
import { applyFullSuggestion, briefDays, dailyFromTotal, type Brief } from "@/features/campaigns/brief";
import { parseFullCampaign, type FullCampaignSuggestion } from "@/lib/providers/ai-studio/full-campaign";
import { mockAiStudio } from "@/lib/providers/ai-studio/mock";
import { DEFAULT_AUDIENCE, emptyCreative } from "@/features/campaigns/lib";
import { followsPattern } from "@/features/campaigns/naming";
import type { AdSetVariant } from "@/features/campaigns/adsets";
import type { BrandContext } from "@/lib/providers/ai-studio/types";

const brand: BrandContext = {
  clientName: "Kopi Kita",
  industry: "F&B",
  primaryColor: "#000000",
  secondaryColor: "#ffffff",
  accentColors: [],
  headingFont: "",
  bodyFont: "",
  toneOfVoice: "",
  audience: "pekerja kantoran",
  doList: [],
  dontList: [],
  keywords: ["kopi susu", "gula aren"],
  hashtags: [],
  sampleCaptions: [],
  visualStyle: "",
};

const brief = (over: Partial<Brief> = {}): Brief => ({
  offer: "Diskon 20% kopi susu gula aren",
  audienceNotes: "pekerja kantoran Jakarta",
  totalBudget: 3_000_000,
  startDate: "2026-12-10",
  endDate: "2026-12-19",
  platform: "META",
  objective: null,
  ...over,
});

const blank = (): AdSetVariant => ({
  name: "",
  audience: { ...DEFAULT_AUDIENCE },
  budgetShare: 1,
  creatives: [emptyCreative(), emptyCreative(), emptyCreative()],
});

const suggestion: FullCampaignSuggestion = {
  objective: "OUTCOME_SALES",
  placements: ["instagram_reels", "bogus"],
  adSets: [
    {
      audienceLabel: "Wanita 25-34",
      audience: { locations: ["Jakarta"], ageMin: 25, ageMax: 34, genders: "FEMALE", interests: ["Kopi"] },
      budgetShare: 0.6,
      creatives: [
        { headline: "H1", primaryText: "T1", cta: "SHOP_NOW" },
        { headline: "H2", primaryText: "T2", cta: "SHOP_NOW" },
        { headline: "H3", primaryText: "T3", cta: "SHOP_NOW" },
      ],
    },
    {
      audienceLabel: "PecintaKopi",
      audience: { locations: ["Bandung"], ageMin: 18, ageMax: 40, genders: "ALL", interests: ["Kopi susu"] },
      budgetShare: 0.6,
      creatives: [{ headline: "B1", primaryText: "BT1", cta: "BOGUS" }],
    },
  ],
  notes: "Uji 7 hari.",
};

describe("brief → full draft", () => {
  it("days and daily budget from the total", () => {
    expect(briefDays({ startDate: "2026-12-10", endDate: "2026-12-19" })).toBe(10);
    expect(briefDays({ startDate: "2026-12-10", endDate: "" })).toBe(30);
    expect(dailyFromTotal(3_000_000, 10, "IDR")).toBe(300_000);
    expect(dailyFromTotal(1_000_500, 7, "IDR")).toBe(142_000);
    expect(dailyFromTotal(100, 3, "USD")).toBe(33);
    expect(dailyFromTotal(0, 3, "IDR")).toBe(0);
  });

  it("fills an empty draft: objective, names on pattern, normalised split, placements", () => {
    const r = applyFullSuggestion(
      { name: "", placements: ["instagram_feed"], adSets: [blank()], aiNotes: "" },
      suggestion,
      {
        brief: brief(),
        namingPattern: null,
        currency: "IDR",
      },
    );
    expect(r.objective).toBe("OUTCOME_SALES");
    expect(r.dailyBudget).toBe(300_000);
    expect(r.name).toBe("Sales_ABTest_202612");
    expect(r.adSets.map((a) => a.name)).toEqual(["Sales_Wanita25-34_202612", "Sales_PecintaKopi_202612"]);
    expect(r.adSets.every((a) => followsPattern(a.name, null))).toBe(true);
    expect(r.adSets.map((a) => a.budgetShare)).toEqual([0.5, 0.5]);
    expect(r.adSets[0]!.audience.genders).toBe("FEMALE");
    expect(r.adSets[1]!.creatives[0]!.cta).toBe("SHOP_NOW");
    expect(r.adSets[1]!.creatives[1]!.headline).toBe("");
    expect(r.placements).toEqual(["instagram_reels"]);
    expect(r.aiNotes).toBe("Uji 7 hari.");
  });

  it("keeps what the user typed and the brief objective wins", () => {
    const mine: AdSetVariant = {
      ...blank(),
      name: "Punya saya",
      audience: { ...DEFAULT_AUDIENCE, locations: ["Surabaya"] },
      creatives: [
        { headline: "Judul saya", primaryText: "", cta: "", mediaUrl: "/m.jpg", linkUrl: "https://a.id" },
        emptyCreative(),
        emptyCreative(),
      ],
    };
    const r = applyFullSuggestion(
      { name: "Nama saya", placements: [], adSets: [mine], aiNotes: "catatan" },
      suggestion,
      {
        brief: brief({ objective: "OUTCOME_LEADS", platform: "TIKTOK" }),
        namingPattern: "{Objektif}_{Audiens}_{Tanggal}",
        currency: "IDR",
      },
    );
    expect(r.name).toBe("Nama saya");
    expect(r.objective).toBe("OUTCOME_LEADS");
    expect(r.adSets[0]!.name).toBe("Punya saya");
    expect(r.adSets[0]!.audience.locations).toEqual(["Surabaya"]);
    expect(r.adSets[0]!.creatives[0]).toMatchObject({
      headline: "Judul saya",
      primaryText: "T1",
      mediaUrl: "/m.jpg",
      linkUrl: "https://a.id",
    });
    expect(r.adSets[1]!.name).toBe("Leads_PecintaKopi_202612");
    expect(r.placements).toEqual([]);
  });

  it("zod contract rejects malformed answers and accepts coerced numbers", () => {
    expect(parseFullCampaign(null)).toBeNull();
    expect(parseFullCampaign({ ...suggestion, adSets: [suggestion.adSets[0]] })).toBeNull();
    expect(parseFullCampaign({ ...suggestion, objective: "WIN" })).toBeNull();
    const coerced = parseFullCampaign({
      ...suggestion,
      adSets: suggestion.adSets.map((a) => ({
        ...a,
        budgetShare: "0.5",
        audience: { ...a.audience, ageMin: "25" },
      })),
    });
    expect(coerced?.adSets[0]!.audience.ageMin).toBe(25);
  });

  it("mock adapter returns a valid structure with 3 ad sets and 3 creatives each", async () => {
    const s = await mockAiStudio.suggestFullCampaign({
      brand,
      platform: "META",
      objective: null,
      offer: "Diskon 20% kopi susu",
      audienceNotes: "",
      totalBudget: 3_000_000,
      days: 10,
      currency: "IDR",
    });
    expect(parseFullCampaign(s)).not.toBeNull();
    expect(s.objective).toBe("OUTCOME_SALES");
    expect(s.adSets).toHaveLength(3);
    expect(s.adSets.every((a) => a.creatives.length === 3)).toBe(true);
    const again = await mockAiStudio.suggestFullCampaign({
      brand,
      platform: "META",
      objective: null,
      offer: "Diskon 20% kopi susu",
      audienceNotes: "",
      totalBudget: 1,
      days: 10,
      currency: "IDR",
    });
    expect(again.adSets.map((a) => a.audienceLabel)).toEqual(s.adSets.map((a) => a.audienceLabel));
  });
});
