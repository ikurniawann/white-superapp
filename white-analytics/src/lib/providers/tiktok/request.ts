/**
 * Pure request builders, parsers and mappers for TikTok Login Kit (OAuth v2)
 * and the Content Posting API v2 (Direct Post). No network, no env.
 *
 * Mirrors white-backend internal/publishing/adapter/providers/publisher/tiktok.go
 * and internal/integrations/adapter/providers/tiktokoauth. Endpoints and field
 * names were checked against developers.tiktok.com on 2026-12-03: Login Kit
 * for Web (authorize URL and params; the page lists no PKCE for web, so none
 * is sent), Client Access Token Management (client_credentials), Get User
 * Info, Query Creator Info, Video Direct Post, Photo Post, Get Post Status.
 * The code-exchange body and the OAuth error shape come from secondary
 * references; nothing here has run against a live TikTok app yet.
 */
import { ProviderError, type ProviderErrorCode } from "@/lib/action-result";
import type {
  TikTokApiError,
  TikTokCreatorInfoRaw,
  TikTokCreatorOptions,
  TikTokPhotoInitPayload,
  TikTokPostSettings,
  TikTokPostStatusRaw,
  TikTokToken,
  TikTokTokenResponse,
  TikTokVideoInitPayload,
} from "./types";

export const TIKTOK_PROVIDER = "tiktok";
export const TIKTOK_AUTH_URL = "https://www.tiktok.com/v2/auth/authorize/";
export const TIKTOK_API_BASE = "https://open.tiktokapis.com";
export const TIKTOK_TOKEN_URL = `${TIKTOK_API_BASE}/v2/oauth/token/`;
export const TIKTOK_SCOPES = ["user.info.basic", "video.publish", "video.upload"] as const;

export const TIKTOK_PATHS = {
  userInfo: "/v2/user/info/",
  creatorInfo: "/v2/post/publish/creator_info/query/",
  videoInit: "/v2/post/publish/video/init/",
  contentInit: "/v2/post/publish/content/init/",
  statusFetch: "/v2/post/publish/status/fetch/",
} as const;

export const TIKTOK_USER_FIELDS = ["open_id", "union_id", "avatar_url", "display_name"] as const;

/** The only level an unaudited app may post with. */
export const PRIVACY_SELF_ONLY = "SELF_ONLY";
export const TIKTOK_PRIVACY_LEVELS = [
  "PUBLIC_TO_EVERYONE",
  "MUTUAL_FOLLOW_FRIENDS",
  "FOLLOWER_OF_CREATOR",
  "SELF_ONLY",
] as const;

/** Status polling: every 5 s, 36 times (3 minutes). The endpoint allows 30 requests per minute. */
export const TIKTOK_POLL_INTERVAL_MS = 5_000;
export const TIKTOK_POLL_MAX = 36;

export const TIKTOK_TITLE_MAX = 2200; // video title, UTF-16 units
export const TIKTOK_PHOTO_DESC_MAX = 4000; // photo description, UTF-16 units
export const TIKTOK_PHOTO_MAX = 35;

// ── OAuth ─────────────────────────────────────────────────────

export function buildTikTokAuthUrl(opts: {
  clientKey: string;
  redirectUri: string;
  state: string;
  scopes?: readonly string[];
}): string {
  const url = new URL(TIKTOK_AUTH_URL);
  url.searchParams.set("client_key", opts.clientKey);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", (opts.scopes ?? TIKTOK_SCOPES).join(","));
  url.searchParams.set("redirect_uri", opts.redirectUri);
  url.searchParams.set("state", opts.state);
  return url.toString();
}

export function buildCodeExchangeBody(opts: {
  clientKey: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}): URLSearchParams {
  return new URLSearchParams({
    client_key: opts.clientKey,
    client_secret: opts.clientSecret,
    code: opts.code,
    grant_type: "authorization_code",
    redirect_uri: opts.redirectUri,
  });
}

export function buildRefreshBody(opts: {
  clientKey: string;
  clientSecret: string;
  refreshToken: string;
}): URLSearchParams {
  return new URLSearchParams({
    client_key: opts.clientKey,
    client_secret: opts.clientSecret,
    grant_type: "refresh_token",
    refresh_token: opts.refreshToken,
  });
}

export function buildClientCredentialsBody(opts: {
  clientKey: string;
  clientSecret: string;
}): URLSearchParams {
  return new URLSearchParams({
    client_key: opts.clientKey,
    client_secret: opts.clientSecret,
    grant_type: "client_credentials",
  });
}

/**
 * Token endpoint answer → token, or a ProviderError. invalid_grant (expired
 * or revoked code / refresh token) becomes TOKEN_EXPIRED so the UI asks the
 * user to reconnect.
 */
export function parseTokenResponse(status: number, body: TikTokTokenResponse | null): TikTokToken {
  if (status < 400 && body?.access_token && !body.error) {
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token || null,
      expiresIn: typeof body.expires_in === "number" ? body.expires_in : null,
      openId: body.open_id || null,
      scopes: (body.scope ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    };
  }
  const reason = body?.error || String(status);
  const code: ProviderErrorCode =
    reason === "invalid_grant" ? "TOKEN_EXPIRED" : status >= 500 ? "NETWORK" : "PERMISSION";
  throw new ProviderError(TIKTOK_PROVIDER, code, `TikTok menolak permintaan token (${reason}).`);
}

// ── creator info ──────────────────────────────────────────────

export function normalizeCreatorInfo(raw: TikTokCreatorInfoRaw | null | undefined): TikTokCreatorOptions {
  const sec = raw?.max_video_post_duration_sec;
  return {
    username: raw?.creator_username || null,
    nickname: raw?.creator_nickname || null,
    avatarUrl: raw?.creator_avatar_url || null,
    privacyOptions: (raw?.privacy_level_options ?? []).filter((v) => typeof v === "string" && v.length > 0),
    commentDisabled: raw?.comment_disabled === true,
    duetDisabled: raw?.duet_disabled === true,
    stitchDisabled: raw?.stitch_disabled === true,
    maxVideoSec: typeof sec === "number" && sec > 0 ? sec : null,
  };
}

/**
 * Options that hold for every selected TikTok account at once: privacy levels
 * all of them allow (in the first account's order), an interaction disabled
 * if any creator disabled it, and the shortest max duration.
 */
export function mergeCreatorOptions(list: TikTokCreatorOptions[]): TikTokCreatorOptions | null {
  if (list.length === 0) return null;
  const [first, ...rest] = list;
  const durations = list.map((o) => o.maxVideoSec).filter((v): v is number => v != null);
  return {
    username: list.length === 1 ? first!.username : null,
    nickname: list.length === 1 ? first!.nickname : null,
    avatarUrl: list.length === 1 ? first!.avatarUrl : null,
    privacyOptions: first!.privacyOptions.filter((p) => rest.every((o) => o.privacyOptions.includes(p))),
    commentDisabled: list.some((o) => o.commentDisabled),
    duetDisabled: list.some((o) => o.duetDisabled),
    stitchDisabled: list.some((o) => o.stitchDisabled),
    maxVideoSec: durations.length ? Math.min(...durations) : null,
  };
}

/**
 * Privacy level for a post. An explicit choice must be allowed by the
 * creator (never silently swapped for a more public one). Without a choice:
 * the preferred level (TIKTOK_PRIVACY_LEVEL) when allowed, else the first
 * level the creator allows.
 */
export function pickPrivacy(
  options: readonly string[],
  chosen: string | null | undefined,
  preferred: string | null | undefined = PRIVACY_SELF_ONLY,
): { ok: true; level: string } | { ok: false; reason: "not_allowed" | "none" } {
  if (chosen)
    return options.includes(chosen) ? { ok: true, level: chosen } : { ok: false, reason: "not_allowed" };
  if (preferred && options.includes(preferred)) return { ok: true, level: preferred };
  if (options.length === 0) return { ok: false, reason: "none" };
  return { ok: true, level: options[0]! };
}

/** disable_* flags: off when the composer turned the interaction off or the creator disabled it. */
export function interactionFlags(
  settings: Pick<TikTokPostSettings, "allowComment" | "allowDuet" | "allowStitch"> | null | undefined,
  creator: Pick<TikTokCreatorOptions, "commentDisabled" | "duetDisabled" | "stitchDisabled">,
): { disableComment: boolean; disableDuet: boolean; disableStitch: boolean } {
  return {
    disableComment: creator.commentDisabled || settings?.allowComment === false,
    disableDuet: creator.duetDisabled || settings?.allowDuet === false,
    disableStitch: creator.stitchDisabled || settings?.allowStitch === false,
  };
}

// ── init payloads ─────────────────────────────────────────────

export type TikTokMediaPlan = { kind: "video"; url: string } | { kind: "photo"; urls: string[] };

/** One video alone, or 1–35 photos. Anything else is rejected before any TikTok call. */
export function planTikTokMedia(media: readonly { url: string; kind: "IMAGE" | "VIDEO" }[]): TikTokMediaPlan {
  const videos = media.filter((m) => m.kind === "VIDEO");
  const images = media.filter((m) => m.kind !== "VIDEO");
  if (videos.length > 0 && media.length > 1)
    throw new ProviderError(
      TIKTOK_PROVIDER,
      "UNKNOWN",
      "TikTok hanya menerima satu video per post, tanpa foto tambahan.",
    );
  if (videos.length === 1) return { kind: "video", url: videos[0]!.url };
  if (images.length === 0)
    throw new ProviderError(
      TIKTOK_PROVIDER,
      "UNKNOWN",
      "TikTok membutuhkan satu video atau minimal satu foto.",
    );
  if (images.length > TIKTOK_PHOTO_MAX)
    throw new ProviderError(
      TIKTOK_PROVIDER,
      "UNKNOWN",
      `TikTok menerima maksimal ${TIKTOK_PHOTO_MAX} foto per post.`,
    );
  return { kind: "photo", urls: images.map((m) => m.url) };
}

export function buildVideoInitPayload(opts: {
  caption: string;
  privacyLevel: string;
  disableComment: boolean;
  disableDuet: boolean;
  disableStitch: boolean;
  videoUrl: string;
}): TikTokVideoInitPayload {
  return {
    post_info: {
      title: truncateUtf16(opts.caption, TIKTOK_TITLE_MAX),
      privacy_level: opts.privacyLevel,
      disable_comment: opts.disableComment,
      disable_duet: opts.disableDuet,
      disable_stitch: opts.disableStitch,
    },
    source_info: { source: "PULL_FROM_URL", video_url: opts.videoUrl },
  };
}

export function buildPhotoInitPayload(opts: {
  caption: string;
  privacyLevel: string;
  disableComment: boolean;
  photoUrls: string[];
}): TikTokPhotoInitPayload {
  return {
    post_info: {
      description: truncateUtf16(opts.caption, TIKTOK_PHOTO_DESC_MAX),
      privacy_level: opts.privacyLevel,
      disable_comment: opts.disableComment,
      auto_add_music: true,
    },
    source_info: { source: "PULL_FROM_URL", photo_images: opts.photoUrls, photo_cover_index: 0 },
    post_mode: "DIRECT_POST",
    media_type: "PHOTO",
  };
}

/** Cut to at most `max` UTF-16 code units (TikTok's unit) without splitting a surrogate pair. */
export function truncateUtf16(s: string, max: number): string {
  if (s.length <= max) return s;
  let end = max;
  const code = s.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1; // high surrogate would lose its pair
  return s.slice(0, end);
}

// ── status ────────────────────────────────────────────────────

export type TikTokStatusOutcome =
  | { state: "done"; postId: string | null }
  | { state: "pending" }
  /** `resumable`: the post may still exist on TikTok, so a retry must poll this publish_id, not init again. */
  | { state: "failed"; error: ProviderError; resumable: boolean };

/** One status/fetch answer → done / keep polling / failed. Only FAILED is final enough to post again. */
export function interpretPostStatus(raw: TikTokPostStatusRaw | null | undefined): TikTokStatusOutcome {
  switch (raw?.status) {
    case "PUBLISH_COMPLETE": {
      const id = raw.publicaly_available_post_id?.[0];
      return { state: "done", postId: id == null || id === "" ? null : String(id) };
    }
    case "FAILED":
      return {
        state: "failed",
        error: new ProviderError(TIKTOK_PROVIDER, "UNKNOWN", failReasonMessage(raw.fail_reason)),
        resumable: false,
      };
    case "SEND_TO_USER_INBOX":
      return {
        state: "failed",
        error: new ProviderError(
          TIKTOK_PROVIDER,
          "UNKNOWN",
          "Post masuk ke inbox TikTok dan perlu diselesaikan di aplikasi TikTok.",
        ),
        resumable: true,
      };
    default:
      return { state: "pending" }; // PROCESSING_UPLOAD, PROCESSING_DOWNLOAD, unknown
  }
}

// ── pending publish (retry resumes polling) ───────────────────

/**
 * PostTarget.externalId holds `tiktok-publish:<publish_id>` while a TikTok
 * post was initialised but its outcome is unknown (poll timeout, network or
 * token error after init). The next attempt polls that publish_id instead of
 * calling init again, so a slow TikTok never ends up with two posts.
 */
export const TIKTOK_PENDING_PREFIX = "tiktok-publish:";

export function encodePendingPublishId(publishId: string): string {
  return `${TIKTOK_PENDING_PREFIX}${publishId}`;
}

export function decodePendingPublishId(externalId: string | null | undefined): string | null {
  if (!externalId?.startsWith(TIKTOK_PENDING_PREFIX)) return null;
  return externalId.slice(TIKTOK_PENDING_PREFIX.length) || null;
}

export function failReasonMessage(reason: string | null | undefined): string {
  switch (reason) {
    case "video_pull_failed":
    case "photo_pull_failed":
      return "TikTok gagal mengambil media dari URL. Pastikan URL publik dan domainnya sudah diverifikasi.";
    case "file_format_check_failed":
      return "Format file ditolak TikTok.";
    case "duration_check_failed":
      return "Durasi video tidak sesuai batas akun TikTok.";
    case "frame_rate_check_failed":
      return "Frame rate video ditolak TikTok.";
    case "picture_size_check_failed":
      return "Ukuran gambar ditolak TikTok.";
    case "auth_removed":
      return "Izin app dicabut dari akun TikTok. Sambungkan ulang akun TikTok.";
    case "publish_cancelled":
      return "Post dibatalkan di TikTok.";
    case "spam_risk_too_many_posts":
    case "spam_risk_user_banned_from_posting":
    case "spam_risk_text":
    case "spam_risk":
      return `TikTok menahan post karena risiko spam (${reason}).`;
  }
  return `TikTok gagal menerbitkan post (${reason || "tanpa alasan"}).`;
}

export function tiktokPermalink(
  username: string | null,
  kind: "video" | "photo",
  postId: string | null,
): string | null {
  if (!username || !postId) return null;
  return `https://www.tiktok.com/@${username}/${kind}/${postId}`;
}

// ── errors ────────────────────────────────────────────────────

/** API envelope error (or a bare HTTP failure) → ProviderError with a message a user can act on. */
export function mapTikTokError(status: number, e: TikTokApiError | null | undefined): ProviderError {
  const code = e?.code || `http_${status}`;
  let kind: ProviderErrorCode = "UNKNOWN";
  let msg: string;
  switch (code) {
    case "access_token_invalid":
      kind = "TOKEN_EXPIRED";
      msg = "Token TikTok kedaluwarsa atau dicabut. Sambungkan ulang akun TikTok.";
      break;
    case "scope_not_authorized":
      kind = "PERMISSION";
      msg = "Akun TikTok belum memberi izin posting (video.publish). Sambungkan ulang akun TikTok.";
      break;
    case "rate_limit_exceeded":
      kind = "RATE_LIMIT";
      msg = "Batas request TikTok tercapai. Coba lagi beberapa menit lagi.";
      break;
    case "spam_risk_too_many_posts":
    case "spam_risk_too_many_pending_share":
      kind = "RATE_LIMIT";
      msg = "Akun TikTok sudah mencapai batas posting harian.";
      break;
    case "reached_active_user_cap":
      kind = "RATE_LIMIT";
      msg = "Kuota harian pengguna aktif app TikTok sudah habis.";
      break;
    case "spam_risk_user_banned_from_posting":
      msg = "Akun TikTok ini sedang diblokir dari posting.";
      break;
    case "unaudited_client_can_only_post_to_private_accounts":
      msg = "App TikTok belum lolos audit, jadi hanya bisa posting dengan privasi SELF_ONLY ke akun privat.";
      break;
    case "url_ownership_unverified":
      msg =
        "Domain media belum diverifikasi di TikTok. Verifikasi domain atau URL prefix di portal developer TikTok.";
      break;
    case "privacy_level_option_mismatch":
      msg = "Pilihan privasi tidak diizinkan untuk akun TikTok ini.";
      break;
    case "invalid_param":
      msg = `TikTok menolak data post: ${e?.message ?? ""}`.trim();
      break;
    default:
      if (status >= 500 || code === "internal_error") {
        kind = "NETWORK";
        msg = "Server TikTok sedang bermasalah. Coba lagi nanti.";
      } else {
        msg = `TikTok menolak permintaan (${code}).`;
      }
  }
  return new ProviderError(TIKTOK_PROVIDER, kind, msg, {
    cause: new Error(`tiktok ${status} ${code}: ${e?.message ?? ""} (log_id ${e?.log_id ?? "-"})`),
  });
}
