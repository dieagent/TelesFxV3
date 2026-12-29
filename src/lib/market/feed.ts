import { TIMEFRAME_TO_BIQUOTE, type Timeframe } from "@/lib/config";
import { sql } from "@/lib/db";
import { fetchJson } from "@/lib/market/http";
import { weekClosed, type MarketSpec } from "@/lib/market/instruments";
import type { Candle, Quote } from "@/lib/market/types";

const BASE = "https://biquote.io/api";
const FAST = { attempts: 2, timeoutMs: 6000, backoffMs: 200 };
const MAX_AGE_MS = 120_000;

export type MarketQuote = { quote: Quote; live: boolean; disagreement: boolean; reason: string };

type RawQuote = { bid?: number; ask?: number; mid?: number; spread?: number; timestamp?: string; source?: string; stale?: boolean; marketState?: string };

async function rawQuote(feed: string): Promise<RawQuote> {
  return fetchJson<RawQuote>(`${BASE}/${feed}?allowStale=true`, {}, FAST);
}

/** A price counts as live only when it is fresh, two-sided and inside the market's trading week. */
export async function fetchMarketQuote(market: MarketSpec, now = new Date()): Promise<MarketQuote> {
  const raw = await rawQuote(market.feed);
  const bid = Number(raw.bid);
  const ask = Number(raw.ask);
  const mid = Number(raw.mid ?? (bid + ask) / 2);
  const time = Date.parse(String(raw.timestamp ?? ""));
  if (![bid, ask, mid, time].every(Number.isFinite) || bid <= 0 || ask < bid) throw new Error(`${market.symbol} quote is not usable`);
  const quote: Quote = {
    provider: "biquote", symbol: market.symbol, bid, ask, mid, spread: ask - bid,
    sourceTimestamp: new Date(time).toISOString(), receivedAt: now.toISOString(),
    sourceLabel: raw.source || "biquote", stale: Boolean(raw.stale), marketState: raw.marketState,
  };
  const age = now.getTime() - time;
  const reason = weekClosed(market, now) || (raw.marketState && raw.marketState !== "open") ? "Market closed"
    : raw.stale || age > MAX_AGE_MS || age < -MAX_AGE_MS ? "Price is delayed" : "";
  let disagreement = false;
  if (!reason && market.cross) {
    const other = await rawQuote(market.cross).catch(() => null);
    const otherMid = Number(other?.mid);
    disagreement = Boolean(other && !other.stale && Number.isFinite(otherMid) && Math.abs(otherMid - mid) > mid * market.crossShare);
  }
  quote.stale = Boolean(reason);
  return { quote, live: !reason, disagreement, reason };
}

export async function fetchMarketCandles(market: MarketSpec, timeframe: Timeframe, limit = 220): Promise<Candle[]> {
  const receivedAt = new Date().toISOString();
  const data = await fetchJson<{ bars?: Array<{ openTime: string; open: number; high: number; low: number; close: number; volume?: number; tickVolume?: number; isOpen?: boolean }> }>(
    `${BASE}/${market.feed}/ohlc?interval=${TIMEFRAME_TO_BIQUOTE[timeframe]}&limit=${limit}`, {}, FAST,
  );
  return (data.bars ?? []).map((bar) => ({
    provider: "biquote", symbol: market.symbol, timeframe, openTime: new Date(bar.openTime).toISOString(),
    open: bar.open, high: bar.high, low: bar.low, close: bar.close,
    volume: bar.volume ?? null, tickVolume: bar.tickVolume ?? null,
    complete: !bar.isOpen, sourceTimestamp: bar.openTime, receivedAt,
  })).sort((a, b) => Date.parse(a.openTime) - Date.parse(b.openTime));
}

/** One statement for the whole batch, so a tick can store many markets. */
export async function storeCandles(symbol: string, candles: Candle[], fallbackProvider = "biquote"): Promise<number> {
  const rows = [...new Map(candles.map((candle) => [`${candle.timeframe}:${Date.parse(candle.openTime)}`, candle])).values()];
  if (!rows.length) return 0;
  await sql(
    `insert into market_candles
       (provider_id, instrument_id, timeframe, open_time, open, high, low, close, volume, tick_volume, is_complete, source_timestamp)
     select coalesce(p.id, f.id), i.id, r.timeframe, r.open_time, r.open, r.high, r.low, r.close, r.volume, r.tick_volume, r.complete, r.source_time
     from jsonb_to_recordset($2::jsonb) as r(provider text, timeframe text, open_time timestamptz, open numeric, high numeric, low numeric, close numeric, volume numeric, tick_volume numeric, complete boolean, source_time timestamptz)
     join instruments i on i.symbol = $1
     join market_data_providers f on f.code = $3
     left join market_data_providers p on p.code = r.provider
     on conflict (provider_id, instrument_id, timeframe, open_time)
     do update set open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close,
       volume = excluded.volume, tick_volume = excluded.tick_volume, is_complete = excluded.is_complete, received_at = now()`,
    [symbol, JSON.stringify(rows.map((c) => ({
      provider: c.provider, timeframe: c.timeframe, open_time: c.openTime, open: c.open, high: c.high, low: c.low, close: c.close,
      volume: c.volume, tick_volume: c.tickVolume, complete: c.complete, source_time: c.sourceTimestamp,
    }))), fallbackProvider],
  );
  return rows.length;
}
