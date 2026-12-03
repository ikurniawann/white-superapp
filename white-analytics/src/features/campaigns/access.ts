import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/rbac";
import { AGE_MAX, AGE_MIN, HEADLINE_MAX, MAX_INTERESTS, MAX_LOCATIONS, PRIMARY_TEXT_MAX } from "./lib";

/** Write access for the campaign builder actions (shared by actions.ts and actions-templates.ts). */
export type Access = {
  userId: string;
  role: "ADMIN" | "MANAGER";
  client: {
    id: string;
    slug: string;
    currency: string;
    timezone: string;
    websiteUrl: string | null;
    adNamingPattern: string | null;
  };
};

/** RBAC in the data layer: only ADMIN or the client's MANAGER may write. */
export async function requireManager(clientId: string): Promise<Access | null> {
  const user = await getSessionUser();
  if (!user || !clientId) return null;
  const client = await db.client.findUnique({
    where: { id: clientId },
    select: { id: true, slug: true, currency: true, timezone: true, websiteUrl: true, adNamingPattern: true },
  });
  if (!client) return null;
  if (user.role === "ADMIN") return { userId: user.id, role: "ADMIN", client };
  const m = await db.clientMember.findUnique({
    where: { userId_clientId: { userId: user.id, clientId } },
    select: { role: true },
  });
  if (m?.role !== "MANAGER") return null;
  return { userId: user.id, role: "MANAGER", client };
}

export const audienceSchema = z.object({
  locations: z.array(z.string().trim().min(1).max(80)).max(MAX_LOCATIONS),
  ageMin: z.number().int().min(AGE_MIN).max(AGE_MAX),
  ageMax: z.number().int().min(AGE_MIN).max(AGE_MAX),
  genders: z.enum(["ALL", "MALE", "FEMALE"]),
  interests: z.array(z.string().trim().min(1).max(80)).max(MAX_INTERESTS),
});

export const creativeSchema = z.object({
  headline: z.string().max(HEADLINE_MAX * 2),
  primaryText: z.string().max(PRIMARY_TEXT_MAX * 2),
  cta: z.string().max(40),
  mediaUrl: z.string().max(2000).nullable(),
  linkUrl: z.string().trim().max(2000).optional(),
});
