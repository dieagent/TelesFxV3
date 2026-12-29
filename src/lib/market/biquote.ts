import { mergeNews, normalizeBiquoteNews, officialMacroNews } from "@/lib/market/news";
import { TIMEFRAME_TO_BIQUOTE, type Timeframe } from "@/lib/config";
import { fetchJson, type RetryOptions } from "@/lib/market/http";
import type { CalendarEvent, Candle, MarketDataProvider, NewsItem, Quote } from "@/lib/market/types";
import { aliasFor } from "@/lib/market/validate";

const BASE = "https://biquote.io";

async function getJson<T>(url: string): Promise<T> {
  return fetchJson<T>(url);
}

export class BiquoteProvider implements MarketDataProvider {
  code = "biquote";

  async getQuote(symbol: string): Promise<Quote> {
    const alias = aliasFor(this.code, symbol);
    const receivedAt = new Date().toISOString();
    const data = await getJson<{
      symbol: string;
      bid: number;
      ask: number;
      mid: number;
      spread: number;
      timestamp: string;
      source: string;
      stale: boolean;
      marketState?: string;
      direction?: string;
      high?: number;
      low?: number;
      dayDiffPercent?: number;
    }>(`${BASE}/api/${alias}?allowStale=true`);
    return {
      provider: this.code,
      symbol: "XAUUSD",
      bid: data.bid,
      ask: data.ask,
      mid: data.mid,
      spread: data.spread,
      sourceTimestamp: data.timestamp,
      receivedAt,
      sourceLabel: data.source || "biquote",
      stale: Boolean(data.stale),
      marketState: data.marketState,
      direction: data.direction,
      dayHigh: data.high ?? null,
      dayLow: data.low ?? null,
      dayChangePct: data.dayDiffPercent ?? null,
    };
  }

  async getCandles(symbol: string, timeframe: Timeframe, limit: number): Promise<Candle[]> {
    const alias = aliasFor(this.code, symbol);
    const receivedAt = new Date().toISOString();
    const interval = TIMEFRAME_TO_BIQUOTE[timeframe];
    const data = await getJson<{
      bars: Array<{
        openTime: string;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
        tickVolume: number;
        isOpen: boolean;
      }>;
    }>(`${BASE}/api/${alias}/ohlc?interval=${interval}&limit=${limit}`);
    return data.bars
      .map((bar) => ({
        provider: this.code,
        symbol: "XAUUSD",
        timeframe,
        openTime: bar.openTime,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
        tickVolume: bar.tickVolume,
        complete: !bar.isOpen,
        sourceTimestamp: bar.openTime,
        receivedAt,
      }))
      .sort((a, b) => Date.parse(a.openTime) - Date.parse(b.openTime));
  }
}

type CalendarRow = {
  id: string;
  time: string;
  countryCode: string;
  currency: string | null;
  name: string;
  importance: string;
  actual: number | null;
  forecast: number | null;
  previous: number | null;
  source?: string;
};

function mapCalendarRow(row: CalendarRow): CalendarEvent {
  return {
    id: row.id,
    time: row.time,
    countryCode: row.countryCode,
    currency: row.currency,
    name: row.name,
    importance: row.importance,
    actual: row.actual,
    forecast: row.forecast,
    previous: row.previous,
    source: row.source || "biquote",
  };
}

export async function fetchCalendar(limit = 8): Promise<CalendarEvent[]> {
  const rows = await getJson<CalendarRow[]>(`${BASE}/api/calendar?countries=US,EU,GB&importance=high&limit=${limit}`);
  return rows.map(mapCalendarRow);
}

export async function fetchCalendarRange(input: {
  from: string;
  to: string;
  countries?: string;
  importance?: string;
}, options?: RetryOptions): Promise<CalendarEvent[]> {
  const params = new URLSearchParams({
    from: input.from,
    to: input.to,
    countries: input.countries ?? "US,EU,GB,JP,CN,AU,CA,CH",
  });
  if (input.importance) params.set("importance", input.importance);
  const rows = await fetchJson<CalendarRow[]>(`${BASE}/api/calendar?${params.toString()}`, {}, options);
  return rows.map(mapCalendarRow);
}

export async function fetchNews(limit = 5): Promise<NewsItem[]> {
  const count = Math.max(0, Math.min(20, Math.trunc(Number.isFinite(limit) ? limit : 5)));
  if (!count) return [];
  let primary: NewsItem[] = [];
  let primaryAvailable = false;
  try {
    const rows = await fetchJson<unknown>(`${BASE}/api/news/market?symbol=XAUUSD&maxResults=${count}`, {}, { attempts: 1, timeoutMs: 8000 });
    primary = mergeNews(normalizeBiquoteNews(rows), [], count);
    primaryAvailable = true;
  } catch {
    // A malformed/failed primary feed must not suppress the independent sources.
  }
  if (primary.length >= count) return primary;
  try {
    return mergeNews(primary, await officialMacroNews(), count);
  } catch (error) {
    if (primaryAvailable) return primary;
    throw error;
  }
}
