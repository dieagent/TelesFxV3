import { env } from "@/lib/config";
import { BiquoteProvider } from "@/lib/market/biquote";
import { OandaProvider, TwelveDataProvider } from "@/lib/market/keyed";
import { SwissquoteQuoteProvider } from "@/lib/market/swissquote";
import type { Candle, MarketDataProvider, Quote } from "@/lib/market/types";
import { quotesDisagree, validateCandles } from "@/lib/market/validate";
import type { Timeframe } from "@/lib/config";
import { sql, sqlOne } from "@/lib/db";
import { CHART_TIMEFRAMES, aggregateCandles, candlesAreUsable, finerSourcesFor } from "@/lib/market/aggregate";
import { withRetry } from "@/lib/market/http";
import { classifyQuoteStatus, type MarketDataStatus, marketStatusLabel } from "@/lib/market/status";
import { loadStoredCandles } from "@/lib/market/store";

export type LoadedQuote = {
  quote: Quote;
  crossCheck: Quote | null;
  disagreement: boolean;
  stale: boolean;
  status: MarketDataStatus;
  statusLabel: string;
  delayedAfterSeconds: number;
  usedFallback: boolean;
};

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

export function candleProviders(): MarketDataProvider[] {
  const providers: MarketDataProvider[] = [primaryProvider()];
  if (env("TWELVE_DATA_API_KEY") && providers[0].code !== "twelve_data") {
    providers.push(new TwelveDataProvider(env("TWELVE_DATA_API_KEY")));
  }
  if (env("OANDA_API_TOKEN") && providers[0].code !== "oanda") {
    providers.push(new OandaProvider(env("OANDA_API_TOKEN"), env("OANDA_ENV") || "practice"));
  }
  if (providers[0].code !== "biquote") providers.push(new BiquoteProvider());
  return providers;
}

export function quoteFallbackProviders(): MarketDataProvider[] {
  const fallbacks: MarketDataProvider[] = [];
  const primary = primaryProvider();
  const preferred = env("MARKET_DATA_FALLBACK") || "swissquote";
  if (preferred === "swissquote" && primary.code !== "swissquote") {
    fallbacks.push(new SwissquoteQuoteProvider());
  }
  if (env("TWELVE_DATA_API_KEY") && primary.code !== "twelve_data") {
    fallbacks.push(new TwelveDataProvider(env("TWELVE_DATA_API_KEY")));
  }
  if (env("OANDA_API_TOKEN") && primary.code !== "oanda") {
    fallbacks.push(new OandaProvider(env("OANDA_API_TOKEN"), env("OANDA_ENV") || "practice"));
  }
  if (primary.code !== "swissquote" && !fallbacks.some((provider) => provider.code === "swissquote")) {
    fallbacks.push(new SwissquoteQuoteProvider());
  }
  if (primary.code !== "biquote" && !fallbacks.some((provider) => provider.code === "biquote")) {
    fallbacks.push(new BiquoteProvider());
  }
  return fallbacks;
}

async function delayedAfterSeconds(): Promise<number> {
  try {
    const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'quote_stale_seconds'");
    const parsed = typeof row?.value === "number" ? row.value : Number(row?.value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 120;
  } catch {
    return 120;
  }
}

async function fetchQuote(provider: MarketDataProvider, symbol: string): Promise<Quote> {
  return withRetry(() => provider.getQuote(symbol), { attempts: 3, backoffMs: 200 });
}

function quoteIsUsable(quote: Quote): boolean {
  return Number.isFinite(quote.mid) && quote.mid > 0 && Boolean(quote.sourceTimestamp);
}

async function loadStoredQuote(): Promise<Quote | null> {
  try {
    const row = await sqlOne<{
      bid: string | null;
      ask: string | null;
      mid: string;
      spread: string | null;
      source_timestamp: string;
      received_at: string;
      source_label: string | null;
      is_stale: boolean;
      provider_code: string;
    }>(
      `select q.bid::text, q.ask::text, q.mid::text, q.spread::text, q.source_timestamp, q.received_at,
              q.source_label, q.is_stale, p.code as provider_code
         from market_quotes q
         join market_data_providers p on p.id = q.provider_id
         join instruments i on i.id = q.instrument_id
        where i.symbol = 'XAUUSD'
        order by q.source_timestamp desc
        limit 1`,
    );
    if (!row) return null;
    return {
      provider: row.provider_code,
      symbol: "XAUUSD",
      bid: row.bid === null ? null : Number(row.bid),
      ask: row.ask === null ? null : Number(row.ask),
      mid: Number(row.mid),
      spread: row.spread === null ? null : Number(row.spread),
      sourceTimestamp: new Date(row.source_timestamp).toISOString(),
      receivedAt: new Date(row.received_at).toISOString(),
      sourceLabel: row.source_label || row.provider_code,
      stale: row.is_stale,
    };
  } catch {
    return null;
  }
}

function pickFresher(current: Quote | null, candidate: Quote, delayedAfter: number, now: Date): Quote {
  if (!current) return candidate;
  const currentStatus = classifyQuoteStatus(current, now, delayedAfter);
  const candidateStatus = classifyQuoteStatus(candidate, now, delayedAfter);
  if (currentStatus !== "live" && candidateStatus === "live") return candidate;
  if (Date.parse(candidate.sourceTimestamp) > Date.parse(current.sourceTimestamp) && candidateStatus !== "delayed") {
    return candidate;
  }
  if (currentStatus === "delayed" && candidateStatus !== "delayed") return candidate;
  return current;
}

export async function loadQuote(symbol = "XAUUSD"): Promise<LoadedQuote> {
  const now = new Date();
  const delayedAfter = await delayedAfterSeconds();
  const errors: string[] = [];
  let quote: Quote | null = null;
  let usedFallback = false;
  const primaryCode = primaryProvider().code;

  try {
    const primary = await fetchQuote(primaryProvider(), symbol);
    if (quoteIsUsable(primary)) quote = primary;
  } catch (error) {
    errors.push(error instanceof Error ? error.message : "primary quote failed");
  }

  const primaryStatus = quote ? classifyQuoteStatus(quote, now, delayedAfter) : "delayed";
  if (!quote || primaryStatus !== "live") {
    for (const fallback of quoteFallbackProviders()) {
      try {
        const candidate = await fetchQuote(fallback, symbol);
        if (!quoteIsUsable(candidate)) continue;
        const previousProvider = quote?.provider;
        quote = pickFresher(quote, candidate, delayedAfter, now);
        if (quote.provider !== primaryCode) usedFallback = true;
        if (previousProvider && quote.provider !== previousProvider) usedFallback = quote.provider !== primaryCode;
        if (classifyQuoteStatus(quote, now, delayedAfter) === "live") break;
      } catch (error) {
        errors.push(error instanceof Error ? error.message : `${fallback.code} quote failed`);
      }
    }
  }

  if (!quote) {
    quote = await loadStoredQuote();
  }
  if (!quote) {
    throw new Error(errors[0] || "XAUUSD quote unavailable");
  }

  let crossCheck: Quote | null = null;
  if (quote.provider !== "swissquote") {
    try {
      crossCheck = await fetchQuote(new SwissquoteQuoteProvider(), symbol);
    } catch {
      crossCheck = null;
    }
  }

  const status = classifyQuoteStatus(quote, now, delayedAfter);
  const disagreement = crossCheck ? quotesDisagree(quote, crossCheck, 3) : false;
  return {
    quote: { ...quote, stale: status !== "live" },
    crossCheck,
    disagreement,
    stale: status !== "live",
    status,
    statusLabel: marketStatusLabel(status),
    delayedAfterSeconds: delayedAfter,
    usedFallback,
  };
}

async function fetchCandlesFromProviders(timeframe: Timeframe, limit: number): Promise<Candle[]> {
  const errors: string[] = [];
  for (const provider of candleProviders()) {
    try {
      const candles = await withRetry(() => provider.getCandles("XAUUSD", timeframe, limit), { attempts: 3, backoffMs: 200 });
      if (candlesAreUsable(candles)) return candles;
    } catch (error) {
      errors.push(error instanceof Error ? error.message : `${provider.code} candles failed`);
    }
  }
  if (errors.length) {
    // Fall through to stored or aggregated candles.
  }
  return [];
}

async function aggregateFromFiner(timeframe: Timeframe, limit: number): Promise<Candle[]> {
  for (const sourceTf of finerSourcesFor(timeframe)) {
    const live = await fetchCandlesFromProviders(sourceTf, Math.min(500, limit * 8));
    const source = live.length ? live : await loadStoredCandles(sourceTf, Math.min(500, limit * 8)).catch(() => []);
    const aggregated = aggregateCandles(source, timeframe).slice(-limit);
    if (candlesAreUsable(aggregated)) return aggregated;
  }
  return [];
}

export async function loadCandles(timeframe: Timeframe, limit = 120): Promise<{
  candles: Candle[];
  issues: string[];
}> {
  let candles = await fetchCandlesFromProviders(timeframe, limit);
  if (!candlesAreUsable(candles)) {
    candles = await loadStoredCandles(timeframe, limit).catch(() => []);
  }
  if (!candlesAreUsable(candles)) {
    candles = await aggregateFromFiner(timeframe, limit);
  }
  return { candles, issues: validateCandles(candles.filter((candle) => candle.complete), timeframe) };
}

export async function loadChartCandles(timeframe: Timeframe, limit = 80): Promise<{
  timeframe: Timeframe;
  candles: Candle[];
  available: boolean;
  issues: string[];
}> {
  const loaded = await loadCandles(timeframe, limit);
  return {
    timeframe,
    candles: loaded.candles,
    available: candlesAreUsable(loaded.candles),
    issues: loaded.issues,
  };
}

export async function ensureChartTimeframes(limit = 80): Promise<Record<string, { available: boolean; count: number }>> {
  const report: Record<string, { available: boolean; count: number }> = {};
  for (const timeframe of CHART_TIMEFRAMES) {
    const loaded = await loadChartCandles(timeframe, limit);
    report[timeframe] = { available: loaded.available, count: loaded.candles.length };
  }
  return report;
}

async function providerId(code: string): Promise<string | null> {
  const rows = await sql<{ id: string }>("select id from market_data_providers where code = $1", [code]);
  return rows[0]?.id ?? null;
}

export async function persistMarketSnapshot(): Promise<{ quote: Quote; storedCandles: number; status: MarketDataStatus }> {
  const loaded = await loadQuote();
  const { quote, status } = loaded;
  const quoteProvider = await providerId(quote.provider);
  const instrument = await sql<{ id: string }>("select id from instruments where symbol = 'XAUUSD'");
  if (!quoteProvider || !instrument[0]) throw new Error("seed data missing");
  await sql(
    `insert into market_quotes
      (provider_id, instrument_id, bid, ask, mid, spread, source_timestamp, source_label, is_stale)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      quoteProvider,
      instrument[0].id,
      quote.bid,
      quote.ask,
      quote.mid,
      quote.spread,
      quote.sourceTimestamp,
      quote.sourceLabel,
      status !== "live",
    ],
  );
  let storedCandles = 0;
  for (const timeframe of CHART_TIMEFRAMES) {
    const { candles } = await loadCandles(timeframe, 220);
    if (!candles.length) continue;
    const candleProvider = (await providerId(candles[0].provider)) ?? quoteProvider;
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
          candleProvider,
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
    status,
    `mid ${quote.mid} source ${quote.sourceLabel} status ${marketStatusLabel(status)}`,
  ]);
  return { quote, storedCandles, status };
}
