/**
 * Pre-flight checklist (pure): `draftIssues` for every ad set plus the audit
 * rules that can be checked before launch (naming pattern, UTM on the
 * destination URL, at least 2 creatives per ad set, budget above the platform
 * minimum, dates). Also the UTM helper applied on save.
 */
import { adSetDailyBudgets, type AdSetVariant } from "./adsets";
import {
  draftIssues,
  filledCreatives,
  isObjective,
  minDailyBudget,
  type AdPlatformKey,
  type Creative,
  type DraftInput,
  type DraftIssue,
} from "./lib";
import { followsPattern, buildName, audienceToken } from "./naming";
import { c } from "./strings";

// ── UTM ──────────────────────────────────────────────────────

const UTM_SOURCE: Record<AdPlatformKey, string> = {
  META: "meta",
  GOOGLE: "google",
  TIKTOK: "tiktok",
  SHOPEE: "shopee",
};

/** Lower-case ASCII slug for `utm_campaign`. */
export function campaignSlug(name: string): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "kampanye"
  );
}

function parseHttpUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

export const isHttpUrl = (raw: string) => parseHttpUrl(raw) !== null;

/** True when the URL already carries `utm_source` (any value). */
export function hasUtm(raw: string): boolean {
  const u = parseHttpUrl(raw);
  return Boolean(u?.searchParams.has("utm_source"));
}

/**
 * Append `utm_source=<platform>&utm_medium=paid&utm_campaign=<slug>` unless the
 * URL already has `utm_source`. Empty or non-http input is returned unchanged.
 */
export function withUtm(raw: string, opts: { platform: AdPlatformKey; campaignName: string }): string {
  const u = parseHttpUrl(raw);
  if (!u || u.searchParams.has("utm_source")) return raw.trim();
  u.searchParams.set("utm_source", UTM_SOURCE[opts.platform]);
  if (!u.searchParams.has("utm_medium")) u.searchParams.set("utm_medium", "paid");
  if (!u.searchParams.has("utm_campaign"))
    u.searchParams.set("utm_campaign", campaignSlug(opts.campaignName));
  return u.toString();
}

/** Destination URL for one creative: its own link, else the client website. */
export const creativeLink = (cr: Creative, websiteUrl: string | null) =>
  (cr.linkUrl ?? "").trim() || (websiteUrl ?? "").trim();

/**
 * Fill empty links with the website and add UTM to every filled creative.
 * Shopee ads link to the shop listing, so they are left untouched.
 */
export function applyUtm(
  creatives: Creative[],
  opts: { platform: AdPlatformKey; campaignName: string; websiteUrl: string | null },
): Creative[] {
  if (opts.platform === "SHOPEE") return creatives;
  return creatives.map((cr) => {
    if (!cr.headline.trim() && !cr.primaryText.trim() && !cr.mediaUrl) return cr;
    const link = creativeLink(cr, opts.websiteUrl);
    return link ? { ...cr, linkUrl: withUtm(link, opts) } : cr;
  });
}

// ── issues across ad sets ────────────────────────────────────

const AD_SET_FIELDS = new Set(["audience", "creatives"]);

/** `draftIssues` for ad set 1 (the top-level fields) plus audience/creative issues of the other ad sets. */
export function allDraftIssues(
  d: DraftInput,
  adSets: AdSetVariant[],
  opts: { today: string; requireAdAccount: boolean },
): DraftIssue[] {
  const first = adSets[0];
  const main = draftIssues(first ? { ...d, audience: first.audience, creatives: first.creatives } : d, opts);
  const extra = adSets.slice(1).flatMap((a, k) => {
    const i = k + 1;
    return draftIssues({ ...d, audience: a.audience, creatives: a.creatives }, opts)
      .filter((x) => AD_SET_FIELDS.has(x.field) || x.field.startsWith("creative-"))
      .map((x): DraftIssue => ({ field: `adset-${i}`, message: c.preflight.adSetPrefix(i + 1, x.message) }));
  });
  return [...main, ...extra];
}

// ── checklist ────────────────────────────────────────────────

export type PreflightItem = {
  id: "complete" | "naming" | "utm" | "creatives" | "budget" | "dates";
  ok: boolean;
  /** `block` stops "Tandai siap"; `warn` is advice. */
  severity: "block" | "warn";
  label: string;
  detail: string | null;
};

export type PreflightInput = DraftInput & {
  platform: AdPlatformKey;
  adSets: AdSetVariant[];
  namingPattern: string | null;
  websiteUrl: string | null;
};

export function preflightChecklist(
  d: PreflightInput,
  opts: { today: string; requireAdAccount: boolean },
): PreflightItem[] {
  const issues = allDraftIssues(d, d.adSets, opts);
  const items: PreflightItem[] = [];

  items.push({
    id: "complete",
    ok: issues.length === 0,
    severity: "block",
    label: c.preflight.complete,
    detail: issues.length ? c.preflight.issuesLeft(issues.length) : null,
  });

  const badNames = [
    d.name,
    ...(d.adSets.length > 1 ? d.adSets.map((a) => a.name).filter(Boolean) : []),
  ].filter((n) => n.trim() && !followsPattern(n, d.namingPattern));
  const example = buildName(d.namingPattern, {
    objective: isObjective(d.objective) ? d.objective : "OUTCOME_TRAFFIC",
    audience: audienceToken(d.adSets[0]?.audience ?? d.audience),
    date: d.startDate || opts.today,
  });
  items.push({
    id: "naming",
    ok: Boolean(d.name.trim()) && badNames.length === 0,
    severity: "warn",
    label: c.preflight.naming,
    detail: badNames.length || !d.name.trim() ? c.preflight.namingExample(example) : null,
  });

  if (d.platform !== "SHOPEE") {
    const links = d.adSets
      .flatMap((a) => filledCreatives(a.creatives))
      .map((cr) => creativeLink(cr, d.websiteUrl));
    const missing = links.filter((l) => !l).length;
    const noUtm = links.filter((l) => l && !hasUtm(l)).length;
    items.push({
      id: "utm",
      ok: links.length > 0 && missing === 0 && noUtm === 0,
      severity: "warn",
      label: c.preflight.utm,
      detail: missing ? c.preflight.linkMissing : noUtm ? c.preflight.utmAuto : null,
    });
  }

  const thin = d.adSets.map((a, i) => ({ i, n: filledCreatives(a.creatives).length })).filter((x) => x.n < 2);
  items.push({
    id: "creatives",
    ok: thin.length === 0,
    severity: "warn",
    label: c.preflight.creatives,
    detail: thin.length ? thin.map((x) => c.preflight.adSetCreatives(x.i + 1, x.n)).join(" ") : null,
  });

  const min = minDailyBudget(d.currency, d.platform);
  const perAdSet = adSetDailyBudgets(d.dailyBudget, d.adSets.length ? d.adSets : [{ budgetShare: 1 }]);
  const low = perAdSet.map((b, i) => ({ b, i })).filter((x) => x.b < min);
  items.push({
    id: "budget",
    ok: low.length === 0,
    severity: "block",
    label: c.preflight.budget,
    detail: low.length
      ? c.preflight.budgetLow(
          min,
          d.currency,
          low.map((x) => x.i + 1),
        )
      : null,
  });

  const noStart = !d.startDate;
  items.push({
    id: "dates",
    ok: !noStart && Boolean(d.endDate),
    severity: noStart ? "block" : "warn",
    label: c.preflight.dates,
    detail: noStart ? c.issues.startRequired : !d.endDate ? c.preflight.noEnd : null,
  });

  return items;
}

/** Blocking items that fail. */
export const preflightBlockers = (items: PreflightItem[]) =>
  items.filter((i) => !i.ok && i.severity === "block");
