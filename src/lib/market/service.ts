import { env } from "@/lib/config";
import { BiquoteProvider } from "@/lib/market/biquote";
import { OandaProvider, TwelveDataProvider } from "@/lib/market/keyed";
import { SwissquoteQuoteProvider } from "@/lib/market/swissquote";
import type { Candle, MarketDataProvider, Quote } from "@/lib/market/types";
import { isQuoteStale, quotesDisagree, validateCandles } from "@/lib/market/validate";
import type { Timeframe } from "@/lib/config";
import { sql } from "@/lib/db";

export function primaryProvider(): MarketDataProvider {
  const selected = env("MARKET_DATA_PRIMARY") || "biquote";
  if (selected === "twelve_data" && env("TWELVE_DATA_API_KEY")) {
    return new TwelveDataProvider(env("TWELVE_DATA_API_KEY"));
  }
  if (selected === "oanda" && env("OANDA_API_TOKEN")) {
    return new OandaProvider(env("OANDA_API_TOKEN"), env("OANDA_ENV") || "practice");
  }
  return new BiquoteProvider();
}

export async function loadQuote(symbol = "XAUUSD"): Promise<{
  quote: Quote;
  crossCheck: Quote | null;
  disagreement: boolean;
  stale: boolean;
  usedFallback: boolean;
}> {
  let quote: Quote | null = null;
  let primaryError: unknown = null;
  try {
    quote = await primaryProvider().getQuote(symbol);
  } catch (error) {
    primaryError = error;
  }
  let crossCheck: Quote | null = null;
  try {
    crossCheck = await new SwissquoteQuoteProvider().getQuote();
  } catch {
    crossCheck = null;
  }
  let usedFallback = false;
  const primaryStale = quote ? isQuoteStale(quote, 120) : true;
  if ((!quote || primaryStale) && crossCheck && !isQuoteStale(crossCheck, 120)) {
    quote = {
      ...crossCheck,
      dayHigh: quote?.dayHigh ?? null,
      dayLow: quote?.dayLow ?? null,
      dayChangePct: quote?.dayChangePct ?? null,
      direction: quote?.direction,
    };
    usedFallback = true;
  }
  if (!quote) {
    throw primaryError instanceof Error ? primaryError : new Error("quote unavailable");
  }
  const stale = isQuoteStale(quote, 120);
  const disagreement = crossCheck && !usedFallback ? quotesDisagree(quote, crossCheck, 3) : false;
  return { quote, crossCheck, disagreement, stale, usedFallback };
}

export async function loadCandles(timeframe: Timeframe, limit = 120): Promise<{
  candles: Candle[];
  issues: string[];
}> {
  const candles = await primaryProvider().getCandles("XAUUSD", timeframe, limit);
  return { candles, issues: validateCandles(candles.filter((candle) => candle.complete), timeframe) };
}

export async function persistMarketSnapshot(): Promise<{ quote: Quote; storedCandles: number }> {
  const { quote } = await loadQuote();
  const provider = await sql<{ id: string }>("select id from market_data_providers where code = $1", [quote.provider]);
  const instrument = await sql<{ id: string }>("select id from instruments where symbol = 'XAUUSD'");
  if (!provider[0] || !instrument[0]) throw new Error("seed data missing");
  await sql(
    `insert into market_quotes
      (provider_id, instrument_id, bid, ask, mid, spread, source_timestamp, source_label, is_stale)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      provider[0].id,
      instrument[0].id,
      quote.bid,
      quote.ask,
      quote.mid,
      quote.spread,
      quote.sourceTimestamp,
      quote.sourceLabel,
      quote.stale,
    ],
  );
  let storedCandles = 0;
  for (const timeframe of ["M5", "M15", "H1", "H4", "D1"] as Timeframe[]) {
    const { candles } = await loadCandles(timeframe, 220);
    for (const candle of candles) {
      await sql(
        `insert into market_candles
          (provider_id, instrument_id, timeframe, open_time, open, high, low, close, volume, tick_volume, is_complete, source_timestamp)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         on conflict (provider_id, instrument_id, timeframe, open_time)
         do update set open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close,
           volume = excluded.volume, tick_volume = excluded.tick_volume, is_complete = excluded.is_complete,
           received_at = now()`,
        [
          provider[0].id,
          instrument[0].id,
          candle.timeframe,
          candle.openTime,
          candle.open,
          candle.high,
          candle.low,
          candle.close,
          candle.volume,
          candle.tickVolume,
          candle.complete,
          candle.sourceTimestamp,
        ],
      );
      storedCandles += 1;
    }
  }
  await sql("insert into data_health_events (provider_code, status, detail) values ($1,$2,$3)", [
    quote.provider,
    quote.stale ? "stale" : "ok",
    `mid ${quote.mid} source ${quote.sourceLabel}`,
  ]);
  return { quote, storedCandles };
}
