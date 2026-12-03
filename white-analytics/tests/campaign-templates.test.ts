import { describe, expect, it } from "vitest";
import {
  applyTemplatePayload,
  parseTemplatePayload,
  toTemplatePayload,
  type TemplateSource,
} from "@/features/campaigns/templates";
import { DEFAULT_AUDIENCE, emptyCreative } from "@/features/campaigns/lib";

const creative = (h: string) => ({
  headline: h,
  primaryText: `Teks ${h}`,
  cta: "SHOP_NOW",
  mediaUrl: null,
  linkUrl: "https://contoh.id",
});

const source = (over: Partial<TemplateSource> = {}): TemplateSource => {
  const audience = { ...DEFAULT_AUDIENCE, locations: ["Jakarta"] };
  const adSets = [
    {
      name: "Sales_Luas_202612",
      audience,
      budgetShare: 0.6,
      creatives: [creative("A"), creative("B"), emptyCreative()],
    },
    {
      name: "Sales_Kopi_202612",
      audience: { ...audience, interests: ["Kopi"] },
      budgetShare: 0.4,
      creatives: [creative("C"), emptyCreative(), emptyCreative()],
    },
  ];
  return {
    platform: "META",
    objective: "OUTCOME_SALES",
    dailyBudget: 150_000,
    startDate: "2026-12-10",
    endDate: "2026-12-23",
    audience,
    placements: ["instagram_feed"],
    creatives: adSets[0]!.creatives,
    adSets,
    aiNotes: "Uji 2 audiens",
    ...over,
  };
};

describe("campaign templates — serialise", () => {
  it("keeps the setup and drops run-specific fields", () => {
    const p = toTemplatePayload(source());
    expect(p.version).toBe(1);
    expect(p.durationDays).toBe(14);
    expect(p.adSets).toHaveLength(2);
    expect(p.adSets![1]!.audience.interests).toEqual(["Kopi"]);
    expect(p).not.toHaveProperty("startDate");
    expect(p).not.toHaveProperty("adAccountId");
  });

  it("stores a single ad set without variants and no placements off Meta", () => {
    const s = source();
    const p = toTemplatePayload({ ...s, platform: "TIKTOK", adSets: [s.adSets[0]!], endDate: null });
    expect(p.adSets).toBeNull();
    expect(p.placements).toEqual([]);
    expect(p.durationDays).toBeNull();
  });

  it("round-trips through JSON", () => {
    const p = toTemplatePayload(source());
    expect(parseTemplatePayload(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it("parses junk into safe defaults", () => {
    const p = parseTemplatePayload({
      objective: "NOPE",
      dailyBudget: "x",
      placements: ["bogus", "instagram_feed"],
      adSets: "no",
    });
    expect(p.objective).toBe("OUTCOME_TRAFFIC");
    expect(p.dailyBudget).toBe(0);
    expect(p.placements).toEqual(["instagram_feed"]);
    expect(p.adSets).toBeNull();
    expect(p.creatives).toHaveLength(3);
    expect(parseTemplatePayload(null).platform).toBe("META");
  });
});

describe("campaign templates — apply", () => {
  it("starts today and keeps the duration", () => {
    const d = applyTemplatePayload(toTemplatePayload(source()), { today: "2027-01-05", name: "Promo Kopi" });
    expect(d.startDate).toBe("2027-01-05");
    expect(d.endDate).toBe("2027-01-18");
    expect(d.name).toBe("Promo Kopi");
    expect(d.variants).toHaveLength(2);
    expect(d.audience.locations).toEqual(["Jakarta"]);
    expect(d.creatives[0]!.headline).toBe("A");
    expect(d.dailyBudget).toBe(150_000);
  });

  it("open-ended template gives an open-ended draft", () => {
    const d = applyTemplatePayload(toTemplatePayload(source({ endDate: null })), {
      today: "2027-01-05",
      name: "X",
    });
    expect(d.endDate).toBeNull();
  });
});
