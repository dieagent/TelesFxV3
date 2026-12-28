import { describe, expect, it } from "vitest";
import { BiquoteProvider, fetchCalendar } from "@/lib/market/biquote";
import { SwissquoteQuoteProvider } from "@/lib/market/swissquote";
import { renderCandleChart } from "@/lib/charts/render";

const live = process.env.LIVE_MARKET_TESTS === "1";

describe.skipIf(!live)("live market feeds", () => {
  it("loads a real biquote XAUUSD quote and candles", async () => {
    const provider = new BiquoteProvider();
    const quote = await provider.getQuote("XAUUSD");
    expect(quote.mid).toBeGreaterThan(1000);
    expect(quote.sourceTimestamp).toBeTruthy();
    const candles = await provider.getCandles("XAUUSD", "M15", 20);
    expect(candles.length).toBeGreaterThan(5);
    for (const timeframe of ["M5", "M15", "M30", "H1", "H4", "D1"] as const) {
      const frame = await provider.getCandles("XAUUSD", timeframe, 5);
      expect(frame.length).toBeGreaterThan(1);
    }
    const png = await renderCandleChart({
      symbol: "XAUUSD",
      timeframe: "M15",
      provider: `${quote.provider}/${quote.sourceLabel}`,
      candles,
    });
    expect(png.byteLength).toBeGreaterThan(1000);
  });

  it("loads a Swissquote cross-check and calendar rows", async () => {
    const quote = await new SwissquoteQuoteProvider().getQuote();
    expect(quote.bid).toBeGreaterThan(1000);
    const events = await fetchCalendar(3);
    expect(Array.isArray(events)).toBe(true);
  });
});
