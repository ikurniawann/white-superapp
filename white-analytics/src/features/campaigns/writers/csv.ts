/**
 * Bulk-upload CSV per platform (pure): one row per ad, campaign and ad group
 * columns repeated on every row.
 *  - Google: Google Ads Editor import columns (responsive search ad).
 *  - TikTok: TikTok Ads Manager bulk template columns.
 *  - Shopee: a simple sheet to copy into Iklan Shopee (no official bulk format).
 *  - Meta: Ads Manager import-style columns, for teams that prefer a file.
 * Everything is created paused. Column names follow the platform templates as
 * of 2026; re-check them against the template the platform currently offers.
 */
import type { AdPlatformKey, Objective } from "../lib";
import type { PlatformWriterAdSet, PlatformWriterCreative, PlatformWriterDraft } from "./types";

export function csvCell(v: string | number | null | undefined): string {
  const s = v == null ? "" : String(v);
  return /[",\r\n;]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return `﻿${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

const cut = (s: string, max: number) =>
  s.length <= max ? s : s.slice(0, max).replace(/\s+\S*$/, "") || s.slice(0, max);
const genderLabel = (g: string, map: Record<string, string>) => map[g] ?? map.ALL!;

type AdRow = {
  adSet: PlatformWriterAdSet;
  adSetIndex: number;
  creative: PlatformWriterCreative;
  creativeIndex: number;
};

function eachAd(d: PlatformWriterDraft): AdRow[] {
  return d.adSets.flatMap((adSet, adSetIndex) =>
    adSet.creatives.map((creative, creativeIndex) => ({ adSet, adSetIndex, creative, creativeIndex })),
  );
}

const adSetName = (d: PlatformWriterDraft, a: PlatformWriterAdSet, i: number) =>
  a.name.trim() || `${d.name} · Ad set ${i + 1}`;

// ── Google Ads Editor ────────────────────────────────────────

const GOOGLE_CAMPAIGN_TYPE: Record<Objective, string> = {
  OUTCOME_AWARENESS: "Display",
  OUTCOME_TRAFFIC: "Search",
  OUTCOME_ENGAGEMENT: "Display",
  OUTCOME_LEADS: "Search",
  OUTCOME_SALES: "Search",
};

export const GOOGLE_COLUMNS = [
  "Campaign",
  "Campaign Type",
  "Budget",
  "Budget type",
  "Campaign Status",
  "Start Date",
  "End Date",
  "Location",
  "Ad Group",
  "Ad Group Status",
  "Ad type",
  "Headline 1",
  "Headline 2",
  "Headline 3",
  "Description 1",
  "Description 2",
  "Final URL",
  "Status",
] as const;

function googleRows(d: PlatformWriterDraft) {
  return eachAd(d).map(({ adSet, adSetIndex, creative, creativeIndex }) => {
    const others = adSet.creatives.filter((_, j) => j !== creativeIndex).map((c) => c.headline);
    const text = creative.primaryText.trim();
    const d1 = cut(text, 90);
    const d2 = cut(text.slice(d1.length).trim(), 90) || cut(creative.headline, 90);
    return [
      d.name,
      GOOGLE_CAMPAIGN_TYPE[d.objective],
      d.dailyBudget,
      "Daily",
      "Paused",
      d.startDate,
      d.endDate ?? "",
      adSet.audience.locations.join(";"),
      adSetName(d, adSet, adSetIndex),
      "Paused",
      "Responsive search ad",
      cut(creative.headline, 30),
      cut(others[0] ?? creative.headline, 30),
      cut(others[1] ?? d.name, 30),
      d1,
      d2,
      creative.linkUrl,
      "Paused",
    ];
  });
}

// ── TikTok Ads bulk ──────────────────────────────────────────

const TIKTOK_OBJECTIVE: Record<Objective, string> = {
  OUTCOME_AWARENESS: "Reach",
  OUTCOME_TRAFFIC: "Traffic",
  OUTCOME_ENGAGEMENT: "Community interaction",
  OUTCOME_LEADS: "Lead generation",
  OUTCOME_SALES: "Website conversions",
};

const TIKTOK_AGE_BUCKETS: [number, number, string][] = [
  [18, 24, "18-24"],
  [25, 34, "25-34"],
  [35, 44, "35-44"],
  [45, 54, "45-54"],
  [55, 100, "55+"],
];

/** TikTok age buckets that overlap the range. */
export function tiktokAges(min: number, max: number): string[] {
  return TIKTOK_AGE_BUCKETS.filter(([lo, hi]) => hi >= min && lo <= max).map(([, , label]) => label);
}

export const TIKTOK_COLUMNS = [
  "Campaign Name",
  "Advertising Objective",
  "Campaign Budget Mode",
  "Campaign Status",
  "Ad Group Name",
  "Placement",
  "Location",
  "Gender",
  "Age",
  "Interest",
  "Budget Mode",
  "Budget",
  "Schedule Start Time",
  "Schedule End Time",
  "Ad Group Status",
  "Ad Name",
  "Ad Text",
  "Call to Action",
  "URL",
  "Ad Status",
] as const;

function tiktokRows(d: PlatformWriterDraft) {
  const genders = { ALL: "All", MALE: "Male", FEMALE: "Female" };
  return eachAd(d).map(({ adSet, adSetIndex, creative, creativeIndex }) => [
    d.name,
    TIKTOK_OBJECTIVE[d.objective],
    "No limit",
    "Disable",
    adSetName(d, adSet, adSetIndex),
    "TikTok",
    adSet.audience.locations.join(";"),
    genderLabel(adSet.audience.genders, genders),
    tiktokAges(adSet.audience.ageMin, adSet.audience.ageMax).join(";"),
    adSet.audience.interests.join(";"),
    "Daily",
    adSet.dailyBudget,
    `${d.startDate} 00:00`,
    d.endDate ? `${d.endDate} 23:59` : "",
    "Disable",
    `${adSetName(d, adSet, adSetIndex)} · ${creativeIndex + 1}`,
    cut(creative.primaryText || creative.headline, 100),
    creative.cta,
    creative.linkUrl,
    "Disable",
  ]);
}

// ── Shopee ───────────────────────────────────────────────────

export const SHOPEE_COLUMNS = [
  "Nama Kampanye",
  "Grup Iklan",
  "Anggaran Harian",
  "Mulai",
  "Selesai",
  "Kata Kunci",
  "Judul",
  "Teks",
  "Status",
] as const;

function shopeeRows(d: PlatformWriterDraft) {
  return eachAd(d).map(({ adSet, adSetIndex, creative }) => [
    d.name,
    adSetName(d, adSet, adSetIndex),
    adSet.dailyBudget,
    d.startDate,
    d.endDate ?? "",
    adSet.audience.interests.join(";"),
    creative.headline,
    creative.primaryText,
    "Dijeda",
  ]);
}

// ── Meta ─────────────────────────────────────────────────────

export const META_COLUMNS = [
  "Campaign Name",
  "Campaign Objective",
  "Campaign Status",
  "Ad Set Name",
  "Ad Set Daily Budget",
  "Ad Set Run Status",
  "Ad Set Time Start",
  "Ad Set Time Stop",
  "Countries/Locations",
  "Age Min",
  "Age Max",
  "Gender",
  "Interests",
  "Ad Name",
  "Title",
  "Body",
  "Call to Action",
  "Link",
  "Image URL",
  "Ad Status",
] as const;

function metaRows(d: PlatformWriterDraft) {
  const genders = { ALL: "All", MALE: "Men", FEMALE: "Women" };
  return eachAd(d).map(({ adSet, adSetIndex, creative, creativeIndex }) => [
    d.name,
    d.objective,
    "PAUSED",
    adSetName(d, adSet, adSetIndex),
    adSet.dailyBudget,
    "PAUSED",
    d.startDate,
    d.endDate ?? "",
    adSet.audience.locations.join(";"),
    adSet.audience.ageMin,
    adSet.audience.ageMax,
    genderLabel(adSet.audience.genders, genders),
    adSet.audience.interests.join(";"),
    `${adSetName(d, adSet, adSetIndex)} · ${creativeIndex + 1}`,
    creative.headline,
    creative.primaryText,
    creative.cta,
    creative.linkUrl,
    creative.mediaUrl ?? "",
    "PAUSED",
  ]);
}

const TABLE: Record<
  AdPlatformKey,
  { columns: readonly string[]; rows: (d: PlatformWriterDraft) => (string | number)[][]; suffix: string }
> = {
  META: { columns: META_COLUMNS, rows: metaRows, suffix: "meta-ads" },
  GOOGLE: { columns: GOOGLE_COLUMNS, rows: googleRows, suffix: "google-ads-editor" },
  TIKTOK: { columns: TIKTOK_COLUMNS, rows: tiktokRows, suffix: "tiktok-bulk" },
  SHOPEE: { columns: SHOPEE_COLUMNS, rows: shopeeRows, suffix: "shopee" },
};

const fileSlug = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "kampanye";

/** CSV text and file name for the draft's platform. Only filled creatives should be passed in. */
export function exportCampaignCsv(d: PlatformWriterDraft): { filename: string; content: string } {
  const t = TABLE[d.platform];
  return { filename: `${fileSlug(d.name)}-${t.suffix}.csv`, content: toCsv([[...t.columns], ...t.rows(d)]) };
}
