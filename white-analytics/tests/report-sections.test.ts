import { describe, expect, it } from "vitest";
import {
  cleanNotes,
  editableBlocks,
  effectiveSummary,
  EMPTY_SECTIONS,
  joinSummary,
  parseActionItems,
  parseSummary,
  readSections,
  sameAsAi,
  type ReportSectionsEdit,
} from "@/features/reports/sections-edit";
import { applyReportEdits, readSnapshot } from "@/features/reports/pdf/compose";
import type { ReportPdfData } from "@/features/reports/pdf/types";

const AI = `## Ringkasan eksekutif
Penjualan naik **18%** dibanding periode lalu.

## Sorotan performa
- ROAS 3,4x pada Promo Kemerdekaan
- Klik organik naik 12%

## Area perbaikan
- CTR iklan turun ke 1,8%

## Alokasi anggaran
- Pindahkan 20% anggaran ke kampanye sales

## Rekomendasi 30 hari
1. Uji dua materi baru
2. Perbaiki halaman produk
3. Naikkan anggaran sales
4. Tambah konten Reels
5. Pantau CPR mingguan`;

describe("parseSummary", () => {
  it("splits the AI headings into keyed blocks in order", () => {
    const blocks = parseSummary(AI);
    expect(blocks.map((b) => b.key)).toEqual(["summary", "highlights", "findings", "budget", "actionPlan"]);
    expect(blocks[0]!.title).toBe("Ringkasan eksekutif");
    expect(blocks[0]!.body).toBe("Penjualan naik **18%** dibanding periode lalu.");
    expect(blocks[1]!.body).toBe("- ROAS 3,4x pada Promo Kemerdekaan\n- Klik organik naik 12%");
  });

  it("turns the 30-day recommendations into 5 items", () => {
    const plan = parseSummary(AI).find((b) => b.key === "actionPlan")!;
    expect(plan.items).toEqual(["Uji dua materi baru", "Perbaiki halaman produk", "Naikkan anggaran sales", "Tambah konten Reels", "Pantau CPR mingguan"]);
    expect(plan.body).toBe("");
  });

  it("keeps text before the first heading and unknown headings", () => {
    const blocks = parseSummary("Catatan awal\n\n## Peluang kata kunci\n- kopi gayo\n\n## Hal lain\nIsi bebas");
    expect(blocks.map((b) => b.key)).toEqual(["intro", "keywords", "custom-1"]);
    expect(blocks[0]!.title).toBe("");
    expect(blocks[2]!.title).toBe("Hal lain");
  });

  it("gives a repeated heading its own key", () => {
    const blocks = parseSummary("## Area perbaikan\n- a\n## Area perbaikan\n- b");
    expect(blocks.map((b) => b.key)).toEqual(["findings", "custom-1"]);
  });

  it("returns no blocks for empty input", () => {
    expect(parseSummary(null)).toEqual([]);
    expect(parseSummary("  \n ")).toEqual([]);
  });
});

describe("parseActionItems", () => {
  it("joins a wrapped line to the item above and accepts bullets", () => {
    expect(parseActionItems("1. Satu\n   lanjutan\n2) Dua\n- Tiga")).toEqual(["Satu lanjutan", "Dua", "Tiga"]);
  });
});

describe("joinSummary", () => {
  it("round-trips the AI markdown", () => {
    expect(joinSummary(parseSummary(AI))).toBe(AI);
    expect(parseSummary(joinSummary(parseSummary(AI)))).toEqual(parseSummary(AI));
  });

  it("drops hidden blocks and empty action items, renumbering the rest", () => {
    const blocks = parseSummary(AI).map((b) =>
      b.key === "budget" ? { ...b, hidden: true } : b.key === "actionPlan" ? { ...b, items: ["Satu", " ", "Tiga"] } : b,
    );
    const md = joinSummary(blocks)!;
    expect(md).not.toContain("Alokasi anggaran");
    expect(md).toContain("## Rekomendasi 30 hari\n1. Satu\n2. Tiga");
  });

  it("returns null when everything is hidden", () => {
    expect(joinSummary(parseSummary(AI).map((b) => ({ ...b, hidden: true })))).toBeNull();
  });
});

describe("edited sections vs AI text", () => {
  it("uses the AI text while nothing was edited", () => {
    expect(effectiveSummary(AI, EMPTY_SECTIONS)).toBe(AI);
    expect(effectiveSummary(null, EMPTY_SECTIONS)).toBeNull();
    expect(editableBlocks(AI, EMPTY_SECTIONS)).toEqual(parseSummary(AI));
  });

  it("lets the corrected blocks win", () => {
    const blocks = parseSummary(AI).map((b) => (b.key === "summary" ? { ...b, body: "Teks koreksi staf." } : b));
    const sections: ReportSectionsEdit = { ...EMPTY_SECTIONS, blocks };
    const md = effectiveSummary(AI, sections)!;
    expect(md).toContain("Teks koreksi staf.");
    expect(md).not.toContain("Penjualan naik");
    expect(editableBlocks(AI, sections)).toBe(blocks);
  });

  it("detects untouched blocks", () => {
    expect(sameAsAi(AI, parseSummary(AI))).toBe(true);
    const edited = parseSummary(AI).map((b, i) => (i === 0 ? { ...b, hidden: true } : b));
    expect(sameAsAi(AI, edited)).toBe(false);
  });

  it("reads stored sections defensively", () => {
    expect(readSections(null)).toEqual(EMPTY_SECTIONS);
    expect(readSections({ version: 2 })).toEqual(EMPTY_SECTIONS);
    const ok = { version: 1, blocks: null, notes: { ADS: "x" }, hiddenModules: ["SEO"] };
    expect(readSections(ok)).toEqual(ok);
  });

  it("trims notes and drops empty ones", () => {
    expect(cleanNotes({ SOCIAL: "  halo ", SEO: "   ", ADS: "" })).toEqual({ SOCIAL: "halo" });
  });
});

const snapshot: ReportPdfData = {
  lang: "id",
  title: "Judul lama",
  clientName: "Kopi Nusantara",
  periodLabel: "5 Nov – 2 Des 2026",
  comparedLabel: null,
  generatedLabel: "3 Des 2026 09.00",
  aiSummary: null,
  modules: [
    { key: "SOCIAL", title: "Social Media", kpis: [{ label: "Followers", value: "125 rb", delta: "+2,1%", deltaGood: true }], chart: null, tables: [], sections: [] },
    { key: "SEO", title: "SEO", kpis: [], chart: null, tables: [], sections: [] },
    { key: "ADS", title: "Meta Ads", kpis: [{ label: "Belanja iklan", value: "Rp45 jt", delta: null, deltaGood: null }], chart: null, tables: [], sections: [] },
  ],
};

describe("applyReportEdits (snapshot + edits)", () => {
  it("keeps snapshot numbers and takes text from the report", () => {
    const out = applyReportEdits(snapshot, { title: "Laporan November 2026", aiSummary: AI, status: "DRAFT" }, EMPTY_SECTIONS);
    expect(out.title).toBe("Laporan November 2026");
    expect(out.modules.map((m) => m.kpis)).toEqual(snapshot.modules.map((m) => m.kpis));
    expect(out.aiSummary).toBe(AI);
    expect(out.draft).toBe(true);
  });

  it("hides module pages, attaches notes and prints FINAL without the watermark", () => {
    const sections: ReportSectionsEdit = { version: 1, blocks: null, notes: { ADS: " Budget naik karena promo. " }, hiddenModules: ["SEO"] };
    const out = applyReportEdits(snapshot, { title: "x", aiSummary: AI, status: "FINAL" }, sections);
    expect(out.modules.map((m) => m.key)).toEqual(["SOCIAL", "ADS"]);
    expect(out.modules[1]!.note).toBe("Budget naik karena promo.");
    expect(out.modules[0]!.note).toBeNull();
    expect(out.draft).toBe(false);
  });

  it("reads a stored snapshot and rejects anything else", () => {
    expect(readSnapshot(JSON.parse(JSON.stringify(snapshot)))).toEqual(snapshot);
    expect(readSnapshot(null)).toBeNull();
    expect(readSnapshot({ title: "x" })).toBeNull();
  });
});

describe("mock AI output", () => {
  it("parses into the expected sections and joins back unchanged", async () => {
    const { generateMockInsight } = await import("@/lib/providers/openrouter/mock");
    const md = generateMockInsight({
      module: "ADS",
      language: "id",
      clientName: "Kopi Nusantara",
      range: { from: "2026-11-05", to: "2026-12-02", days: 28, prevFrom: "2026-10-08", prevTo: "2026-11-04" },
      data: {
        ads: {
          currency: "IDR",
          spend: 45_200_000,
          spendDeltaPct: 10,
          results: 1_204,
          resultsDeltaPct: 18.2,
          cpr: 37_542,
          cprDeltaPct: -8,
          ctr: 1.84,
          cpm: 21_400,
          roas: 3.4,
          campaigns: [{ name: "Promo", objective: "OUTCOME_SALES", spend: 15_100_000, results: 480, resultType: "purchase", cpr: 31_458 }],
        },
      },
    });
    const blocks = parseSummary(md);
    expect(blocks.map((b) => b.key)).toEqual(["summary", "highlights", "findings", "budget", "actionPlan"]);
    expect(blocks.at(-1)!.items).toHaveLength(5);
    expect(joinSummary(blocks)).toBe(md.trim());
  });
});
