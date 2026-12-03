import { describe, expect, it } from "vitest";
import {
  allDraftIssues,
  applyUtm,
  campaignSlug,
  hasUtm,
  preflightChecklist,
  preflightBlockers,
  withUtm,
  type PreflightInput,
} from "@/features/campaigns/preflight";
import { DEFAULT_AUDIENCE, emptyCreative, type Creative } from "@/features/campaigns/lib";
import { buildName, nameToken } from "@/features/campaigns/naming";
import type { AdSetVariant } from "@/features/campaigns/adsets";

const cr = (h: string, linkUrl = ""): Creative => ({
  headline: h,
  primaryText: `Teks ${h}`,
  cta: "SHOP_NOW",
  mediaUrl: null,
  linkUrl,
});
const audience = { ...DEFAULT_AUDIENCE, locations: ["Jakarta"] };
const set = (over: Partial<AdSetVariant> = {}): AdSetVariant => ({
  name: "",
  audience,
  budgetShare: 1,
  creatives: [cr("A"), cr("B"), emptyCreative()],
  ...over,
});

const input = (over: Partial<PreflightInput> = {}): PreflightInput => {
  const adSets = over.adSets ?? [set()];
  return {
    name: "Sales_Wanita25-34_202612",
    objective: "OUTCOME_SALES",
    dailyBudget: 100_000,
    currency: "IDR",
    startDate: "2026-12-10",
    endDate: "2026-12-20",
    adAccountId: null,
    audience: adSets[0]!.audience,
    placements: [],
    creatives: adSets[0]!.creatives,
    platform: "META",
    adSets,
    namingPattern: null,
    websiteUrl: "https://kopi.id/promo?utm_source=meta",
    ...over,
  };
};
const opts = { today: "2026-12-03", requireAdAccount: false };
const item = (items: ReturnType<typeof preflightChecklist>, id: string) => items.find((i) => i.id === id)!;

describe("UTM helper", () => {
  it("appends utm params once", () => {
    const u = withUtm("https://kopi.id/promo?ref=ig", {
      platform: "TIKTOK",
      campaignName: "Promo Kopi Desember!",
    });
    const p = new URL(u).searchParams;
    expect(p.get("ref")).toBe("ig");
    expect(p.get("utm_source")).toBe("tiktok");
    expect(p.get("utm_medium")).toBe("paid");
    expect(p.get("utm_campaign")).toBe("promo-kopi-desember");
    expect(withUtm(u, { platform: "META", campaignName: "lain" })).toBe(u);
    expect(hasUtm(u)).toBe(true);
  });

  it("keeps existing utm_source and leaves junk untouched", () => {
    const own = "https://kopi.id/?utm_source=newsletter";
    expect(withUtm(own, { platform: "META", campaignName: "x" })).toBe(own);
    expect(withUtm("bukan url", { platform: "META", campaignName: "x" })).toBe("bukan url");
    expect(withUtm("", { platform: "META", campaignName: "x" })).toBe("");
    expect(withUtm("ftp://kopi.id", { platform: "META", campaignName: "x" })).toBe("ftp://kopi.id");
  });

  it("slugifies names", () => {
    expect(campaignSlug("Sales_Wanita 25–34 Café")).toBe("sales-wanita-25-34-cafe");
    expect(campaignSlug("!!!")).toBe("kampanye");
  });

  it("fills empty links from the website on save, skips empty slots and Shopee", () => {
    const out = applyUtm([cr("A"), cr("B", "https://kopi.id/b"), emptyCreative()], {
      platform: "META",
      campaignName: "Promo",
      websiteUrl: "https://kopi.id",
    });
    expect(new URL(out[0]!.linkUrl!).searchParams.get("utm_source")).toBe("meta");
    expect(new URL(out[1]!.linkUrl!).pathname).toBe("/b");
    expect(out[2]!.linkUrl).toBe("");
    const shopee = applyUtm([cr("A")], {
      platform: "SHOPEE",
      campaignName: "Promo",
      websiteUrl: "https://kopi.id",
    });
    expect(shopee[0]!.linkUrl).toBe("");
  });
});

describe("naming", () => {
  it("builds names from the default and custom patterns", () => {
    expect(
      buildName(null, { objective: "OUTCOME_SALES", audience: "Wanita 25-34", date: "2026-12-10" }),
    ).toBe("Sales_Wanita25-34_202612");
    expect(
      buildName("{Brand}_{Objektif}_{Tanggal}", {
        objective: "OUTCOME_LEADS",
        audience: "x",
        date: "2027-01-02",
        values: { brand: "kopi kita" },
      }),
    ).toBe("KopiKita_Leads_202701");
    expect(nameToken("pecinta_kopi susu")).toBe("PecintaKopiSusu");
  });
});

describe("pre-flight checklist", () => {
  it("passes a complete draft", () => {
    const items = preflightChecklist(input(), opts);
    expect(items.every((i) => i.ok)).toBe(true);
    expect(preflightBlockers(items)).toEqual([]);
  });

  it("flags naming, UTM, thin ad sets and missing end date as warnings", () => {
    const items = preflightChecklist(
      input({
        name: "promo kopi",
        endDate: null,
        websiteUrl: "https://kopi.id",
        adSets: [set({ creatives: [cr("A"), emptyCreative(), emptyCreative()] })],
      }),
      opts,
    );
    expect(item(items, "naming")).toMatchObject({ ok: false, severity: "warn" });
    expect(item(items, "naming").detail).toContain("Sales_");
    expect(item(items, "utm")).toMatchObject({ ok: false, severity: "warn" });
    expect(item(items, "creatives").ok).toBe(false);
    expect(item(items, "dates")).toMatchObject({ ok: false, severity: "warn" });
    expect(preflightBlockers(items)).toEqual([]);
  });

  it("blocks an ad set below the platform minimum", () => {
    const items = preflightChecklist(
      input({
        platform: "TIKTOK",
        dailyBudget: 400_000,
        adSets: [set({ budgetShare: 0.5 }), set({ budgetShare: 0.5 })],
      }),
      opts,
    );
    expect(item(items, "budget")).toMatchObject({ ok: false, severity: "block" });
    expect(preflightBlockers(items).map((b) => b.id)).toEqual(["budget"]);
  });

  it("checks every ad set, prefixing messages with the ad set number", () => {
    const issues = allDraftIssues(input(), [set(), set({ audience: { ...audience, locations: [] } })], opts);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.field).toBe("adset-1");
    expect(issues[0]!.message).toMatch(/^Ad set 2:/);
  });

  it("Shopee has no UTM item and a missing website is reported", () => {
    expect(preflightChecklist(input({ platform: "SHOPEE" }), opts).some((i) => i.id === "utm")).toBe(false);
    const noSite = preflightChecklist(input({ websiteUrl: null }), opts);
    expect(item(noSite, "utm").ok).toBe(false);
  });
});
