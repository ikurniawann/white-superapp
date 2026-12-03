/**
 * Which AdDailyInsight rows to sum so totals never double count.
 *
 * - Meta: ad-level rows only (`adId` set). Campaign or account rows from a CSV
 *   import may exist next to them and must stay out.
 * - Google Ads, TikTok Ads, Shopee Ads: every row with a campaign. The sync
 *   writes one disjoint set per campaign and day (ads when reported, otherwise
 *   the campaign itself, as Shopee and TikTok GMV Max do), replacing the window
 *   on each run, so nothing overlaps.
 *
 * Use as `AND: [LEAF_INSIGHT_WHERE]` so it never collides with a caller's own
 * `OR` or `adAccount` filter.
 */
import type { Prisma } from "@/generated/prisma/client";

export const LEAF_INSIGHT_WHERE: Prisma.AdDailyInsightWhereInput = {
  OR: [{ adId: { not: null } }, { campaignId: { not: null }, adAccount: { platform: { not: "META" } } }],
};
