/**
 * Rule-based campaign audit (pure, deterministic, platform-agnostic; tested in
 * tests/ads-audit.test.ts). Import directly from `@/lib/metrics/ads-audit`.
 *
 * Input is one platform's structure (campaigns, ad sets, ads), its ad-level daily
 * rows for the audit window (default 7 days) and the latest demographic
 * breakdown. Each rule returns findings with a severity, a money estimate of
 * avoidable spend (`estSaving`) and an Indonesian message + recommendation.
 *
 * Money thresholds are written in IDR and scaled per currency (`moneyScaleFor`).
 * Minimum-volume guards keep small accounts from producing noise.
 *
 * Score = 100 − Σ weight(severity), floor 0 (CRITICAL 15, WARNING 7, INFO 2).
 */
import { formatCurrency, formatDate, formatNumber } from "@/lib/format";
import { adCtr, frequency } from "./ads";
import { safeDiv } from "./delta";

// ── types ─────────────────────────────────────────────────────

export type AuditRule =
  | "WASTED_SPEND"
  | "BUDGET_PACING"
  | "CREATIVE_VARIETY"
  | "LOW_CTR"
  | "SPEND_CONCENTRATION"
  | "TRACKING_MISSING"
  | "SEGMENT_WASTE"
  | "HIGH_FREQUENCY"
  | "NAMING"
  | "SETUP_INCOMPLETE";
export type AuditCategory = "BUDGET" | "CREATIVE" | "TRACKING" | "TARGETING" | "STRUCTURE";
export type AuditSeverity = "INFO" | "WARNING" | "CRITICAL";
export type AuditEntityType = "ACCOUNT" | "CAMPAIGN" | "ADSET" | "AD" | "SEGMENT";

export const AUDIT_RULES: AuditRule[] = [
  "WASTED_SPEND",
  "BUDGET_PACING",
  "CREATIVE_VARIETY",
  "LOW_CTR",
  "SPEND_CONCENTRATION",
  "TRACKING_MISSING",
  "SEGMENT_WASTE",
  "HIGH_FREQUENCY",
  "NAMING",
  "SETUP_INCOMPLETE",
];

export const AUDIT_CATEGORIES: AuditCategory[] = ["BUDGET", "CREATIVE", "TRACKING", "TARGETING", "STRUCTURE"];

export const RULE_CATEGORY: Record<AuditRule, AuditCategory> = {
  WASTED_SPEND: "BUDGET",
  BUDGET_PACING: "BUDGET",
  CREATIVE_VARIETY: "CREATIVE",
  LOW_CTR: "CREATIVE",
  SPEND_CONCENTRATION: "CREATIVE",
  TRACKING_MISSING: "TRACKING",
  SEGMENT_WASTE: "TARGETING",
  HIGH_FREQUENCY: "TARGETING",
  NAMING: "STRUCTURE",
  SETUP_INCOMPLETE: "STRUCTURE",
};

export type AuditCampaign = {
  id: string;
  name: string;
  objective: string;
  status: string;
  dailyBudget: number | null;
  /** YYYY-MM-DD or null when unknown */
  startTime: string | null;
};
export type AuditAdSet = { id: string; campaignId: string; name: string; status: string; dailyBudget: number | null };
export type AuditAd = { id: string; adSetId: string; name: string; status: string };
/** One ad-level daily row. `date` is YYYY-MM-DD. */
export type AuditRow = {
  date: string;
  campaignId: string | null;
  adSetId: string | null;
  adId: string | null;
  spend: number;
  impressions: number;
  reach: number;
  linkClicks: number;
  results: number;
  resultType: string | null;
  purchaseValue: number | null;
};
/** Latest demographic breakdown (window totals per campaign, age and gender). */
export type AuditDemographic = { campaignId: string | null; age: string; gender: string; spend: number; impressions: number; results: number };

export type AuditInput = {
  campaigns: AuditCampaign[];
  adSets: AuditAdSet[];
  ads: AuditAd[];
  rows: AuditRow[];
  demographics: AuditDemographic[];
  /** inclusive window, YYYY-MM-DD */
  window: { from: string; to: string };
};

export type AuditOptions = {
  currency?: string;
  /** client naming convention; null/empty = default pattern */
  namingPattern?: string | null;
  /** result types that are not conversions (awareness) */
  nonConversionResultTypes?: ReadonlySet<string>;
};

export type AuditFinding = {
  rule: AuditRule;
  category: AuditCategory;
  severity: AuditSeverity;
  /** rule + entity: stable across runs, used to carry review status over */
  fingerprint: string;
  entityType: AuditEntityType;
  entityId: string;
  entityName: string;
  metric: string;
  current: number | null;
  expected: number | null;
  /** avoidable spend in account currency (0 when not measurable) */
  estSaving: number;
  message: string;
  recommendation: string;
};

// ── thresholds ────────────────────────────────────────────────

/** Money values are IDR; `moneyScaleFor(currency)` converts them. */
export const AUDIT_THRESHOLDS = {
  windowDays: 7,
  WASTED_SPEND: { minSpend: 500_000, criticalSpend: 2_000_000 },
  BUDGET_PACING: { under: 0.6, severeUnder: 0.3, over: 1.1, severeOver: 1.5, minDays: 3, minDailyBudget: 50_000 },
  CREATIVE_VARIETY: { minActiveAds: 2, minSpend: 200_000, warningSpend: 1_000_000 },
  LOW_CTR: { ratio: 0.5, severeRatio: 0.25, minImpressions: 1_000, minSpend: 200_000, criticalSpend: 1_000_000, minAdsForMedian: 3 },
  SPEND_CONCENTRATION: { share: 0.6, severeShare: 0.85, minSpend: 500_000, minAds: 2 },
  TRACKING_MISSING: { minSpend: 500_000, criticalSpend: 2_000_000 },
  SEGMENT_WASTE: { minSpend: 300_000, criticalSpend: 2_000_000, minAccountResults: 10 },
  HIGH_FREQUENCY: { max: 4, critical: 6, minImpressions: 5_000 },
  SCORE_WEIGHT: { CRITICAL: 15, WARNING: 7, INFO: 2 },
} as const;

/** Rough IDR → currency factor so money guards mean the same everywhere. */
const MONEY_SCALE: Record<string, number> = {
  IDR: 1,
  USD: 1 / 16_000,
  EUR: 1 / 17_500,
  SGD: 1 / 12_000,
  AUD: 1 / 10_500,
  MYR: 1 / 3_500,
  THB: 1 / 450,
  PHP: 1 / 280,
  VND: 1.6,
  JPY: 1 / 105,
};

export function moneyScaleFor(currency: string | null | undefined): number {
  return MONEY_SCALE[(currency ?? "IDR").toUpperCase()] ?? MONEY_SCALE.USD!;
}

export const DEFAULT_NON_CONVERSION_RESULT_TYPES: ReadonlySet<string> = new Set(["reach", "impressions", "video_view", "thruplay"]);

export const DEFAULT_NAMING_PATTERN = "{Objektif}_{Audiens}_{Tanggal}";

// ── small helpers ─────────────────────────────────────────────

const ACTIVE_STATUSES = new Set(["ACTIVE", "ENABLE", "ENABLED", "ON", "RUNNING", "DELIVERING"]);
export function isActiveStatus(status: string | null | undefined): boolean {
  return ACTIVE_STATUSES.has((status ?? "").trim().toUpperCase());
}

const SALES_OBJECTIVE = /SALES|CONVERSION|PURCHASE|CATALOG|SHOPPING|GMV/i;
export function isSalesObjective(objective: string | null | undefined): boolean {
  return SALES_OBJECTIVE.test(objective ?? "");
}

const AWARENESS_OBJECTIVE = /AWARENESS|REACH|VIDEO_VIEW|BRAND/i;

export function fingerprintOf(rule: AuditRule, entityType: AuditEntityType, entityId: string): string {
  return `${rule}:${entityType}:${entityId}`;
}

function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000) + 1;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

type Totals = { spend: number; impressions: number; reach: number; linkClicks: number; results: number; purchaseValue: number | null };
const zero = (): Totals => ({ spend: 0, impressions: 0, reach: 0, linkClicks: 0, results: 0, purchaseValue: null });

function add(t: Totals, r: AuditRow, conversion: boolean) {
  t.spend += r.spend;
  t.impressions += r.impressions;
  t.reach += r.reach;
  t.linkClicks += r.linkClicks;
  if (conversion) t.results += r.results;
  if (r.purchaseValue != null) t.purchaseValue = (t.purchaseValue ?? 0) + r.purchaseValue;
}

const GENDER_LABEL: Record<string, string> = { male: "Pria", female: "Wanita", unknown: "Tidak diketahui" };

// ── naming convention matcher ─────────────────────────────────

type Segment = { kind: "any"; name: string } | { kind: "date"; name: string } | { kind: "literal"; value: string } | { kind: "mixed"; re: RegExp };

const DATE_PLACEHOLDERS = new Set(["tanggal", "tgl", "date", "bulan", "month", "periode", "period", "waktu"]);
const MONTH_WORDS = [
  "januari", "january", "februari", "february", "maret", "march", "april", "mei", "may", "juni", "june", "juli", "july",
  "agustus", "august", "september", "oktober", "october", "november", "desember", "december",
  "jan", "feb", "mar", "apr", "jun", "jul", "agu", "agt", "aug", "sep", "sept", "okt", "oct", "nov", "des", "dec",
].sort((a, b) => b.length - a.length);
const MONTH_ALT = MONTH_WORDS.join("|");
const MONTH_FIRST = new RegExp(`^(\\d{1,2}[-./ ]?)?(${MONTH_ALT})([-./ ]?\\d{2,4})?$`);
const YEAR_FIRST = new RegExp(`^\\d{2,4}[-./ ]?(${MONTH_ALT})([-./ ]?\\d{1,2})?$`);
const QUARTER = /^(q[1-4][-./ ]?\d{2,4}|\d{2,4}[-./ ]?q[1-4])$/;

const isMonth = (s: string) => s.length <= 2 && +s >= 1 && +s <= 12;
const isDay = (s: string) => s.length <= 2 && +s >= 1 && +s <= 31;
const isYear4 = (s: string) => s.length === 4 && +s >= 1990 && +s <= 2099;

function numericDate(d: string): boolean {
  const p = (i: number, n: number) => d.slice(i, i + n);
  if (d.length === 4) return isYear4(d) || isMonth(p(0, 2)) || isMonth(p(2, 2)); // YYYY, MMYY, YYMM
  if (d.length === 6)
    return (
      (isYear4(p(0, 4)) && isMonth(p(4, 2))) || // YYYYMM
      (isMonth(p(0, 2)) && isYear4(p(2, 4))) || // MMYYYY
      (isMonth(p(2, 2)) && isDay(p(4, 2))) || // YYMMDD
      (isDay(p(0, 2)) && isMonth(p(2, 2))) // DDMMYY
    );
  if (d.length === 8)
    return (
      (isYear4(p(0, 4)) && isMonth(p(4, 2)) && isDay(p(6, 2))) || // YYYYMMDD
      (isDay(p(0, 2)) && isMonth(p(2, 2)) && isYear4(p(4, 4))) || // DDMMYYYY
      (isMonth(p(0, 2)) && isDay(p(2, 2)) && isYear4(p(4, 4))) // MMDDYYYY
    );
  return false;
}

/** Tolerant date token: YYYYMM, YYYYMMDD, MMYY, DD-MM-YYYY, 2026-11, Nov2026, Des26, Q4-2026 … */
export function isDateToken(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (!s) return false;
  if (/^\d+$/.test(s)) return numericDate(s);
  if (/^[\d\-./ ]+$/.test(s)) {
    const parts = s.split(/[-./ ]+/).filter(Boolean);
    if (parts.length < 2 || parts.length > 3 || parts.some((x) => x.length > 4)) return false;
    return parts.some(isMonth) && parts.some((x) => x.length === 4 || x.length === 2);
  }
  return MONTH_FIRST.test(s) || YEAR_FIRST.test(s) || QUARTER.test(s);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Parse "{Objektif}_{Audiens}_{Tanggal}" into segments split on "_". Null when empty. */
export function parseNamingPattern(pattern: string | null | undefined): Segment[] | null {
  const parts = (pattern ?? "")
    .split("_")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  return parts.map((part): Segment => {
    const whole = /^\{([^{}]+)\}$/.exec(part);
    if (whole) {
      const name = whole[1]!.trim();
      return DATE_PLACEHOLDERS.has(name.toLowerCase()) ? { kind: "date", name } : { kind: "any", name };
    }
    if (!/[{}]/.test(part)) return { kind: "literal", value: part.toLowerCase() };
    // literal text around placeholders inside one part, e.g. "{Brand}-{Tanggal}"
    const src = part
      .split(/(\{[^{}]+\})/)
      .filter(Boolean)
      .map((piece) => (/^\{[^{}]+\}$/.test(piece) ? "(.+?)" : escapeRe(piece.toLowerCase())))
      .join("");
    return { kind: "mixed", re: new RegExp(`^${src}$`, "i") };
  });
}

function segmentMatches(seg: Segment, token: string): boolean {
  const t = token.trim();
  if (!t) return false;
  if (seg.kind === "any") return true;
  if (seg.kind === "date") return isDateToken(t);
  if (seg.kind === "literal") return t.toLowerCase() === seg.value;
  return seg.re.test(t);
}

/**
 * True when `name` follows `pattern`. Parts are split on "_" and trimmed; literal
 * parts compare case-insensitively; a free placeholder may span several parts
 * ("Wanita_25-34"); extra trailing parts (e.g. "_v2") are allowed.
 */
export function matchesNamingPattern(name: string, pattern: string | null | undefined = DEFAULT_NAMING_PATTERN): boolean {
  const segs = parseNamingPattern(pattern);
  if (!segs) return true;
  const parts = name
    .split("_")
    .map((p) => p.trim())
    .filter(Boolean);
  const go = (si: number, pi: number): boolean => {
    if (si === segs.length) return true; // trailing extras allowed
    const seg = segs[si]!;
    const remainingSegs = segs.length - si - 1;
    const maxTake = seg.kind === "any" ? parts.length - pi - remainingSegs : 1;
    for (let take = 1; take <= maxTake; take++) {
      if (pi + take > parts.length) break;
      if (segmentMatches(seg, parts.slice(pi, pi + take).join("_")) && go(si + 1, pi + take)) return true;
    }
    return false;
  };
  return go(0, 0);
}

const EXAMPLE_VALUE: Record<string, string> = { objektif: "Sales", objective: "Sales", audiens: "Wanita25-34", audience: "Wanita25-34" };

/** Example name for a pattern, e.g. "Sales_Wanita25-34_202612". */
export function namingExample(pattern: string | null | undefined, dateIso: string): string {
  const segs = (pattern ?? "").trim() ? pattern! : DEFAULT_NAMING_PATTERN;
  const ym = dateIso.slice(0, 7).replace("-", "");
  return segs
    .split("_")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) =>
      p.replace(/\{([^{}]+)\}/g, (_, raw: string) => {
        const key = raw.trim().toLowerCase();
        if (DATE_PLACEHOLDERS.has(key)) return ym;
        return EXAMPLE_VALUE[key] ?? raw.trim().replace(/\s+/g, "");
      }),
    )
    .join("_");
}

// ── rules ─────────────────────────────────────────────────────

/** Run all rules for one platform. Sorted: CRITICAL first, then biggest saving. */
export function runAudit(input: AuditInput, opts: AuditOptions = {}): AuditFinding[] {
  const currency = opts.currency ?? "IDR";
  const scale = moneyScaleFor(currency);
  const T = AUDIT_THRESHOLDS;
  const m = (idr: number) => idr * scale;
  const money = (v: number) => formatCurrency(v, currency);
  const nonConv = opts.nonConversionResultTypes ?? DEFAULT_NON_CONVERSION_RESULT_TYPES;
  const pattern = opts.namingPattern?.trim() ? opts.namingPattern.trim() : DEFAULT_NAMING_PATTERN;
  const { from, to } = input.window;
  const rows = input.rows.filter((r) => r.date >= from && r.date <= to);
  const isConvType = (t: string | null) => t != null && !nonConv.has(t);

  const out: AuditFinding[] = [];
  const push = (f: Omit<AuditFinding, "category" | "fingerprint">) =>
    out.push({ ...f, category: RULE_CATEGORY[f.rule], fingerprint: fingerprintOf(f.rule, f.entityType, f.entityId) });

  // Campaign conversion flag: any conversion result type; with no result type at
  // all, fall back to the objective (awareness objectives are not conversion).
  const typesByCampaign = new Map<string, Set<string | null>>();
  for (const r of rows) {
    if (!r.campaignId) continue;
    const set = typesByCampaign.get(r.campaignId) ?? new Set();
    set.add(r.resultType);
    typesByCampaign.set(r.campaignId, set);
  }
  const campaignsById = new Map(input.campaigns.map((c) => [c.id, c]));
  const conversionCampaign = new Map<string, boolean>();
  for (const c of input.campaigns) {
    const types = [...(typesByCampaign.get(c.id) ?? [])];
    const known = types.filter((t): t is string => t != null);
    conversionCampaign.set(c.id, known.length > 0 ? known.some(isConvType) : !AWARENESS_OBJECTIVE.test(c.objective));
  }
  const rowIsConversion = (r: AuditRow) =>
    r.resultType != null ? isConvType(r.resultType) : r.campaignId ? (conversionCampaign.get(r.campaignId) ?? false) : false;

  const byCampaign = new Map<string, Totals>();
  const byAdSet = new Map<string, Totals>();
  const byAd = new Map<string, Totals>();
  const adsSpendByCampaign = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const conv = rowIsConversion(r);
    const bump = (map: Map<string, Totals>, id: string | null) => {
      if (!id) return;
      const t = map.get(id) ?? zero();
      add(t, r, conv);
      map.set(id, t);
    };
    bump(byCampaign, r.campaignId);
    bump(byAdSet, r.adSetId);
    bump(byAd, r.adId);
    if (r.campaignId && r.adId && r.spend > 0) {
      const m2 = adsSpendByCampaign.get(r.campaignId) ?? new Map<string, number>();
      m2.set(r.adId, (m2.get(r.adId) ?? 0) + r.spend);
      adsSpendByCampaign.set(r.campaignId, m2);
    }
  }

  const activeCampaigns = input.campaigns.filter((c) => isActiveStatus(c.status));
  const activeCampaignIds = new Set(activeCampaigns.map((c) => c.id));
  const activeAdSets = input.adSets.filter((s) => isActiveStatus(s.status) && activeCampaignIds.has(s.campaignId));
  const adSetsByCampaign = new Map<string, AuditAdSet[]>();
  for (const s of input.adSets) adSetsByCampaign.set(s.campaignId, [...(adSetsByCampaign.get(s.campaignId) ?? []), s]);
  const adsById = new Map(input.ads.map((a) => [a.id, a]));

  // 1. WASTED_SPEND: conversion campaign / ad set spending without results
  {
    const t = T.WASTED_SPEND;
    const flagged = new Set<string>();
    for (const c of activeCampaigns) {
      const tot = byCampaign.get(c.id);
      if (!tot || !conversionCampaign.get(c.id) || tot.results > 0 || tot.spend < m(t.minSpend)) continue;
      flagged.add(c.id);
      push({
        rule: "WASTED_SPEND",
        severity: tot.spend >= m(t.criticalSpend) ? "CRITICAL" : "WARNING",
        entityType: "CAMPAIGN",
        entityId: c.id,
        entityName: c.name,
        metric: "spend",
        current: tot.spend,
        expected: 0,
        estSaving: tot.spend,
        message: `Kampanye "${c.name}" menghabiskan ${money(tot.spend)} dalam ${T.windowDays} hari tanpa satu pun hasil.`,
        recommendation: "Jeda kampanye ini atau cek event konversi, halaman tujuan, dan target audiens sebelum menambah anggaran.",
      });
    }
    for (const s of activeAdSets) {
      const tot = byAdSet.get(s.id);
      if (!tot || flagged.has(s.campaignId) || !conversionCampaign.get(s.campaignId)) continue;
      if (tot.results > 0 || tot.spend < m(t.minSpend)) continue;
      push({
        rule: "WASTED_SPEND",
        severity: tot.spend >= m(t.criticalSpend) ? "CRITICAL" : "WARNING",
        entityType: "ADSET",
        entityId: s.id,
        entityName: s.name,
        metric: "spend",
        current: tot.spend,
        expected: 0,
        estSaving: tot.spend,
        message: `Ad set "${s.name}" menghabiskan ${money(tot.spend)} dalam ${T.windowDays} hari tanpa hasil, padahal ad set lain di kampanye yang sama menghasilkan.`,
        recommendation: "Jeda ad set ini dan pindahkan anggarannya ke ad set yang sudah menghasilkan.",
      });
    }
  }

  // 2. BUDGET_PACING: average daily spend vs daily budget
  {
    const t = T.BUDGET_PACING;
    for (const c of activeCampaigns) {
      const setBudget = (adSetsByCampaign.get(c.id) ?? [])
        .filter((s) => isActiveStatus(s.status))
        .reduce((sum, s) => sum + (s.dailyBudget ?? 0), 0);
      const budget = c.dailyBudget && c.dailyBudget > 0 ? c.dailyBudget : setBudget > 0 ? setBudget : null;
      if (budget == null || budget < m(t.minDailyBudget)) continue;
      const start = c.startTime && c.startTime > from ? c.startTime : from;
      const days = start > to ? 0 : daysBetween(start, to);
      if (days < t.minDays) continue;
      const spend = byCampaign.get(c.id)?.spend ?? 0;
      const avg = spend / days;
      const ratio = avg / budget;
      const pct = formatNumber(ratio * 100);
      if (ratio > t.over) {
        push({
          rule: "BUDGET_PACING",
          severity: ratio > t.severeOver ? "CRITICAL" : "WARNING",
          entityType: "CAMPAIGN",
          entityId: c.id,
          entityName: c.name,
          metric: "pacing",
          current: avg,
          expected: budget,
          estSaving: (avg - budget) * days,
          message: `Belanja harian kampanye "${c.name}" rata-rata ${money(avg)}, ${pct}% dari budget harian ${money(budget)}.`,
          recommendation: "Cek perubahan budget dan aturan otomatis. Kalau belanja di atas budget disengaja, naikkan budget resmi supaya laporan dan pacing sesuai.",
        });
      } else if (ratio < t.under) {
        push({
          rule: "BUDGET_PACING",
          severity: ratio < t.severeUnder ? "WARNING" : "INFO",
          entityType: "CAMPAIGN",
          entityId: c.id,
          entityName: c.name,
          metric: "pacing",
          current: avg,
          expected: budget,
          estSaving: 0,
          message: `Kampanye "${c.name}" hanya membelanjakan rata-rata ${money(avg)} per hari, ${pct}% dari budget harian ${money(budget)}.`,
          recommendation: "Cek batas bid, ukuran audiens, dan status review iklan. Kalau audiens terlalu sempit, perluas target atau turunkan budget ke angka yang realistis.",
        });
      }
    }
  }

  // 3. CREATIVE_VARIETY: active ad set with fewer than 2 active ads
  if (input.ads.length > 0) {
    const t = T.CREATIVE_VARIETY;
    for (const s of activeAdSets) {
      const spend = byAdSet.get(s.id)?.spend ?? 0;
      if (spend < m(t.minSpend)) continue;
      const activeAds = input.ads.filter((a) => a.adSetId === s.id && isActiveStatus(a.status)).length;
      if (activeAds >= t.minActiveAds) continue;
      push({
        rule: "CREATIVE_VARIETY",
        severity: spend >= m(t.warningSpend) ? "WARNING" : "INFO",
        entityType: "ADSET",
        entityId: s.id,
        entityName: s.name,
        metric: "activeAds",
        current: activeAds,
        expected: t.minActiveAds,
        estSaving: 0,
        message: `Ad set "${s.name}" hanya punya ${activeAds} materi aktif dengan belanja ${money(spend)} dalam ${T.windowDays} hari.`,
        recommendation: "Tambahkan 2 sampai 3 variasi materi (visual, hook, atau format berbeda) supaya platform bisa memilih yang paling efektif.",
      });
    }
  }

  // 4. LOW_CTR: ad CTR below half the account median with meaningful spend
  {
    const t = T.LOW_CTR;
    const eligible = [...byAd.entries()].filter(([, v]) => v.impressions >= t.minImpressions);
    if (eligible.length >= t.minAdsForMedian) {
      const med = median(eligible.map(([, v]) => adCtr(v.linkClicks, v.impressions)));
      if (med > 0) {
        for (const [adId, v] of eligible) {
          const ad = adsById.get(adId);
          if (!ad || !isActiveStatus(ad.status) || v.spend < m(t.minSpend)) continue;
          const ctr = adCtr(v.linkClicks, v.impressions);
          if (ctr >= med * t.ratio) continue;
          push({
            rule: "LOW_CTR",
            severity: ctr < med * t.severeRatio && v.spend >= m(t.criticalSpend) ? "CRITICAL" : "WARNING",
            entityType: "AD",
            entityId: adId,
            entityName: ad.name,
            metric: "ctr",
            current: ctr,
            expected: med,
            estSaving: v.spend * (1 - safeDiv(ctr, med)),
            message: `CTR iklan "${ad.name}" ${formatNumber(ctr, 2)}%, kurang dari separuh median akun ${formatNumber(med, 2)}%, dengan belanja ${money(v.spend)}.`,
            recommendation: "Matikan iklan ini atau ganti materinya. Alihkan anggaran ke iklan dengan CTR di atas median.",
          });
        }
      }
    }
  }

  // 5. SPEND_CONCENTRATION: one ad takes more than 60% of a campaign's spend
  {
    const t = T.SPEND_CONCENTRATION;
    for (const c of activeCampaigns) {
      const spends = adsSpendByCampaign.get(c.id);
      if (!spends || spends.size < t.minAds) continue;
      const total = [...spends.values()].reduce((a, b) => a + b, 0);
      if (total < m(t.minSpend)) continue;
      const [topId, topSpend] = [...spends.entries()].sort((a, b) => b[1] - a[1])[0]!;
      const share = topSpend / total;
      if (share <= t.share) continue;
      const adName = adsById.get(topId)?.name ?? topId;
      push({
        rule: "SPEND_CONCENTRATION",
        severity: share > t.severeShare ? "WARNING" : "INFO",
        entityType: "CAMPAIGN",
        entityId: c.id,
        entityName: c.name,
        metric: "topAdShare",
        current: share * 100,
        expected: t.share * 100,
        estSaving: 0,
        message: `Iklan "${adName}" menyerap ${formatNumber(share * 100)}% belanja kampanye "${c.name}".`,
        recommendation: "Siapkan materi pengganti sebelum iklan ini jenuh. Uji 2 variasi baru di ad set terpisah supaya hasil kampanye tidak bergantung pada satu iklan.",
      });
    }
  }

  // 6. TRACKING_MISSING: sales objective but no purchase value recorded
  {
    const t = T.TRACKING_MISSING;
    for (const c of activeCampaigns) {
      if (!isSalesObjective(c.objective)) continue;
      const tot = byCampaign.get(c.id);
      if (!tot || tot.spend < m(t.minSpend)) continue;
      if (tot.purchaseValue != null && tot.purchaseValue > 0) continue;
      push({
        rule: "TRACKING_MISSING",
        severity: tot.spend >= m(t.criticalSpend) ? "CRITICAL" : "WARNING",
        entityType: "CAMPAIGN",
        entityId: c.id,
        entityName: c.name,
        metric: "purchaseValue",
        current: tot.purchaseValue ?? 0,
        expected: null,
        estSaving: 0,
        message: `Kampanye penjualan "${c.name}" belanja ${money(tot.spend)} tetapi nilai pembelian tidak tercatat.`,
        recommendation: "Cek pixel atau Conversions API, event Purchase beserta parameter value dan currency. Tanpa nilai pembelian, ROAS tidak bisa dihitung dan optimasi berjalan buta.",
      });
    }
  }

  // 7. SEGMENT_WASTE: age × gender segments spending without results
  {
    const t = T.SEGMENT_WASTE;
    const seg = new Map<string, { age: string; gender: string; spend: number; results: number }>();
    let accountResults = 0;
    for (const d of input.demographics) {
      if (d.campaignId && !conversionCampaign.get(d.campaignId)) continue;
      if (d.campaignId && !campaignsById.has(d.campaignId)) continue;
      const key = `${d.age}|${d.gender}`;
      const cur = seg.get(key) ?? { age: d.age, gender: d.gender, spend: 0, results: 0 };
      cur.spend += d.spend;
      cur.results += d.results;
      seg.set(key, cur);
      accountResults += d.results;
    }
    if (accountResults >= t.minAccountResults) {
      for (const [key, s] of seg) {
        if (s.results > 0 || s.spend < m(t.minSpend)) continue;
        const label = `${s.age} · ${GENDER_LABEL[s.gender] ?? s.gender}`;
        push({
          rule: "SEGMENT_WASTE",
          severity: s.spend >= m(t.criticalSpend) ? "CRITICAL" : "WARNING",
          entityType: "SEGMENT",
          entityId: key,
          entityName: label,
          metric: "spend",
          current: s.spend,
          expected: 0,
          estSaving: s.spend,
          message: `Segmen ${label} menyerap ${money(s.spend)} tanpa hasil, padahal akun mencatat ${formatNumber(accountResults)} hasil dari segmen lain.`,
          recommendation: "Kecualikan segmen ini dari target, atau buat ad set terpisah dengan materi khusus kalau segmen ini memang penting untuk bisnis.",
        });
      }
    }
  }

  // 8. HIGH_FREQUENCY: ad set frequency above 4 in the window
  {
    const t = T.HIGH_FREQUENCY;
    for (const s of activeAdSets) {
      const tot = byAdSet.get(s.id);
      if (!tot || tot.impressions < t.minImpressions) continue;
      const freq = frequency(tot.impressions, tot.reach);
      if (freq <= t.max) continue;
      push({
        rule: "HIGH_FREQUENCY",
        severity: freq > t.critical ? "CRITICAL" : "WARNING",
        entityType: "ADSET",
        entityId: s.id,
        entityName: s.name,
        metric: "frequency",
        current: freq,
        expected: t.max,
        estSaving: 0,
        message: `Frekuensi ad set "${s.name}" mencapai ${formatNumber(freq, 1)} dalam ${T.windowDays} hari. Orang yang sama melihat iklan terlalu sering.`,
        recommendation: "Perluas audiens, tambahkan materi baru, atau pasang batas frekuensi.",
      });
    }
  }

  // 9. NAMING: active campaign names that break the client convention
  {
    const example = namingExample(pattern, to);
    for (const c of activeCampaigns) {
      if (matchesNamingPattern(c.name, pattern)) continue;
      push({
        rule: "NAMING",
        severity: "INFO",
        entityType: "CAMPAIGN",
        entityId: c.id,
        entityName: c.name,
        metric: "naming",
        current: null,
        expected: null,
        estSaving: 0,
        message: `Nama kampanye "${c.name}" tidak mengikuti pola ${pattern}.`,
        recommendation: `Ganti nama mengikuti pola, misalnya "${example}", supaya kampanye mudah difilter dan dibaca di laporan.`,
      });
    }
  }

  // 10. SETUP_INCOMPLETE: active campaign without budget or start date
  for (const c of activeCampaigns) {
    const hasBudget =
      (c.dailyBudget ?? 0) > 0 || (adSetsByCampaign.get(c.id) ?? []).some((s) => isActiveStatus(s.status) && (s.dailyBudget ?? 0) > 0);
    const hasStart = Boolean(c.startTime);
    if (hasBudget && hasStart) continue;
    const missing = [!hasBudget ? "budget harian" : null, !hasStart ? "tanggal mulai" : null].filter(Boolean).join(" dan ");
    push({
      rule: "SETUP_INCOMPLETE",
      severity: !hasBudget && !hasStart ? "WARNING" : "INFO",
      entityType: "CAMPAIGN",
      entityId: c.id,
      entityName: c.name,
      metric: "setup",
      current: null,
      expected: null,
      estSaving: 0,
      message: `Kampanye aktif "${c.name}" tidak punya ${missing}.`,
      recommendation: !hasBudget
        ? "Isi budget harian di kampanye atau ad set. Kalau memakai budget total, pastikan tanggal selesai terisi supaya pacing bisa dipantau."
        : "Isi tanggal mulai supaya pacing dan laporan periode bisa dihitung.",
    });
  }

  return out.sort(
    (a, b) => auditSeverityRank(b.severity) - auditSeverityRank(a.severity) || b.estSaving - a.estSaving || a.rule.localeCompare(b.rule),
  );
}

export function auditSeverityRank(s: AuditSeverity): number {
  return s === "CRITICAL" ? 2 : s === "WARNING" ? 1 : 0;
}

/** 100 − Σ weight per severity, floor 0. */
export function auditScore(findings: readonly { severity: AuditSeverity }[]): number {
  const w = AUDIT_THRESHOLDS.SCORE_WEIGHT;
  const penalty = findings.reduce((sum, f) => sum + w[f.severity], 0);
  return Math.max(0, 100 - penalty);
}

// ── review carry-over ─────────────────────────────────────────

export type FindingStatus = "OPEN" | "ACCEPTED" | "DISMISSED" | "DONE";
export type FindingReview = {
  status: FindingStatus;
  assigneeId: string | null;
  note: string | null;
  reviewedById: string | null;
  reviewedAt: Date | null;
};
export type PreviousFinding = FindingReview & { platform: string; fingerprint: string };
export type MergedFinding<T> = T & FindingReview & { isNew: boolean; reopened: boolean };

const NOTE_MAX = 1000;

/** Note stored on a finding that was marked done but showed up again. */
export function reopenNote(doneAt: Date | null, previousNote: string | null): string {
  const when = doneAt ? ` pada ${formatDate(doneAt)}` : "";
  const prev = previousNote?.trim() ? ` Catatan sebelumnya: ${previousNote.trim()}` : "";
  return `Muncul lagi di audit terbaru setelah ditandai selesai${when}.${prev}`.slice(0, NOTE_MAX);
}

/**
 * Carry review state from the previous audit to the new findings (matched by
 * platform + fingerprint). OPEN/ACCEPTED/DISMISSED keep status, PIC, note and
 * reviewer. DONE that reappears reopens as OPEN, keeps the PIC and gets a note.
 */
export function mergeFindingReviews<T extends { platform: string; fingerprint: string }>(
  prev: readonly PreviousFinding[],
  next: readonly T[],
): MergedFinding<T>[] {
  const byKey = new Map(prev.map((p) => [`${p.platform}|${p.fingerprint}`, p]));
  return next.map((n) => {
    const p = byKey.get(`${n.platform}|${n.fingerprint}`);
    if (!p) return { ...n, status: "OPEN", assigneeId: null, note: null, reviewedById: null, reviewedAt: null, isNew: true, reopened: false };
    if (p.status === "DONE")
      return { ...n, status: "OPEN", assigneeId: p.assigneeId, note: reopenNote(p.reviewedAt, p.note), reviewedById: null, reviewedAt: null, isNew: false, reopened: true };
    return {
      ...n,
      status: p.status,
      assigneeId: p.assigneeId,
      note: p.note,
      reviewedById: p.reviewedById,
      reviewedAt: p.reviewedAt,
      isNew: false,
      reopened: false,
    };
  });
}
