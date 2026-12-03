import { describe, expect, it } from "vitest";
import {
  AD_PLATFORM_PROVIDER,
  CARD_PROVIDERS,
  CONNECTION_PROVIDERS,
  adAccountOptionsFrom,
  connectStartPath,
  demoAccountId,
  normalizeAdAccountId,
  providerFromConnectedParam,
} from "@/features/clients/connection-providers";
import { AD_PLATFORMS } from "@/lib/providers/ads-platform/types";

describe("connection provider registry", () => {
  it("has one entry per card provider with unique slugs", () => {
    expect(CARD_PROVIDERS).toEqual(["META", "TIKTOK", "GOOGLE", "GOOGLE_ADS", "TIKTOK_ADS", "SHOPEE"]);
    const slugs = CARD_PROVIDERS.map((p) => CONNECTION_PROVIDERS[p].slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const p of CARD_PROVIDERS) {
      expect(CONNECTION_PROVIDERS[p].provider).toBe(p);
      expect(CONNECTION_PROVIDERS[p].title.length).toBeGreaterThan(0);
      expect(CONNECTION_PROVIDERS[p].connectedMessage).not.toMatch(/—/);
    }
  });

  it("keeps the existing Meta/Google routes and demo ids", () => {
    expect(connectStartPath("META", "kopi")).toBe("/api/connections/meta/start?client=kopi");
    expect(connectStartPath("GOOGLE", "kopi")).toBe("/api/connections/google/start?client=kopi");
    expect(connectStartPath("GOOGLE_ADS", "kopi")).toBe("/api/connections/google-ads/start?client=kopi");
    expect(demoAccountId("META")).toBe("demo-meta");
    expect(demoAccountId("GOOGLE")).toBe("demo-google");
    expect(demoAccountId("SHOPEE")).toBe("demo-shopee");
    expect(connectStartPath("TIKTOK", "kopi")).toBe("/api/connections/tiktok/start?client=kopi");
    expect(demoAccountId("TIKTOK")).toBe("demo-tiktok");
    expect(CONNECTION_PROVIDERS.TIKTOK.adPlatform).toBeNull();
  });

  it("round-trips the ?connected= value", () => {
    for (const p of CARD_PROVIDERS) expect(providerFromConnectedParam(CONNECTION_PROVIDERS[p].slug)).toBe(p);
    expect(providerFromConnectedParam("nope")).toBeNull();
    expect(providerFromConnectedParam(undefined)).toBeNull();
  });

  it("maps every ad platform to a card provider that feeds it", () => {
    for (const platform of AD_PLATFORMS) {
      const provider = AD_PLATFORM_PROVIDER[platform];
      expect(CONNECTION_PROVIDERS[provider].adPlatform).toBe(platform);
    }
    expect(AD_PLATFORM_PROVIDER.GOOGLE).toBe("GOOGLE_ADS");
  });

  it("normalises typed ad account ids per platform", () => {
    expect(normalizeAdAccountId("GOOGLE", " 123-456-7890 ")).toBe("1234567890");
    expect(normalizeAdAccountId("META", "act_42")).toBe("act_42");
    expect(normalizeAdAccountId("SHOPEE", "555")).toBe("555");
  });

  it("builds picker options from the matching connections only", () => {
    const opts = adAccountOptionsFrom([
      { provider: "GOOGLE_ADS", meta: { accounts: [{ id: "1234567890", name: "Klien A" }] } },
      {
        provider: "GOOGLE_ADS",
        meta: {
          accounts: [
            { id: "1234567890", name: "dup" },
            { id: "2222222222", name: "Klien B" },
          ],
        },
      },
      { provider: "GOOGLE", meta: { accounts: [{ id: "x", name: "not ads" }] } },
      { provider: "META", meta: { assets: [] } },
      { provider: "SHOPEE", meta: { accounts: [{ id: "555", name: "Toko" }] } },
    ]);
    expect(opts.GOOGLE.map((o) => o.id)).toEqual(["1234567890", "2222222222"]);
    expect(opts.META).toEqual([]);
    expect(opts.TIKTOK).toEqual([]);
    expect(opts.SHOPEE).toEqual([{ id: "555", name: "Toko", note: null }]);
  });
});
