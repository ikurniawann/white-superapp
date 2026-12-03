/**
 * Publisher adapter picker: real publisher when any platform has credentials
 * (Meta app for Instagram/Facebook, TikTok posting app for TikTok), otherwise
 * the deterministic mock (demo mode + DemoBanner in the UI). The scheduler
 * checks each target's platform with `isPublisherConfigured(platform)`.
 */
import "server-only";
import { lazyProvider } from "@/lib/providers/lazy";
import type { PublisherPlatform, SocialPublisher } from "./types";
import { mockPublisher } from "./mock";
import { realPublisher } from "./real";
import { inDemoMode } from "@/lib/demo-mode";
import { isTikTokConfigured } from "@/lib/providers/tiktok";

/** Without a platform: is any platform publishing for real? */
export function isPublisherConfigured(platform?: PublisherPlatform): boolean {
  if (inDemoMode()) return false;
  const meta = Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET);
  if (platform === "TIKTOK") return isTikTokConfigured();
  if (platform) return meta;
  return meta || isTikTokConfigured();
}

export const socialPublisher: SocialPublisher = lazyProvider(() => (isPublisherConfigured() ? realPublisher : mockPublisher));

export { mockPublisher };
export type * from "./types";
