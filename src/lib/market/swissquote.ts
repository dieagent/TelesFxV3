import { fetchJson } from "@/lib/market/http";
import type { Candle, MarketDataProvider, Quote } from "@/lib/market/types";
import type { Timeframe } from "@/lib/config";

export class SwissquoteQuoteProvider implements MarketDataProvider {
  code = "swissquote";

  async getQuote(): Promise<Quote> {
    const receivedAt = new Date().toISOString();
    const data = await fetchJson<Array<{
      spreadProfilePrices: Array<{ spreadProfile: string; bid: number; ask: number }>;
      ts: number;
    }>>("https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD");
    const book = data[0]?.spreadProfilePrices?.find((row) => row.spreadProfile === "premium")
      ?? data[0]?.spreadProfilePrices?.[0];
    if (!book) throw new Error("swissquote returned no XAU/USD book");
    const mid = (book.bid + book.ask) / 2;
    return {
      provider: this.code,
      symbol: "XAUUSD",
      bid: book.bid,
      ask: book.ask,
      mid,
      spread: book.ask - book.bid,
      sourceTimestamp: new Date(data[0].ts).toISOString(),
      receivedAt,
      sourceLabel: "Swissquote public BBO",
      stale: false,
    };
  }

  async getCandles(_symbol: string, _timeframe: Timeframe, _limit: number): Promise<Candle[]> {
    throw new Error("Swissquote public feed does not provide candles");
  }
}
