/**
 * OpenRouter adapter contract — strategic insight generation.
 * The payload is a compact, pre-aggregated KPI snapshot built by
 * `features/reports/insights.ts`; adapters never query the DB themselves.
 */

export type InsightModule = "OVERVIEW" | "SOCIAL" | "SEO" | "ADS";
export type InsightLanguage = "id" | "en";

export type InsightRangeInfo = {
  /** ISO date YYYY-MM-DD */
  from: string;
  to: string;
  /** inclusive day count */
  days: number;
  prevFrom: string;
  prevTo: string;
};

export type InsightTopPost = {
  platform: string;
  caption: string;
  type: string;
  engagements: number;
  likes: number;
  comments: number;
};

export type InsightSocialData = {
  followers: number;
  followerGrowth: number;
  followerGrowthPct: number | null;
  engagementRate: number;
  engagementRateDeltaPct: number | null;
  posts: number;
  reach: number;
  reachDeltaPct: number | null;
  topPosts: InsightTopPost[];
};

export type InsightTopQuery = {
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

export type InsightSeoData = {
  clicks: number;
  clicksDeltaPct: number | null;
  impressions: number;
  impressionsDeltaPct: number | null;
  ctr: number;
  position: number;
  positionDeltaAbs: number;
  health: number | null;
  topQueries: InsightTopQuery[];
};

export type InsightCampaign = {
  /** ads channel; absent in older payloads */
  platform?: string;
  name: string;
  objective: string;
  spend: number;
  results: number;
  resultType: string | null;
  cpr: number;
};

/** One ads channel in the period (META, GOOGLE, TIKTOK, SHOPEE). */
export type InsightAdsChannel = {
  platform: string;
  spend: number;
  /** conversion results only */
  results: number;
  /** null when the channel has no conversion results */
  cpr: number | null;
  roas: number | null;
  /** percent of total ad spend, 0–100 */
  share: number;
};

export type InsightAdsData = {
  currency: string;
  spend: number;
  spendDeltaPct: number | null;
  results: number;
  resultsDeltaPct: number | null;
  cpr: number;
  cprDeltaPct: number | null;
  ctr: number;
  cpm: number;
  roas: number | null;
  /** per channel, biggest spend first; absent in payloads stored before multi-channel */
  byPlatform?: InsightAdsChannel[];
  campaigns: InsightCampaign[];
};

/** Modules not selected for the insight are simply absent. */
export type InsightPayload = {
  social?: InsightSocialData;
  seo?: InsightSeoData;
  ads?: InsightAdsData;
};

export type GenerateInsightInput = {
  module: InsightModule;
  language: InsightLanguage;
  clientName: string;
  range: InsightRangeInfo;
  data: InsightPayload;
};

/** ADS_AUDIT: one audit finding as sent to the AI review (no ids, no PII). */
export type AuditReviewFinding = {
  platform: string;
  category: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  rule: string;
  entity: string;
  message: string;
  recommendation: string;
  /** avoidable spend in account currency */
  estSaving: number;
  /** review status: OPEN | ACCEPTED (DISMISSED/DONE are left out by the caller) */
  status: string;
};

export type AuditReviewInput = {
  clientName: string;
  currency: string;
  /** 0–100 */
  score: number;
  /** ISO dates YYYY-MM-DD */
  window: { from: string; to: string };
  findings: AuditReviewFinding[];
};

export type InsightProvider = {
  /** provider id for logging */
  id: string;
  /** model id stored on AiInsight rows ("mock" for the template adapter) */
  model: string;
  /** Returns a markdown string (headings + lists + **bold**), never HTML. */
  generateInsight(input: GenerateInsightInput): Promise<string>;
  /** ADS_AUDIT: markdown with "## Ringkasan audit" and "## 5 aksi prioritas" (1.–5.). */
  generateAuditReview(input: AuditReviewInput): Promise<string>;
};
