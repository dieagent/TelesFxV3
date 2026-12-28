import type { Timeframe } from "@/lib/config";
import type { Candle, MarketDataProvider, Quote } from "@/lib/market/types";
import { aliasFor } from "@/lib/market/validate";

export class TwelveDataProvider implements MarketDataProvider {
  code = "twelve_data";
  constructor(private readonly apiKey: string) {}

  async getQuote(symbol: string): Promise<Quote> {
    const alias = aliasFor(this.code, symbol);
    const receivedAt = new Date().toISOString();
    const url = `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(alias)}&apikey=${encodeURIComponent(this.apiKey)}`;
    const response = await fetch(url, { cache: "no-store" });
    const data = (await response.json()) as { close?: string; bid?: string; ask?: string; timestamp?: number; message?: string };
    if (!response.ok || data.message || !data.close) throw new Error(data.message || "twelve data quote failed");
    const bid = data.bid ? Number(data.bid) : null;
    const ask = data.ask ? Number(data.ask) : null;
    const mid = bid !== null && ask !== null ? (bid + ask) / 2 : Number(data.close);
    return {
      provider: this.code,
      symbol: "XAUUSD",
      bid,
      ask,
      mid,
      spread: bid !== null && ask !== null ? ask - bid : null,
      sourceTimestamp: data.timestamp ? new Date(data.timestamp * 1000).toISOString() : receivedAt,
      receivedAt,
      sourceLabel: "Twelve Data",
      stale: false,
    };
  }

  async getCandles(symbol: string, timeframe: Timeframe, limit: number): Promise<Candle[]> {
    const alias = aliasFor(this.code, symbol);
    const interval = { M1: "1min", M5: "5min", M15: "15min", M30: "30min", H1: "1h", H4: "4h", D1: "1day" }[timeframe];
    const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(alias)}&interval=${interval}&outputsize=${limit}&timezone=UTC&apikey=${encodeURIComponent(this.apiKey)}`;
    const response = await fetch(url, { cache: "no-store" });
    const data = (await response.json()) as {
      values?: Array<{ datetime: string; open: string; high: string; low: string; close: string; volume?: string }>;
      message?: string;
    };
    if (!data.values) throw new Error(data.message || "twelve data candles failed");
    const receivedAt = new Date().toISOString();
    return data.values
      .map((row) => ({
        provider: this.code,
        symbol: "XAUUSD",
        timeframe,
        openTime: new Date(`${row.datetime}Z`).toISOString(),
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
        volume: row.volume ? Number(row.volume) : null,
        tickVolume: null,
        complete: true,
        sourceTimestamp: new Date(`${row.datetime}Z`).toISOString(),
        receivedAt,
      }))
      .sort((a, b) => Date.parse(a.openTime) - Date.parse(b.openTime));
  }
}

export class OandaProvider implements MarketDataProvider {
  code = "oanda";
  constructor(
    private readonly token: string,
    private readonly envName: string,
  ) {}

  private host(): string {
    return this.envName === "live" ? "https://api-fxtrade.oanda.com" : "https://api-fxpractice.oanda.com";
  }

  async getQuote(symbol: string): Promise<Quote> {
    const alias = aliasFor(this.code, symbol);
    const receivedAt = new Date().toISOString();
    const response = await fetch(`${this.host()}/v3/accounts/pricing?instruments=${alias}`, {
      headers: { authorization: `Bearer ${this.token}` },
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`oanda quote ${response.status}`);
    const data = (await response.json()) as {
      prices: Array<{ bids: Array<{ price: string }>; asks: Array<{ price: string }>; time: string }>;
    };
    const price = data.prices[0];
    const bid = Number(price.bids[0].price);
    const ask = Number(price.asks[0].price);
    return {
      provider: this.code,
      symbol: "XAUUSD",
      bid,
      ask,
      mid: (bid + ask) / 2,
      spread: ask - bid,
      sourceTimestamp: price.time,
      receivedAt,
      sourceLabel: `OANDA ${this.envName}`,
      stale: false,
    };
  }

  async getCandles(symbol: string, timeframe: Timeframe, limit: number): Promise<Candle[]> {
    const alias = aliasFor(this.code, symbol);
    const granularity = { M1: "M1", M5: "M5", M15: "M15", M30: "M30", H1: "H1", H4: "H4", D1: "D" }[timeframe];
    const response = await fetch(
      `${this.host()}/v3/instruments/${alias}/candles?granularity=${granularity}&count=${limit}&price=M`,
      { headers: { authorization: `Bearer ${this.token}` }, cache: "no-store" },
    );
    if (!response.ok) throw new Error(`oanda candles ${response.status}`);
    const data = (await response.json()) as {
      candles: Array<{ time: string; complete: boolean; mid: { o: string; h: string; l: string; c: string }; volume: number }>;
    };
    const receivedAt = new Date().toISOString();
    return data.candles.map((candle) => ({
      provider: this.code,
      symbol: "XAUUSD",
      timeframe,
      openTime: candle.time,
      open: Number(candle.mid.o),
      high: Number(candle.mid.h),
      low: Number(candle.mid.l),
      close: Number(candle.mid.c),
      volume: candle.volume,
      tickVolume: candle.volume,
      complete: candle.complete,
      sourceTimestamp: candle.time,
      receivedAt,
    }));
  }
}
