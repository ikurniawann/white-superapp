"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { withClientMode } from "@/lib/client-mode";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { requireClientAccess } from "@/lib/rbac";
import { t } from "@/i18n/id";
import type { InsightCadence } from "./auto-insight-schedule";

const cadenceSchema = z.enum(["OFF", "WEEKLY", "MONTHLY"]);

/** Managers/admins pick how often the automatic analysis runs (Mati/Mingguan/Bulanan). */
async function updateAutoInsightCadenceInner(
  slug: string,
  cadence: InsightCadence,
): Promise<ActionResult<{ cadence: InsightCadence }>> {
  const { client, canManage } = await requireClientAccess(slug);
  if (!canManage) return fail(t.errors.UNAUTHORIZED, "UNAUTHORIZED");
  const parsed = cadenceSchema.safeParse(cadence);
  if (!parsed.success) return fail(t.errors.VALIDATION, "VALIDATION");
  await db.client.update({ where: { id: client.id }, data: { autoInsight: parsed.data } });
  revalidatePath(`/clients/${slug}`);
  revalidatePath(`/clients/${slug}/settings`);
  revalidatePath("/");
  return ok({ cadence: parsed.data });
}

export async function updateAutoInsightCadence(
  ...args: Parameters<typeof updateAutoInsightCadenceInner>
): ReturnType<typeof updateAutoInsightCadenceInner> {
  return withClientMode({ slug: args[0] }, () => updateAutoInsightCadenceInner(...args));
}
