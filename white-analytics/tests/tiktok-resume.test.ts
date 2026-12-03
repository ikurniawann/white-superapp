import { describe, expect, it } from "vitest";
import { isProviderError, ProviderError } from "@/lib/action-result";
import {
  externalIdAfterTikTokFailure,
  pendingPublishIdOf,
  publishTikTok,
  TikTokPendingPublishError,
} from "@/lib/providers/tiktok/real";
import {
  decodePendingPublishId,
  encodePendingPublishId,
  interpretPostStatus,
  TIKTOK_PATHS,
} from "@/lib/providers/tiktok/request";

/** Fake open.tiktokapis.com: init hands out a fresh publish_id per call; status answers come from a queue. */
function fakeTikTok(opts: { statuses?: object[]; initFailures?: number; statusThrows?: boolean } = {}) {
  const calls: { path: string; body: unknown }[] = [];
  const statuses = [...(opts.statuses ?? [])];
  let inits = 0;
  let initFailures = opts.initFailures ?? 0;
  const reply = (data: unknown, error: object = { code: "ok" }, status = 200) =>
    new Response(JSON.stringify({ data, error }), { status });
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (path === TIKTOK_PATHS.creatorInfo)
      return reply({ creator_username: "kopi.senja", privacy_level_options: ["SELF_ONLY"] });
    if (path === TIKTOK_PATHS.videoInit || path === TIKTOK_PATHS.contentInit) {
      if (initFailures > 0) {
        initFailures--;
        return reply({}, { code: "rate_limit_exceeded" }, 429);
      }
      inits++;
      return reply({ publish_id: `pub_${inits}` });
    }
    if (path === TIKTOK_PATHS.statusFetch) {
      if (opts.statusThrows) throw new TypeError("fetch failed");
      return reply(
        statuses.length > 1 ? statuses.shift() : (statuses[0] ?? { status: "PROCESSING_DOWNLOAD" }),
      );
    }
    throw new Error(`unexpected ${path}`);
  }) as typeof fetch;
  const count = (p: string) => calls.filter((c) => c.path === p).length;
  return { calls, count, deps: { fetch: fetchFn, sleep: async () => undefined, pollMax: 3 } };
}

const video = {
  accessToken: "tok",
  text: "Halo",
  media: [{ url: "https://cdn.example.com/v.mp4", kind: "VIDEO" as const }],
};

/** One scheduler attempt: publish, then store what the scheduler would store on PostTarget.externalId. */
async function attempt(externalId: string | null, deps: ReturnType<typeof fakeTikTok>["deps"]) {
  try {
    const res = await publishTikTok({ ...video, resumePublishId: decodePendingPublishId(externalId) }, deps);
    return { ok: true as const, externalId: res.externalId, permalink: res.permalink };
  } catch (e) {
    const next = externalIdAfterTikTokFailure(true, e);
    return { ok: false as const, error: e, externalId: next === undefined ? externalId : next };
  }
}

describe("TikTok retry after init", () => {
  it("timeout after init keeps the publish_id; the retry polls it and never calls init again", async () => {
    const tt = fakeTikTok({
      statuses: [
        { status: "PROCESSING_DOWNLOAD" },
        { status: "PROCESSING_DOWNLOAD" },
        { status: "PROCESSING_DOWNLOAD" },
        { status: "PUBLISH_COMPLETE", publicaly_available_post_id: ["7301"] },
      ],
    });
    const first = await attempt(null, tt.deps);
    expect(first.ok).toBe(false);
    expect(pendingPublishIdOf(first.ok ? null : first.error)).toBe("pub_1");
    expect(isProviderError(first.ok ? null : first.error) && (first.error as ProviderError).code).toBe(
      "NETWORK",
    );
    expect(first.externalId).toBe("tiktok-publish:pub_1");

    const second = await attempt(first.externalId, tt.deps);
    expect(second).toEqual({
      ok: true,
      externalId: "7301",
      permalink: "https://www.tiktok.com/@kopi.senja/video/7301",
    });
    expect(tt.count(TIKTOK_PATHS.videoInit)).toBe(1);
    expect(
      tt.calls
        .filter((c) => c.path === TIKTOK_PATHS.statusFetch)
        .every((c) => (c.body as { publish_id: string }).publish_id === "pub_1"),
    ).toBe(true);
  });

  it("a network error while polling also keeps the publish_id", async () => {
    const tt = fakeTikTok({ statusThrows: true });
    const first = await attempt(null, tt.deps);
    expect(first.ok).toBe(false);
    expect(first.externalId).toBe("tiktok-publish:pub_1");
    const again = await attempt(first.externalId, tt.deps);
    expect(again.externalId).toBe("tiktok-publish:pub_1");
    expect(tt.count(TIKTOK_PATHS.videoInit)).toBe(1);
  });

  it("init failure stores nothing, so the retry initialises again", async () => {
    const tt = fakeTikTok({
      initFailures: 1,
      statuses: [{ status: "PUBLISH_COMPLETE", publicaly_available_post_id: ["7302"] }],
    });
    const first = await attempt(null, tt.deps);
    expect(first.ok).toBe(false);
    expect(pendingPublishIdOf(first.ok ? null : first.error)).toBeNull();
    expect(first.externalId).toBeNull();

    const second = await attempt(first.externalId, tt.deps);
    expect(second.ok).toBe(true);
    expect(second.externalId).toBe("7302");
    expect(tt.calls.filter((c) => c.path === TIKTOK_PATHS.videoInit)).toHaveLength(2);
  });

  it("a final FAILED status clears the pending id so the retry posts again", async () => {
    const tt = fakeTikTok({ statuses: [{ status: "FAILED", fail_reason: "file_format_check_failed" }] });
    const first = await attempt("tiktok-publish:pub_old", tt.deps);
    expect(first.ok).toBe(false);
    expect(first.externalId).toBeNull();
    expect(tt.count(TIKTOK_PATHS.videoInit)).toBe(0);
  });

  it("inbox status stays pending: posting again would duplicate it", () => {
    const out = interpretPostStatus({ status: "SEND_TO_USER_INBOX" });
    expect(out.state === "failed" && out.resumable).toBe(true);
    const failed = interpretPostStatus({ status: "FAILED" });
    expect(failed.state === "failed" && failed.resumable).toBe(false);
  });

  it("leaves the stored id alone when the publisher never ran", () => {
    expect(externalIdAfterTikTokFailure(false, new Error("token"))).toBeUndefined();
    expect(externalIdAfterTikTokFailure(true, new TikTokPendingPublishError("p9", new Error("x")))).toBe(
      "tiktok-publish:p9",
    );
    expect(externalIdAfterTikTokFailure(true, new Error("before init"))).toBeNull();
  });

  it("encodes and decodes the pending marker", () => {
    expect(encodePendingPublishId("abc")).toBe("tiktok-publish:abc");
    expect(decodePendingPublishId("tiktok-publish:abc")).toBe("abc");
    expect(decodePendingPublishId("7301")).toBeNull();
    expect(decodePendingPublishId("tiktok-publish:")).toBeNull();
    expect(decodePendingPublishId(null)).toBeNull();
  });
});
