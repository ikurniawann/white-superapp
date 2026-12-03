import { describe, expect, it } from "vitest";
import { isProviderError, ProviderError } from "@/lib/action-result";
import { publishTikTok } from "@/lib/providers/tiktok/real";
import {
  buildPhotoInitPayload,
  buildVideoInitPayload,
  failReasonMessage,
  interactionFlags,
  interpretPostStatus,
  mapTikTokError,
  mergeCreatorOptions,
  normalizeCreatorInfo,
  pickPrivacy,
  planTikTokMedia,
  tiktokPermalink,
  truncateUtf16,
  TIKTOK_PATHS,
} from "@/lib/providers/tiktok/request";
import { composeUtmJson, parseTikTokSettings } from "@/features/publishing/tiktok-options";
import { parseUtm, validatePost, V } from "@/features/publishing/lib";

const creator = normalizeCreatorInfo({
  creator_username: "kopi.senja",
  privacy_level_options: ["PUBLIC_TO_EVERYONE", "FOLLOWER_OF_CREATOR", "SELF_ONLY"],
  comment_disabled: false,
  duet_disabled: true,
  stitch_disabled: false,
  max_video_post_duration_sec: 300,
});

describe("TikTok init payloads", () => {
  it("builds a video Direct Post from a URL with title and interaction flags", () => {
    expect(
      buildVideoInitPayload({
        caption: "Halo #kopi",
        privacyLevel: "SELF_ONLY",
        disableComment: false,
        disableDuet: true,
        disableStitch: false,
        videoUrl: "https://cdn.example.com/v.mp4",
      }),
    ).toEqual({
      post_info: {
        title: "Halo #kopi",
        privacy_level: "SELF_ONLY",
        disable_comment: false,
        disable_duet: true,
        disable_stitch: false,
      },
      source_info: { source: "PULL_FROM_URL", video_url: "https://cdn.example.com/v.mp4" },
    });
  });

  it("builds a photo post with description, cover 0 and no duet/stitch", () => {
    const body = buildPhotoInitPayload({
      caption: "Menu baru",
      privacyLevel: "PUBLIC_TO_EVERYONE",
      disableComment: true,
      photoUrls: ["https://cdn.example.com/1.jpg", "https://cdn.example.com/2.jpg"],
    });
    expect(body).toEqual({
      post_info: {
        description: "Menu baru",
        privacy_level: "PUBLIC_TO_EVERYONE",
        disable_comment: true,
        auto_add_music: true,
      },
      source_info: {
        source: "PULL_FROM_URL",
        photo_images: ["https://cdn.example.com/1.jpg", "https://cdn.example.com/2.jpg"],
        photo_cover_index: 0,
      },
      post_mode: "DIRECT_POST",
      media_type: "PHOTO",
    });
    expect(body.post_info).not.toHaveProperty("disable_duet");
  });

  it("truncates captions in UTF-16 units without splitting an emoji", () => {
    expect(truncateUtf16("abc", 10)).toBe("abc");
    expect(truncateUtf16("ab😀", 3)).toBe("ab");
    expect(truncateUtf16("ab😀", 4)).toBe("ab😀");
    expect(
      buildVideoInitPayload({
        caption: "x".repeat(2300),
        privacyLevel: "SELF_ONLY",
        disableComment: false,
        disableDuet: false,
        disableStitch: false,
        videoUrl: "u",
      }).post_info.title,
    ).toHaveLength(2200);
  });

  it("plans media: one video alone, or 1 to 35 photos", () => {
    const v = { url: "v", kind: "VIDEO" as const };
    const i = { url: "i", kind: "IMAGE" as const };
    expect(planTikTokMedia([v])).toEqual({ kind: "video", url: "v" });
    expect(planTikTokMedia([i, i])).toEqual({ kind: "photo", urls: ["i", "i"] });
    expect(() => planTikTokMedia([v, i])).toThrow(ProviderError);
    expect(() => planTikTokMedia([])).toThrow(/minimal satu foto/);
    expect(() => planTikTokMedia(Array(36).fill(i))).toThrow(/35/);
  });
});

describe("TikTok privacy and interactions", () => {
  it("keeps an allowed explicit choice and refuses a disallowed one", () => {
    expect(pickPrivacy(creator.privacyOptions, "FOLLOWER_OF_CREATOR")).toEqual({
      ok: true,
      level: "FOLLOWER_OF_CREATOR",
    });
    expect(pickPrivacy(creator.privacyOptions, "MUTUAL_FOLLOW_FRIENDS")).toEqual({
      ok: false,
      reason: "not_allowed",
    });
  });

  it("falls back to the preferred level, then to the first allowed level", () => {
    expect(pickPrivacy(creator.privacyOptions, null)).toEqual({ ok: true, level: "SELF_ONLY" });
    expect(pickPrivacy(["PUBLIC_TO_EVERYONE", "FOLLOWER_OF_CREATOR"], null, "SELF_ONLY")).toEqual({
      ok: true,
      level: "PUBLIC_TO_EVERYONE",
    });
    expect(pickPrivacy(creator.privacyOptions, null, "PUBLIC_TO_EVERYONE")).toEqual({
      ok: true,
      level: "PUBLIC_TO_EVERYONE",
    });
    expect(pickPrivacy([], null)).toEqual({ ok: false, reason: "none" });
  });

  it("disables an interaction when the user turned it off or the creator disabled it", () => {
    expect(interactionFlags({ allowComment: true, allowDuet: true, allowStitch: false }, creator)).toEqual({
      disableComment: false,
      disableDuet: true,
      disableStitch: true,
    });
    // No stored settings (older post): only the creator's flags apply.
    expect(interactionFlags(null, creator)).toEqual({
      disableComment: false,
      disableDuet: true,
      disableStitch: false,
    });
  });

  it("merges several creators: shared privacy levels, any disabled flag, shortest duration", () => {
    const other = normalizeCreatorInfo({
      privacy_level_options: ["SELF_ONLY", "PUBLIC_TO_EVERYONE"],
      comment_disabled: true,
      max_video_post_duration_sec: 60,
    });
    expect(mergeCreatorOptions([creator, other])).toMatchObject({
      username: null,
      privacyOptions: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"],
      commentDisabled: true,
      duetDisabled: true,
      maxVideoSec: 60,
    });
    expect(mergeCreatorOptions([])).toBeNull();
  });
});

describe("TikTok status and error mapping", () => {
  it("maps status/fetch answers", () => {
    expect(interpretPostStatus({ status: "PROCESSING_DOWNLOAD" })).toEqual({ state: "pending" });
    expect(
      interpretPostStatus({ status: "PUBLISH_COMPLETE", publicaly_available_post_id: [7123456789] }),
    ).toEqual({ state: "done", postId: "7123456789" });
    expect(interpretPostStatus({ status: "PUBLISH_COMPLETE", publicaly_available_post_id: [] })).toEqual({
      state: "done",
      postId: null,
    });
    const failed = interpretPostStatus({ status: "FAILED", fail_reason: "video_pull_failed" });
    expect(failed.state).toBe("failed");
    if (failed.state === "failed") expect(failed.error.message).toMatch(/diverifikasi/);
    expect(interpretPostStatus({ status: "SEND_TO_USER_INBOX" }).state).toBe("failed");
  });

  it("explains fail reasons", () => {
    expect(failReasonMessage("duration_check_failed")).toMatch(/Durasi/);
    expect(failReasonMessage("spam_risk_text")).toContain("spam_risk_text");
    expect(failReasonMessage(undefined)).toContain("tanpa alasan");
  });

  it("maps API errors to provider error codes", () => {
    expect(mapTikTokError(401, { code: "access_token_invalid" }).code).toBe("TOKEN_EXPIRED");
    expect(mapTikTokError(403, { code: "scope_not_authorized" }).code).toBe("PERMISSION");
    expect(mapTikTokError(429, { code: "rate_limit_exceeded" }).code).toBe("RATE_LIMIT");
    expect(mapTikTokError(403, { code: "spam_risk_too_many_posts" }).code).toBe("RATE_LIMIT");
    const url = mapTikTokError(403, { code: "url_ownership_unverified" });
    expect(url.code).toBe("UNKNOWN");
    expect(url.message).toMatch(/Domain media/);
    expect(
      mapTikTokError(403, { code: "unaudited_client_can_only_post_to_private_accounts" }).message,
    ).toMatch(/SELF_ONLY/);
    expect(mapTikTokError(502, null).code).toBe("NETWORK");
    expect(mapTikTokError(400, { code: "something_new" }).message).toContain("something_new");
  });

  it("builds a permalink only with a username and a public post id", () => {
    expect(tiktokPermalink("kopi.senja", "video", "71")).toBe("https://www.tiktok.com/@kopi.senja/video/71");
    expect(tiktokPermalink(null, "video", "71")).toBeNull();
    expect(tiktokPermalink("kopi.senja", "photo", null)).toBeNull();
  });
});

type Call = { url: string; body: unknown };

function fakeTikTok(statuses: object[], opts: { initError?: object } = {}) {
  const calls: Call[] = [];
  let poll = 0;
  const reply = (data: unknown, error: object = { code: "ok", message: "", log_id: "x" }, status = 200) =>
    new Response(JSON.stringify({ data, error }), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith(TIKTOK_PATHS.creatorInfo))
      return reply({
        creator_username: "kopi.senja",
        privacy_level_options: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"],
        duet_disabled: true,
      });
    if (url.endsWith(TIKTOK_PATHS.videoInit) || url.endsWith(TIKTOK_PATHS.contentInit))
      return opts.initError ? reply({}, opts.initError, 403) : reply({ publish_id: "v_pub_1" });
    if (url.endsWith(TIKTOK_PATHS.statusFetch)) return reply(statuses[Math.min(poll++, statuses.length - 1)]);
    throw new Error(`unexpected ${url}`);
  }) as typeof fetch;
  return { calls, deps: { fetch: fetchFn, sleep: async () => undefined, pollMax: 4 } };
}

describe("publishTikTok (fake fetch)", () => {
  it("posts a video, polls until complete and returns the public id + permalink", async () => {
    const { calls, deps } = fakeTikTok([
      { status: "PROCESSING_DOWNLOAD" },
      { status: "PUBLISH_COMPLETE", publicaly_available_post_id: ["7300"] },
    ]);
    const res = await publishTikTok(
      {
        accessToken: "tok",
        text: "Halo",
        media: [{ url: "https://cdn.example.com/v.mp4", kind: "VIDEO" }],
        settings: {
          privacyLevel: "PUBLIC_TO_EVERYONE",
          allowComment: true,
          allowDuet: true,
          allowStitch: false,
        },
      },
      deps,
    );
    expect(res).toEqual({ externalId: "7300", permalink: "https://www.tiktok.com/@kopi.senja/video/7300" });
    const init = calls.find((c) => c.url.endsWith(TIKTOK_PATHS.videoInit))!.body as {
      post_info: Record<string, unknown>;
    };
    expect(init.post_info).toMatchObject({
      privacy_level: "PUBLIC_TO_EVERYONE",
      disable_comment: false,
      disable_duet: true,
      disable_stitch: true,
    });
    expect(calls.filter((c) => c.url.endsWith(TIKTOK_PATHS.statusFetch))).toHaveLength(2);
    expect(calls.at(-1)!.body).toEqual({ publish_id: "v_pub_1" });
  });

  it("posts photos through content/init and keeps the publish id when the post is private", async () => {
    const { calls, deps } = fakeTikTok([{ status: "PUBLISH_COMPLETE" }]);
    const res = await publishTikTok(
      {
        accessToken: "tok",
        text: "Foto",
        media: [
          { url: "a.jpg", kind: "IMAGE" },
          { url: "b.jpg", kind: "IMAGE" },
        ],
        preferredPrivacy: "SELF_ONLY",
      },
      deps,
    );
    expect(res).toEqual({ externalId: "v_pub_1", permalink: null });
    const init = calls.find((c) => c.url.endsWith(TIKTOK_PATHS.contentInit))!.body as {
      post_info: { privacy_level: string };
    };
    expect(init.post_info.privacy_level).toBe("SELF_ONLY");
  });

  it("surfaces init errors and gives up after the poll limit", async () => {
    const denied = fakeTikTok([], {
      initError: { code: "url_ownership_unverified", message: "", log_id: "1" },
    });
    await expect(
      publishTikTok({ accessToken: "t", text: "", media: [{ url: "v", kind: "VIDEO" }] }, denied.deps),
    ).rejects.toThrow(/Domain media/);

    const slow = fakeTikTok([{ status: "PROCESSING_UPLOAD" }]);
    const err = await publishTikTok(
      { accessToken: "t", text: "", media: [{ url: "v", kind: "VIDEO" }] },
      slow.deps,
    ).catch((e: unknown) => e);
    expect(isProviderError(err) && err.code).toBe("NETWORK");
    expect(slow.calls.filter((c) => c.url.endsWith(TIKTOK_PATHS.statusFetch))).toHaveLength(4);
  });

  it("refuses a privacy choice the creator no longer allows, before any init call", async () => {
    const { calls, deps } = fakeTikTok([]);
    await expect(
      publishTikTok(
        {
          accessToken: "t",
          text: "",
          media: [{ url: "v", kind: "VIDEO" }],
          settings: {
            privacyLevel: "FOLLOWER_OF_CREATOR",
            allowComment: false,
            allowDuet: false,
            allowStitch: false,
          },
        },
        deps,
      ),
    ).rejects.toThrow(/privasi/);
    expect(calls.some((c) => c.url.endsWith(TIKTOK_PATHS.videoInit))).toBe(false);
  });
});

describe("TikTok settings stored with the post", () => {
  it("rides inside the utm JSON without disturbing utm parsing", () => {
    const stored = composeUtmJson(
      { source: "tiktok" },
      { privacyLevel: "SELF_ONLY", allowComment: true, allowDuet: false, allowStitch: false },
    );
    expect(parseUtm(stored)).toEqual({ source: "tiktok" });
    expect(parseTikTokSettings(stored)).toEqual({
      privacyLevel: "SELF_ONLY",
      allowComment: true,
      allowDuet: false,
      allowStitch: false,
    });
    expect(parseTikTokSettings({ source: "x" })).toBeNull();
    expect(composeUtmJson(undefined, null)).toBeUndefined();
  });

  it("requires a privacy choice before a TikTok post goes to review", () => {
    const base = {
      body: "x",
      targets: [{ platform: "TIKTOK" as const }],
      media: [{ kind: "VIDEO" as const }],
    };
    expect(validatePost(base).issues.map((i) => i.message)).toContain(V.tiktokPrivacy);
    expect(validatePost({ ...base, tiktok: { privacyLevel: "SELF_ONLY" } }).ok).toBe(true);
    expect(validatePost(base, { level: "draft" }).ok).toBe(true);
  });
});
