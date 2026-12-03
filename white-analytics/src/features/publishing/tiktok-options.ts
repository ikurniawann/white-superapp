/**
 * TikTok settings per post (privacy level + allow comment/duet/stitch), pure
 * and client-safe. ContentPost has no per-platform options column, so the
 * settings ride inside the existing `utm` JSON under the `tiktok` key;
 * `parseUtm` reads only the utm_* keys and ignores it.
 */
import type { TikTokPostSettings } from "@/lib/providers/tiktok/types";
import type { Utm } from "./lib";

export type { TikTokPostSettings };

/** TikTok's posting guidelines: no privacy preselected, interactions off until the user turns them on. */
export const DEFAULT_TIKTOK_SETTINGS: TikTokPostSettings = {
  privacyLevel: null,
  allowComment: false,
  allowDuet: false,
  allowStitch: false,
};

export const TIKTOK_PRIVACY_LABEL: Record<string, string> = {
  PUBLIC_TO_EVERYONE: "Semua orang",
  MUTUAL_FOLLOW_FRIENDS: "Teman (saling mengikuti)",
  FOLLOWER_OF_CREATOR: "Pengikut",
  SELF_ONLY: "Hanya saya",
};

export function privacyLabel(level: string): string {
  return TIKTOK_PRIVACY_LABEL[level] ?? level;
}

/** Stored settings from a post's `utm` JSON, or null when the post has none. */
export function parseTikTokSettings(raw: unknown): TikTokPostSettings | null {
  if (!raw || typeof raw !== "object") return null;
  const v = (raw as Record<string, unknown>).tiktok;
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return {
    privacyLevel: typeof o.privacyLevel === "string" && o.privacyLevel ? o.privacyLevel : null,
    allowComment: o.allowComment === true,
    allowDuet: o.allowDuet === true,
    allowStitch: o.allowStitch === true,
  };
}

/** The value written to ContentPost.utm: utm keys plus `tiktok`, or undefined when both are empty. */
export function composeUtmJson(
  utm: Utm | undefined,
  tiktok: TikTokPostSettings | null | undefined,
): (Utm & { tiktok?: TikTokPostSettings }) | undefined {
  if (!utm && !tiktok) return undefined;
  return { ...(utm ?? {}), ...(tiktok ? { tiktok } : {}) };
}
