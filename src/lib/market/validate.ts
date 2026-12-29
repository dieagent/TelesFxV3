import type { Candle, Quote } from "@/lib/market/types";
import type { Timeframe } from "@/lib/config";

const STEP_MS: Record<Timeframe, number> = {
  M1: 60_000,
  M5: 300_000,
  M15: 900_000,
  M30: 1_800_000,
  H1: 3_600_000,
  H4: 14_400_000,
  D1: 86_400_000,
};

export function normalizeSymbol(input: string): string {
  return input.replace(/[^A-Za-z]/g, "").toUpperCase().replace("XAUUSD", "XAUUSD");
}

export function aliasFor(provider: string, symbol: string): string {
  const normalized = symbol.replace(/[^A-Za-z]/g, "").toUpperCase();
  if (normalized !== "XAUUSD" && normalized !== "XAU") {
    throw new Error(`Unsupported symbol ${symbol}`);
  }
  if (provider === "swissquote") return "XAU/USD";
  if (provider === "twelve_data") return "XAU/USD";
  if (provider === "oanda") return "XAU_USD";
  return "XAUUSD";
}

export function quoteAgeSeconds(quote: Quote, now = Date.now()): number {
  return Math.max(0, (now - Date.parse(quote.sourceTimestamp)) / 1000);
}

export function isQuoteStale(quote: Quote, maxAgeSeconds: number, now = Date.now()): boolean {
  if (quote.stale) return true;
  return quoteAgeSeconds(quote, now) > maxAgeSeconds;
}

/** Gold, silver, oil and index feeds pause around 5 PM New York time every day. */
const DAILY_BREAK_MS = 2 * 3_600_000 + 15 * 60_000;
function newYorkHour(at: Date): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(at));
}

export function isExpectedMarketGap(previousOpen: string, nextOpen: string, timeframe: Timeframe): boolean {
  const prev = new Date(previousOpen);
  const next = new Date(nextOpen);
  const gap = next.getTime() - prev.getTime();
  if (gap <= STEP_MS[timeframe] * 3) return false;
  if (gap <= DAILY_BREAK_MS && newYorkHour(prev) === 16 && newYorkHour(next) >= 17 && newYorkHour(next) <= 18) return true;
  // US holidays: the session stops around midday and trading resumes at 5 or 6 PM New York time.
  if (gap <= 30 * 3_600_000 && gap >= 3 * 3_600_000 && newYorkHour(prev) >= 8 && newYorkHour(prev) <= 16 && [17, 18].includes(newYorkHour(next))) return true;
  const prevDay = prev.getUTCDay();
  const nextDay = next.getUTCDay();
  const weekendOrHoliday = (prevDay === 4 || prevDay === 5 || prevDay === 6) && (nextDay === 0 || nextDay === 1);
  return weekendOrHoliday && gap <= 96 * 3_600_000;
}

export function validateCandles(candles: Candle[], timeframe: Timeframe): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  const ordered = [...candles].sort((a, b) => Date.parse(a.openTime) - Date.parse(b.openTime));
  for (let i = 0; i < ordered.length; i += 1) {
    const candle = ordered[i];
    if (![candle.open, candle.high, candle.low, candle.close].every((value) => Number.isFinite(value))) {
      issues.push(`malformed candle at ${candle.openTime}`);
    }
    if (candle.high < candle.low || candle.high < candle.open || candle.high < candle.close || candle.low > candle.open || candle.low > candle.close) {
      issues.push(`impossible OHLC at ${candle.openTime}`);
    }
    if (seen.has(candle.openTime)) issues.push(`duplicate candle ${candle.openTime}`);
    seen.add(candle.openTime);
    if (i > 0) {
      const gap = Date.parse(candle.openTime) - Date.parse(ordered[i - 1].openTime);
      if (gap > STEP_MS[timeframe] * 3 && timeframe !== "D1" && !isExpectedMarketGap(ordered[i - 1].openTime, candle.openTime, timeframe)) {
        issues.push(`gap before ${candle.openTime}`);
      }
    }
  }
  return issues;
}

export function quotesDisagree(a: Quote, b: Quote, tolerance: number): boolean {
  return Math.abs(a.mid - b.mid) > tolerance;
}
