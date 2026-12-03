import "server-only";
import { db } from "@/lib/db";
import { matchDraftCampaigns } from "./lib";

/**
 * Link SUBMITTED drafts to the `AdCampaign` that the ads sync created for them
 * (same platform + external id), so the draft page can show actual results.
 * Called from the daily sync right after the ads sync. Returns links made.
 */
export async function linkSubmittedDrafts(clientId: string): Promise<number> {
  const drafts = await db.campaignDraft.findMany({
    where: { clientId, status: "SUBMITTED", simulated: false, adCampaignId: null, externalId: { not: null } },
    select: { id: true, platform: true, adAccountId: true, externalId: true },
  });
  if (!drafts.length) return 0;
  const campaigns = await db.adCampaign.findMany({
    where: {
      adAccount: { clientId, platform: { in: Array.from(new Set(drafts.map((d) => d.platform))) } },
      externalId: {
        in: drafts.flatMap((d) => (d.externalId ? [d.externalId, d.externalId.replace(/^act_/, "")] : [])),
      },
    },
    select: { id: true, externalId: true, adAccountId: true, adAccount: { select: { platform: true } } },
  });
  const matches = matchDraftCampaigns(
    drafts,
    campaigns.map((c) => ({
      id: c.id,
      externalId: c.externalId,
      adAccountId: c.adAccountId,
      platform: c.adAccount.platform,
    })),
  );
  let linked = 0;
  for (const [draftId, adCampaignId] of matches) {
    const r = await db.campaignDraft.updateMany({
      where: { id: draftId, adCampaignId: null },
      data: { adCampaignId },
    });
    linked += r.count;
  }
  return linked;
}
