import { describe, expect, it } from "vitest";
import { isProviderError } from "@/lib/action-result";
import { exchangeTikTokCode, refreshTikTokToken } from "@/lib/providers/tiktok/oauth";
import {
  buildClientCredentialsBody,
  buildCodeExchangeBody,
  buildRefreshBody,
  buildTikTokAuthUrl,
  parseTokenResponse,
  TIKTOK_TOKEN_URL,
} from "@/lib/providers/tiktok/request";

describe("TikTok Login Kit request builders", () => {
  it("builds the v2 authorize URL with comma-separated scopes", () => {
    const url = new URL(
      buildTikTokAuthUrl({
        clientKey: "ck_1",
        redirectUri: "https://app.example.com/api/connections/tiktok/callback",
        state: "s.1",
      }),
    );
    expect(`${url.origin}${url.pathname}`).toBe("https://www.tiktok.com/v2/auth/authorize/");
    expect(url.searchParams.get("client_key")).toBe("ck_1");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("user.info.basic,video.publish,video.upload");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://app.example.com/api/connections/tiktok/callback",
    );
    expect(url.searchParams.get("state")).toBe("s.1");
  });

  it("builds form bodies for code exchange, refresh and client credentials", () => {
    expect(
      Object.fromEntries(
        buildCodeExchangeBody({ clientKey: "k", clientSecret: "s", code: "c", redirectUri: "r" }),
      ),
    ).toEqual({
      client_key: "k",
      client_secret: "s",
      code: "c",
      grant_type: "authorization_code",
      redirect_uri: "r",
    });
    expect(
      Object.fromEntries(buildRefreshBody({ clientKey: "k", clientSecret: "s", refreshToken: "rt" })),
    ).toEqual({
      client_key: "k",
      client_secret: "s",
      grant_type: "refresh_token",
      refresh_token: "rt",
    });
    expect(Object.fromEntries(buildClientCredentialsBody({ clientKey: "k", clientSecret: "s" }))).toEqual({
      client_key: "k",
      client_secret: "s",
      grant_type: "client_credentials",
    });
  });

  it("parses a token answer and splits scopes", () => {
    expect(
      parseTokenResponse(200, {
        access_token: "act.1",
        refresh_token: "rft.1",
        expires_in: 86400,
        open_id: "open-1",
        scope: "user.info.basic,video.publish",
        token_type: "Bearer",
      }),
    ).toEqual({
      accessToken: "act.1",
      refreshToken: "rft.1",
      expiresIn: 86400,
      openId: "open-1",
      scopes: ["user.info.basic", "video.publish"],
    });
  });

  it("maps token errors: invalid_grant asks for a reconnect", () => {
    const grab = (status: number, body: object | null) => {
      try {
        parseTokenResponse(status, body);
      } catch (e) {
        return e;
      }
      return null;
    };
    const expired = grab(400, { error: "invalid_grant", error_description: "expired" });
    expect(isProviderError(expired) && expired.code).toBe("TOKEN_EXPIRED");
    const client = grab(401, { error: "invalid_client" });
    expect(isProviderError(client) && client.code).toBe("PERMISSION");
    const down = grab(503, null);
    expect(isProviderError(down) && down.code).toBe("NETWORK");
  });
});

describe("TikTok token calls (fake fetch)", () => {
  it("posts the code exchange as a form and stores the rotated refresh token on refresh", async () => {
    const seen: { url: string; contentType: string | null; body: Record<string, string> }[] = [];
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push({
        url: String(input),
        contentType: new Headers(init?.headers).get("Content-Type"),
        body: Object.fromEntries(init?.body as URLSearchParams),
      });
      return new Response(
        JSON.stringify({
          access_token: "act.new",
          refresh_token: "rft.new",
          expires_in: 86400,
          open_id: "o1",
          scope: "video.publish",
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const token = await exchangeTikTokCode(
      { clientKey: "k", clientSecret: "s", code: "c", redirectUri: "r" },
      { fetch: fetchFn },
    );
    expect(token.openId).toBe("o1");
    const refreshed = await refreshTikTokToken(
      { clientKey: "k", clientSecret: "s", refreshToken: "rft.old" },
      { fetch: fetchFn },
    );
    expect(refreshed.refreshToken).toBe("rft.new");

    expect(seen.map((s) => s.url)).toEqual([TIKTOK_TOKEN_URL, TIKTOK_TOKEN_URL]);
    expect(seen[0]!.contentType).toBe("application/x-www-form-urlencoded");
    expect(seen[0]!.body.grant_type).toBe("authorization_code");
    expect(seen[1]!.body).toMatchObject({ grant_type: "refresh_token", refresh_token: "rft.old" });
  });
});
