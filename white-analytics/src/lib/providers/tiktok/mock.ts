/** Deterministic TikTok creator info for demo clients and unconfigured workspaces. Never touches the network. */
import { TIKTOK_PRIVACY_LEVELS } from "./request";
import type { TikTokCreatorOptions } from "./types";

export const MOCK_TIKTOK_CREATOR: TikTokCreatorOptions = {
  username: null,
  nickname: null,
  avatarUrl: null,
  privacyOptions: [...TIKTOK_PRIVACY_LEVELS],
  commentDisabled: false,
  duetDisabled: false,
  stitchDisabled: false,
  maxVideoSec: 600,
};

export function mockCreatorInfo(username?: string | null): TikTokCreatorOptions {
  return {
    ...MOCK_TIKTOK_CREATOR,
    privacyOptions: [...MOCK_TIKTOK_CREATOR.privacyOptions],
    username: username ?? null,
  };
}
