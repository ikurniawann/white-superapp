/**
 * TikTok Login Kit + Content Posting API v2: raw shapes we read and the
 * normalised values the app passes around. Every open.tiktokapis.com call
 * (except /v2/oauth/token/) answers { data, error: { code, message, log_id } }
 * where error.code "ok" means success.
 */

export type TikTokApiError = { code?: string; message?: string; log_id?: string };

export type TikTokEnvelope<T> = { data?: T; error?: TikTokApiError };

/** /v2/oauth/token/ answers flat JSON, with { error, error_description, log_id } on failure. */
export type TikTokTokenResponse = {
  access_token?: string;
  expires_in?: number;
  open_id?: string;
  refresh_token?: string;
  refresh_expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
  log_id?: string;
};

export type TikTokToken = {
  accessToken: string;
  refreshToken: string | null;
  /** seconds */
  expiresIn: number | null;
  openId: string | null;
  scopes: string[];
};

export type TikTokUserRaw = {
  open_id?: string;
  union_id?: string;
  avatar_url?: string;
  display_name?: string;
};

export type TikTokCreatorInfoRaw = {
  creator_avatar_url?: string;
  creator_username?: string;
  creator_nickname?: string;
  privacy_level_options?: string[];
  comment_disabled?: boolean;
  duet_disabled?: boolean;
  stitch_disabled?: boolean;
  max_video_post_duration_sec?: number;
};

/** creator_info/query, normalised. */
export type TikTokCreatorOptions = {
  username: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  privacyOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoSec: number | null;
};

export type TikTokPostStatusRaw = {
  status?: string;
  fail_reason?: string;
  /** Spelled this way in TikTok's API. */
  publicaly_available_post_id?: (string | number)[];
};

/**
 * Per-post TikTok settings chosen in the composer. `privacyLevel` null means
 * "not chosen": the publisher then uses TIKTOK_PRIVACY_LEVEL (default
 * SELF_ONLY) or the creator's first allowed level.
 */
export type TikTokPostSettings = {
  privacyLevel: string | null;
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
};

export type TikTokPostInfo = {
  title?: string;
  description?: string;
  privacy_level: string;
  disable_comment: boolean;
  disable_duet?: boolean;
  disable_stitch?: boolean;
  auto_add_music?: boolean;
};

export type TikTokVideoInitPayload = {
  post_info: TikTokPostInfo;
  source_info: { source: "PULL_FROM_URL"; video_url: string };
};

export type TikTokPhotoInitPayload = {
  post_info: TikTokPostInfo;
  source_info: { source: "PULL_FROM_URL"; photo_images: string[]; photo_cover_index: number };
  post_mode: "DIRECT_POST";
  media_type: "PHOTO";
};
