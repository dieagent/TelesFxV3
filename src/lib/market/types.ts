import type { Timeframe } from "@/lib/config";

export type Quote = {
  provider: string;
  symbol: string;
  bid: number | null;
  ask: number | null;
  mid: number;
  spread: number | null;
  sourceTimestamp: string;
  receivedAt: string;
  sourceLabel: string;
  stale: boolean;
  marketState?: string;
  direction?: string;
  dayHigh?: number | null;
  dayLow?: number | null;
  dayChangePct?: number | null;
};

export type Candle = {
  provider: string;
  symbol: string;
  timeframe: Timeframe;
  openTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  tickVolume: number | null;
  complete: boolean;
  sourceTimestamp: string;
  receivedAt: string;
};

export type CalendarEvent = {
  id: string;
  time: string;
  countryCode: string;
  currency: string | null;
  name: string;
  importance: string;
  actual: number | null;
  forecast: number | null;
  previous: number | null;
  source: string;
};

export type NewsItem = {
  title: string;
  url: string;
  publisher: string | null;
  publishedAt: string | null;
  source: string;
};

export interface MarketDataProvider {
  code: string;
  getQuote(symbol: string): Promise<Quote>;
  getCandles(symbol: string, timeframe: Timeframe, limit: number): Promise<Candle[]>;
}
