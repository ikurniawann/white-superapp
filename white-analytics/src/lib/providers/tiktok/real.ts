/**
 * TikTok Content Posting API v2, Direct Post, with plain fetch.
 *
 * creator_info/query → video/init (PULL_FROM_URL) or content/init (photos,
 * up to 35) → poll status/fetch every 5 s up to 36 times. Same flow as the Go
 * publisher (white-backend .../publisher/tiktok.go). Not yet run against a
 * live TikTok app: media URLs must sit under a domain or URL prefix verified
 * in the TikTok developer portal, and an unaudited app can only post with
 * privacy SELF_ONLY.
 */
import { ProviderError } from "@/lib/action-result";
import {
  TIKTOK_API_BASE,
  TIKTOK_PATHS,
  TIKTOK_POLL_INTERVAL_MS,
  TIKTOK_POLL_MAX,
  TIKTOK_PROVIDER,
  buildPhotoInitPayload,
  buildVideoInitPayload,
  interactionFlags,
  interpretPostStatus,
  mapTikTokError,
  normalizeCreatorInfo,
  pickPrivacy,
  planTikTokMedia,
  tiktokPermalink,
} from "./request";
import type {
  TikTokCreatorInfoRaw,
  TikTokCreatorOptions,
  TikTokEnvelope,
  TikTokPostSettings,
  TikTokPostStatusRaw,
} from "./types";

export type TikTokDeps = {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  baseUrl?: string;
  pollIntervalMs?: number;
  pollMax?: number;
};

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** POST JSON (no body when payload is undefined) and unwrap the { data, error } envelope. */
export async function tiktokCall<T>(
  token: string,
  path: string,
  payload: unknown,
  deps: TikTokDeps = {},
  method: "GET" | "POST" = "POST",
): Promise<T> {
  const doFetch = deps.fetch ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${(deps.baseUrl ?? TIKTOK_API_BASE).replace(/\/$/, "")}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(method === "POST" ? { "Content-Type": "application/json; charset=UTF-8" } : {}),
      },
      body: method === "POST" && payload !== undefined ? JSON.stringify(payload) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
  } catch (cause) {
    throw new ProviderError(TIKTOK_PROVIDER, "NETWORK", "Tidak dapat menghubungi TikTok.", { cause });
  }
  const json = (await res.json().catch(() => null)) as TikTokEnvelope<T> | null;
  const err = json?.error;
  if (err?.code && err.code !== "ok") throw mapTikTokError(res.status, err);
  if (!res.ok) throw mapTikTokError(res.status, null);
  return (json?.data ?? {}) as T;
}

export async function queryCreatorInfo(token: string, deps: TikTokDeps = {}): Promise<TikTokCreatorOptions> {
  const raw = await tiktokCall<TikTokCreatorInfoRaw>(token, TIKTOK_PATHS.creatorInfo, undefined, deps);
  return normalizeCreatorInfo(raw);
}

export type TikTokPublishInput = {
  accessToken: string;
  text: string;
  media: { url: string; kind: "IMAGE" | "VIDEO" }[];
  settings?: TikTokPostSettings | null;
  /** Level used when the composer chose none (TIKTOK_PRIVACY_LEVEL, default SELF_ONLY). */
  preferredPrivacy?: string | null;
};

export async function publishTikTok(
  input: TikTokPublishInput,
  deps: TikTokDeps = {},
): Promise<{ externalId: string; permalink: string | null }> {
  const plan = planTikTokMedia(input.media);
  const creator = await queryCreatorInfo(input.accessToken, deps);
  const privacy = pickPrivacy(creator.privacyOptions, input.settings?.privacyLevel, input.preferredPrivacy);
  if (!privacy.ok) {
    throw new ProviderError(
      TIKTOK_PROVIDER,
      "UNKNOWN",
      privacy.reason === "not_allowed"
        ? "Pilihan privasi post ini tidak lagi diizinkan akun TikTok. Pilih ulang privasi di composer."
        : "Akun TikTok tidak memberi pilihan privasi untuk posting.",
    );
  }
  const flags = interactionFlags(input.settings, creator);
  const init =
    plan.kind === "video"
      ? await tiktokCall<{ publish_id?: string }>(
          input.accessToken,
          TIKTOK_PATHS.videoInit,
          buildVideoInitPayload({
            caption: input.text,
            privacyLevel: privacy.level,
            ...flags,
            videoUrl: plan.url,
          }),
          deps,
        )
      : await tiktokCall<{ publish_id?: string }>(
          input.accessToken,
          TIKTOK_PATHS.contentInit,
          buildPhotoInitPayload({
            caption: input.text,
            privacyLevel: privacy.level,
            disableComment: flags.disableComment,
            photoUrls: plan.urls,
          }),
          deps,
        );
  const publishId = init.publish_id;
  if (!publishId)
    throw new ProviderError(TIKTOK_PROVIDER, "UNKNOWN", "TikTok tidak mengembalikan publish_id.");

  const sleep = deps.sleep ?? defaultSleep;
  const pollMax = deps.pollMax ?? TIKTOK_POLL_MAX;
  for (let i = 0; i < pollMax; i++) {
    const raw = await tiktokCall<TikTokPostStatusRaw>(
      input.accessToken,
      TIKTOK_PATHS.statusFetch,
      { publish_id: publishId },
      deps,
    );
    const outcome = interpretPostStatus(raw);
    if (outcome.state === "failed") throw outcome.error;
    if (outcome.state === "done") {
      // Non-public posts (SELF_ONLY) have no public post id: keep the publish id as the reference.
      if (!outcome.postId) return { externalId: publishId, permalink: null };
      return {
        externalId: outcome.postId,
        permalink: tiktokPermalink(creator.username, plan.kind, outcome.postId),
      };
    }
    if (i < pollMax - 1) await sleep(deps.pollIntervalMs ?? TIKTOK_POLL_INTERVAL_MS);
  }
  throw new ProviderError(
    TIKTOK_PROVIDER,
    "NETWORK",
    "TikTok terlalu lama memproses post. Cek akun TikTok sebelum mencoba lagi agar tidak terbit dua kali.",
  );
}
