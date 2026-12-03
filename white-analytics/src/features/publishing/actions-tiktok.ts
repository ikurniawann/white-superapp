"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { fail, isProviderError, ok, type ActionResult } from "@/lib/action-result";
import { getConnectionToken } from "@/lib/connections";
import { withClientMode } from "@/lib/client-mode";
import { isDemoConnectionId } from "@/lib/providers/meta-oauth";
import {
  isTikTokConfigured,
  mockCreatorInfo,
  queryCreatorInfo,
  type TikTokCreatorOptions,
} from "@/lib/providers/tiktok";
import { mergeCreatorOptions } from "@/lib/providers/tiktok/request";
import { resolvePublishingAccess } from "@/features/publishing/access";
import { t } from "@/i18n/id";

const inputSchema = z.object({
  clientId: z.string().min(1),
  accountIds: z.array(z.string().min(1)).min(1).max(10),
});

export type TikTokCreatorResult = { options: TikTokCreatorOptions; simulated: boolean };

/**
 * Creator settings for the selected TikTok accounts (creator_info/query):
 * privacy levels, disabled interactions and max video length, merged so they
 * hold for every account. Demo clients, unconfigured workspaces and accounts
 * without a real TikTok connection get the mock answer.
 */
export async function getTikTokCreatorOptions(input: {
  clientId: string;
  accountIds: string[];
}): Promise<ActionResult<TikTokCreatorResult>> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return fail(t.errors.VALIDATION, "VALIDATION");
  const { clientId, accountIds } = parsed.data;
  const access = await resolvePublishingAccess(clientId);
  if (!access || access.role === "VIEWER") return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");

  return withClientMode({ id: clientId }, async () => {
    const accounts = await db.socialAccount.findMany({
      where: { id: { in: accountIds }, clientId, platform: "TIKTOK", isCompetitor: false },
      select: { username: true, connectionId: true, connection: { select: { accountId: true } } },
    });
    if (accounts.length === 0) return fail(t.errors.NOT_FOUND, "NOT_FOUND");

    try {
      let simulated = false;
      const list: TikTokCreatorOptions[] = [];
      for (const acc of accounts) {
        const linked = Boolean(acc.connection && !isDemoConnectionId(acc.connection.accountId));
        const resolved = isTikTokConfigured() && linked ? await getConnectionToken(acc.connectionId) : null;
        if (resolved) list.push(await queryCreatorInfo(resolved.token));
        else {
          simulated = true;
          list.push(mockCreatorInfo(acc.username));
        }
      }
      return ok({ options: mergeCreatorOptions(list)!, simulated });
    } catch (e) {
      return fail(
        isProviderError(e) ? `${t.errors[e.code]} (${e.message})` : t.errors.UNKNOWN,
        isProviderError(e) ? e.code : undefined,
      );
    }
  });
}
