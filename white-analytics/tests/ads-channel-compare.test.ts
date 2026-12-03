import { describe, expect, it } from "vitest";
import { compareChannels, type ChannelInsight } from "@/lib/metrics/ads-channels";
import {
  channelMetricLabels,
  parseChannel,
  accountAlertCampaignId,
  accountAlertPlatform,
} from "@/features/ads/channels";

const r = (
  platform: string,
  spend: number,
  results: number,
  resultType: string | null,
  purchaseValue: number | null = null,
): ChannelInsight => ({
  platform,
  spend,
  results,
  resultType,
  purchaseValue,
});

describe("compareChannels", () => {
  it("computes spend, results, CPR, ROAS and share per channel", () => {
    const { rows, total } = compareChannels([
      r("META", 600, 30, "purchase", 1800),
      r("GOOGLE", 300, 10, "conversion", 600),
      r("SHOPEE", 100, 5, "order", 500),
    ]);
    expect(rows.map((x) => x.platform)).toEqual(["META", "GOOGLE", "SHOPEE"]);
    const meta = rows[0]!;
    expect(meta.cpr).toBe(20);
    expect(meta.roas).toBe(3);
    expect(meta.share).toBe(60);
    expect(rows[2]!.roas).toBe(5);
    expect(total.spend).toBe(1000);
    expect(total.results).toBe(45);
    expect(total.cpr).toBeCloseTo(1000 / 45);
    expect(total.roas).toBeCloseTo(2900 / 1000);
    expect(total.share).toBe(100);
    expect(rows.reduce((s, x) => s + x.share, 0)).toBeCloseTo(100);
  });

  it("keeps awareness spend out of results, CPR and ROAS but in spend and share", () => {
    const { rows } = compareChannels([r("META", 400, 9000, "reach"), r("META", 100, 4, "purchase", 300)]);
    const meta = rows[0]!;
    expect(meta.spend).toBe(500);
    expect(meta.results).toBe(4);
    expect(meta.cpr).toBe(25);
    expect(meta.roas).toBe(3);
    expect(meta.resultType).toBe("purchase");
  });

  it("returns null CPR without results and null ROAS without value", () => {
    const { rows } = compareChannels([r("TIKTOK", 200, 0, "conversion")]);
    expect(rows[0]!.cpr).toBeNull();
    expect(rows[0]!.roas).toBeNull();
    expect(rows[0]!.value).toBeNull();
  });

  it("lists included channels without rows as zero, ordered after spenders", () => {
    const { rows } = compareChannels([r("GOOGLE", 50, 1, "conversion")], {
      include: ["META", "GOOGLE", "SHOPEE"],
      order: ["META", "GOOGLE", "TIKTOK", "SHOPEE"],
    });
    expect(rows.map((x) => [x.platform, x.spend, x.share])).toEqual([
      ["GOOGLE", 50, 100],
      ["META", 0, 0],
      ["SHOPEE", 0, 0],
    ]);
  });

  it("is empty and safe with no rows", () => {
    const { rows, total } = compareChannels([]);
    expect(rows).toEqual([]);
    expect(total).toEqual({ spend: 0, results: 0, cpr: null, value: null, roas: null, share: 0 });
  });

  it("honours a custom non-conversion set", () => {
    const { rows } = compareChannels([r("META", 100, 10, "link_click")], {
      nonConversion: new Set(["link_click"]),
    });
    expect(rows[0]!.results).toBe(0);
  });
});

describe("channel helpers", () => {
  it("parses ?channel= case-insensitively and ignores unknown values", () => {
    expect(parseChannel("google")).toBe("GOOGLE");
    expect(parseChannel(["shopee"])).toBe("SHOPEE");
    expect(parseChannel("all")).toBeNull();
    expect(parseChannel(undefined)).toBeNull();
  });

  it("labels value as GMV for Shopee and TikTok GMV Max", () => {
    expect(channelMetricLabels("SHOPEE")).toMatchObject({
      results: "Pesanan",
      value: "GMV",
      roas: "ROAS (GMV)",
    });
    expect(channelMetricLabels("TIKTOK", { gmvMax: true }).value).toBe("GMV");
    expect(channelMetricLabels("TIKTOK").value).toBe("Nilai konversi");
    expect(channelMetricLabels(null).results).toBe("Hasil");
  });

  it("encodes account-level alerts per channel, Meta stays empty", () => {
    expect(accountAlertCampaignId("META")).toBe("");
    expect(accountAlertCampaignId("SHOPEE")).toBe("account:SHOPEE");
    expect(accountAlertPlatform("account:SHOPEE")).toBe("SHOPEE");
    expect(accountAlertPlatform("")).toBe("META");
    expect(accountAlertPlatform("clx123")).toBeNull();
  });
});
