import { describe, expect, it } from "vitest";
import { ema, rsi } from "@/lib/analysis/indicators";
import { confirmedSwings } from "@/lib/analysis/structure";
import { renderCandleChart } from "@/lib/charts/render";
import { aliasFor, validateCandles, quotesDisagree, isExpectedMarketGap } from "@/lib/market/validate";
import { parseStartPayload } from "@/lib/referrals";
import { levelsOrdered, validateSignal } from "@/lib/risk/validate";
import { monitorCandle } from "@/lib/signals/lifecycle";
import type { Candle, Quote } from "@/lib/market/types";

function candle(partial: Partial<Candle> & { openTime: string; open: number; high: number; low: number; close: number }): Candle {
  return {
    provider: "fixture",
    symbol: "XAUUSD",
    timeframe: "M15",
    volume: 1,
    tickVolume: 1,
    complete: true,
    sourceTimestamp: partial.openTime,
    receivedAt: partial.openTime,
    ...partial,
  };
}

describe("market validation", () => {
  it("maps aliases", () => {
    expect(aliasFor("biquote", "XAUUSD")).toBe("XAUUSD");
    expect(aliasFor("swissquote", "xauusd")).toBe("XAU/USD");
    expect(aliasFor("oanda", "XAUUSD")).toBe("XAU_USD");
  });

  it("detects duplicate and malformed candles", () => {
    const issues = validateCandles([
      candle({ openTime: "2026-12-28T10:00:00Z", open: 10, high: 9, low: 8, close: 9 }),
      candle({ openTime: "2026-12-28T10:00:00Z", open: 10, high: 11, low: 9, close: 10 }),
    ], "M15");
    expect(issues.some((issue) => issue.includes("impossible"))).toBe(true);
    expect(issues.some((issue) => issue.includes("duplicate"))).toBe(true);
  });

  it("treats a weekend gold halt as an expected gap", () => {
    expect(isExpectedMarketGap("2026-12-25T21:00:00Z", "2026-12-27T23:00:00Z", "H1")).toBe(true);
    expect(isExpectedMarketGap("2026-12-24T18:00:00Z", "2026-12-27T23:00:00Z", "H1")).toBe(true);
    const issues = validateCandles([
      candle({ openTime: "2026-12-25T21:00:00Z", open: 10, high: 11, low: 9, close: 10, timeframe: "H1" }),
      candle({ openTime: "2026-12-27T23:00:00Z", open: 10, high: 11, low: 9, close: 10, timeframe: "H1" }),
    ], "H1");
    expect(issues.some((issue) => issue.includes("gap"))).toBe(false);
  });

  it("flags quote disagreement", () => {
    const a = { mid: 3600 } as Quote;
    const b = { mid: 3604 } as Quote;
    expect(quotesDisagree(a, b, 3)).toBe(true);
    expect(quotesDisagree(a, b, 5)).toBe(false);
  });
});

describe("risk and lifecycle", () => {
  it("rejects inverted long levels", () => {
    expect(levelsOrdered({ direction: "LONG", entry: 100, stopLoss: 101, tp1: 102, tp2: null, tp3: null })).toBe(false);
    const result = validateSignal({
      draft: { direction: "LONG", entry: 100, stopLoss: 99, tp1: 102, tp2: 103, tp3: 104 },
      rewardRisk: null,
      minRewardRisk: 1.5,
      spread: 0.2,
      maxSpread: 1.5,
      stale: false,
      candleIssues: [],
      killSwitch: false,
      openSignals: 0,
      maxConcurrent: 3,
      duplicate: false,
    });
    expect(result.status).toBe("APPROVED");
  });

  it("marks same-candle stop and target as ambiguous", () => {
    const events = monitorCandle(
      {
        direction: "LONG",
        status: "ACTIVE",
        entry: 100,
        stopLoss: 99,
        targets: [{ index: 1, price: 102, hit: false }],
      },
      candle({ openTime: "2026-12-28T11:00:00Z", open: 100, high: 103, low: 98, close: 101 }),
    );
    expect(events[0]?.toStatus).toBe("AMBIGUOUS");
  });
});

describe("analysis helpers", () => {
  it("computes ema and rsi on a rising series", () => {
    const values = Array.from({ length: 40 }, (_, index) => 100 + index);
    expect(ema(values, 20).at(-1)).toBeGreaterThan(100);
    expect(rsi(values, 14).at(-1)).toBeGreaterThan(70);
  });

  it("does not confirm a swing without right-side candles", () => {
    const candles = [
      candle({ openTime: "2026-12-28T10:00:00Z", open: 1, high: 2, low: 1, close: 1.5 }),
      candle({ openTime: "2026-12-28T10:15:00Z", open: 1.5, high: 3, low: 1.4, close: 2 }),
      candle({ openTime: "2026-12-28T10:30:00Z", open: 2, high: 5, low: 2, close: 4 }),
    ];
    expect(confirmedSwings(candles, 1, 1)).toHaveLength(0);
  });
});

describe("referrals and charts", () => {
  it("parses referral payloads", () => {
    expect(parseStartPayload("/start ref_uabc")).toEqual({ kind: "referral", code: "uabc" });
    expect(parseStartPayload("/start")).toEqual({ kind: "plain" });
  });

  it("renders a png from fixture candles", async () => {
    const candles = Array.from({ length: 12 }, (_, index) =>
      candle({
        openTime: new Date(Date.UTC(2026, 11, 28, 10, index * 15)).toISOString(),
        open: 100 + index,
        high: 101 + index,
        low: 99 + index,
        close: 100.5 + index,
      }),
    );
    const png = await renderCandleChart({ symbol: "XAUUSD", timeframe: "M15", provider: "fixture", candles });
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  });
});
