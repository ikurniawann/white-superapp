import { describe, expect, it } from "vitest";
import { exportCampaignCsv, toPlatformDraft } from "@/features/campaigns/writers";
import { csvCell, tiktokAges, GOOGLE_COLUMNS } from "@/features/campaigns/writers/csv";
import { mockPlatformCreate } from "@/features/campaigns/writers/mock";
import { DEFAULT_AUDIENCE, emptyCreative, type AdPlatformKey } from "@/features/campaigns/lib";

const draft = (platform: AdPlatformKey, name = "Sales_ABTest_202612") =>
  toPlatformDraft({
    id: "d1",
    platform,
    name,
    objective: "OUTCOME_SALES",
    dailyBudget: 300_000,
    currency: "IDR",
    startDate: "2026-12-10",
    endDate: "2026-12-19",
    placements: ["instagram_feed"],
    websiteUrl: "https://kopi.id",
    adSets: [
      {
        name: "Sales_Wanita25-34_202612",
        audience: { ...DEFAULT_AUDIENCE, locations: ["Jakarta"], ageMin: 25, ageMax: 34, genders: "FEMALE" },
        budgetShare: 0.6,
        creatives: [
          {
            headline: "Diskon kopi, 20%",
            primaryText: 'Kopi "susu" enak',
            cta: "SHOP_NOW",
            mediaUrl: null,
            linkUrl: "",
          },
          {
            headline: "Kedua",
            primaryText: "Teks dua",
            cta: "SHOP_NOW",
            mediaUrl: null,
            linkUrl: "https://kopi.id/b",
          },
          emptyCreative(),
        ],
      },
      {
        name: "",
        audience: { ...DEFAULT_AUDIENCE, locations: ["Bandung"] },
        budgetShare: 0.4,
        creatives: [
          { headline: "Tiga", primaryText: "T3", cta: "LEARN_MORE", mediaUrl: null },
          emptyCreative(),
          emptyCreative(),
        ],
      },
    ],
  });

describe("platform writer draft", () => {
  it("splits the budget, drops empty slots and fills links", () => {
    const d = draft("GOOGLE");
    expect(d.adSets.map((a) => a.dailyBudget)).toEqual([180_000, 120_000]);
    expect(d.adSets[0]!.creatives).toHaveLength(2);
    expect(d.adSets[0]!.creatives[0]!.linkUrl).toBe("https://kopi.id");
    expect(d.placements).toEqual([]);
    expect(draft("META").placements).toEqual(["instagram_feed"]);
  });

  it("mock writer gives deterministic simulated ids per platform", () => {
    const a = mockPlatformCreate(draft("TIKTOK"), { adAccountExternalId: "adv1" });
    const b = mockPlatformCreate(draft("TIKTOK"), { adAccountExternalId: "adv1" });
    expect(a).toEqual(b);
    expect(a.simulated).toBe(true);
    expect(a.externalId).toMatch(/^sim_tiktok_/);
    expect(a.adSetIds).toHaveLength(2);
    expect(a.adIds).toHaveLength(3);
    expect(() => mockPlatformCreate(draft("GOOGLE", "Uji [fail]"), { adAccountExternalId: "x" })).toThrow();
  });
});

describe("bulk CSV export", () => {
  it("escapes cells", () => {
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell(null)).toBe("");
  });

  it("Google Ads Editor: one row per ad, headlines ≤ 30, paused", () => {
    const { filename, content } = exportCampaignCsv(draft("GOOGLE"));
    expect(filename).toBe("sales-abtest-202612-google-ads-editor.csv");
    const lines = content.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe(GOOGLE_COLUMNS.join(","));
    expect(lines).toHaveLength(1 + 3);
    expect(lines[1]).toContain("Sales_Wanita25-34_202612");
    expect(lines[1]).toContain("Paused");
    expect(lines[3]).toContain("Sales_ABTest_202612 · Ad set 2");
  });

  it("TikTok bulk: age buckets and ad group budget", () => {
    expect(tiktokAges(25, 34)).toEqual(["25-34"]);
    expect(tiktokAges(18, 65)).toEqual(["18-24", "25-34", "35-44", "45-54", "55+"]);
    const { content } = exportCampaignCsv(draft("TIKTOK"));
    expect(content).toContain("Website conversions");
    expect(content).toContain("180000");
    expect(content).toContain('"Kopi ""susu"" enak"');
  });

  it("Shopee and Meta sheets", () => {
    expect(exportCampaignCsv(draft("SHOPEE")).content.split("\r\n")[0]).toContain("Nama Kampanye");
    expect(exportCampaignCsv(draft("META")).filename).toMatch(/meta-ads\.csv$/);
  });
});
