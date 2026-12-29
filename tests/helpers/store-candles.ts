import { sql } from "@/lib/db";
import { series } from "./candles";

/** A few recorded M15 candles, enough for the signal card. */
export async function persistCandlesForTest(): Promise<void> {
  const candles = series({ timeframe: "M15", count: 40, start: 2630, step: 0.5, startTime: "2025-12-31T00:00:00Z", intervalMs: 900_000 });
  for (const row of candles) {
    await sql(
      `insert into market_candles (provider_id, instrument_id, timeframe, open_time, open, high, low, close, is_complete, source_timestamp, received_at)
       select (select id from market_data_providers order by id limit 1), i.id, 'M15', $1::timestamptz, $2, $3, $4, $5, true, $1::timestamptz, $1::timestamptz
       from instruments i where i.symbol = 'XAUUSD' on conflict do nothing`,
      [row.openTime, row.open, row.high, row.low, row.close],
    );
  }
}
