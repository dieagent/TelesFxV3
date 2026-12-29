import type { Timeframe } from "@/lib/config";
import { sql } from "@/lib/db";
import type { Candle } from "@/lib/market/types";

export async function loadStoredCandles(timeframe: Timeframe, limit = 220, afterOpenTime?: string, symbol = "XAUUSD"): Promise<Candle[]> {
  const rows = await sql<{
    timeframe: Timeframe;
    open_time: string;
    open: string;
    high: string;
    low: string;
    close: string;
    volume: string | null;
    tick_volume: string | null;
    is_complete: boolean;
    source_timestamp: string;
    received_at: string;
    provider_code: string;
  }>(
    `select c.timeframe, c.open_time, c.open::text, c.high::text, c.low::text, c.close::text,
            c.volume::text, c.tick_volume::text, c.is_complete, c.source_timestamp, c.received_at, p.code as provider_code
     from market_candles c
     join market_data_providers p on p.id = c.provider_id
     join instruments i on i.id = c.instrument_id
     where i.symbol = $4 and c.timeframe = $1
       and ($3::timestamptz is null or (c.open_time > $3::timestamptz and c.is_complete))
     order by case when $3::timestamptz is not null then c.open_time end asc, c.open_time desc, c.received_at desc
     limit $2`,
    [timeframe, limit, afterOpenTime ?? null, symbol],
  );
  return rows
    .map((row) => ({
      provider: row.provider_code,
      symbol,
      timeframe: row.timeframe,
      openTime: new Date(row.open_time).toISOString(),
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      volume: row.volume === null ? null : Number(row.volume),
      tickVolume: row.tick_volume === null ? null : Number(row.tick_volume),
      complete: row.is_complete,
      sourceTimestamp: new Date(row.source_timestamp).toISOString(),
      receivedAt: new Date(row.received_at).toISOString(),
    }))
    .sort((a, b) => Date.parse(a.openTime) - Date.parse(b.openTime));
}

export async function loadStoredCandlesAfter(timeframe: Timeframe, afterOpenTime: string | null, limit = 200, symbol = "XAUUSD"): Promise<Candle[]> {
  const candles = await loadStoredCandles(timeframe, limit, afterOpenTime ? new Date(afterOpenTime).toISOString() : undefined, symbol);
  if (!afterOpenTime) return candles.filter((candle) => candle.complete);
  const after = Date.parse(afterOpenTime);
  return candles.filter((candle) => candle.complete && Date.parse(candle.openTime) > after);
}
