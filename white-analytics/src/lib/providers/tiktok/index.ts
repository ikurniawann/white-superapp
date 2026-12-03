/**
 * TikTok posting app (Login Kit + Content Posting API). Real when the client
 * key + secret are set and we are not inside a demo client; mock otherwise.
 * Separate from TikTok Ads (TIKTOK_ADS_*), which is another TikTok app.
 */
import { inDemoMode } from "@/lib/demo-mode";
import { PRIVACY_SELF_ONLY } from "./request";

export { mockCreatorInfo, MOCK_TIKTOK_CREATOR } from "./mock";
export {
  externalIdAfterTikTokFailure,
  pendingPublishIdOf,
  publishTikTok,
  queryCreatorInfo,
  TikTokPendingPublishError,
} from "./real";
export {
  decodePendingPublishId,
  encodePendingPublishId,
  PRIVACY_SELF_ONLY,
  TIKTOK_PRIVACY_LEVELS,
  TIKTOK_SCOPES,
} from "./request";
export type * from "./types";

export function isTikTokConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !inDemoMode() && Boolean(env.TIKTOK_CLIENT_KEY && env.TIKTOK_CLIENT_SECRET);
}

export function tiktokClientCredentials(env: Record<string, string | undefined> = process.env): {
  clientKey: string;
  clientSecret: string;
} {
  return { clientKey: env.TIKTOK_CLIENT_KEY ?? "", clientSecret: env.TIKTOK_CLIENT_SECRET ?? "" };
}

/** Level used when a post has no privacy choice. Keep SELF_ONLY until the app passes TikTok's audit. */
export function tiktokPrivacyPreference(env: Record<string, string | undefined> = process.env): string {
  return env.TIKTOK_PRIVACY_LEVEL?.trim() || PRIVACY_SELF_ONLY;
}
