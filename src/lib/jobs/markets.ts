import { hasSwingStrategy } from "@/lib/analysis/swing";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import type { Timeframe } from "@/lib/config";
import { fetchCalendarRange } from "@/lib/market/biquote";
import { fetchMarketCandles, fetchMarketQuote, storeCandles, type MarketQuote } from "@/lib/market/feed";
import { loadMarketLists, isMarket, marketSpec, type MarketSpec } from "@/lib/market/instruments";
import { loadMarketStates, saveMarketStates, type MarketStates } from "@/lib/market/state";
import type { CalendarEvent, Candle } from "@/lib/market/types";
import { validateCandles } from "@/lib/market/validate";
import { loadSignalSettings } from "@/lib/signals/settings";
import { runSignalEngine } from "@/lib/signals/engine";
import { loadMonitorableSignals, type SignalRow } from "@/lib/signals/store";

const FRAMES: Timeframe[] = ["D1", "H4", "H1", "M15", "M5"];
/** The tick lease is two minutes; whatever is left is picked up by the next tick, oldest first. */
const BUDGET_MS = 40_000;
const PARALLEL = 5;
const BAR_MS = 5 * 60_000;

async function inBatches<T, R>(items: T[], run: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = [];
  for (let i = 0; i < items.length; i += PARALLEL) results.push(...await Promise.allSettled(items.slice(i, i + PARALLEL).map(run)));
  return results;
}

/** High-impact events around now for every currency the desk trades. */
async function calendarAround(now: Date): Promise<CalendarEvent[] | null> {
  const day = (offset: number) => new Date(now.getTime() + offset * 3_600_000).toISOString().slice(0, 10);
  try {
    return await fetchCalendarRange({ from: day(-3), to: day(24), countries: "US,EU,GB,JP,AU,CA,CH", importance: "high" }, { attempts: 2, timeoutMs: 6000 });
  } catch {
    return null;
  }
}

const COUNTRY: Record<string, string> = { US: "USD", EU: "EUR", GB: "GBP", UK: "GBP", JP: "JPY", AU: "AUD", CA: "CAD", CH: "CHF" };
export function eventCurrency(event: CalendarEvent): string {
  return (event.currency || COUNTRY[(event.countryCode ?? "").toUpperCase()] || "").toUpperCase();
}

export type MarketsReport = { prices: number; analysed: string[]; created: string[]; failed: string[] };

/** Every market except gold, which the tick already handles. Each market fails on its own. */
export async function runMarkets(options: {
  transport: TelegramTransport | null;
  notifyOwner?: (signal: SignalRow) => Promise<void>;
  now?: Date;
}): Promise<MarketsReport> {
  const report: MarketsReport = { prices: 0, analysed: [], created: [], failed: [] };
  const lists = await loadMarketLists();
  if (!lists.started) return report;
  const now = options.now ?? new Date();
  const started = Date.now();
  const listed = new Set([...lists.public, ...lists.vip]);
  // A market that was switched off keeps its prices until its last posted signal has a result.
  const running = (await loadMonitorableSignals()).map((signal) => signal.symbol ?? "XAUUSD");
  const watched = [...new Set([...listed, ...running])].filter((symbol) => symbol !== "XAUUSD" && isMarket(symbol)).map(marketSpec);
  // Profit in yen, francs or Canadian dollars needs the dollar rate of that currency.
  const rates = [...new Set(watched.filter((market) => market.quote !== "USD").map((market) => `USD${market.quote}`))]
    .filter((symbol) => isMarket(symbol) && !watched.some((market) => market.symbol === symbol)).map(marketSpec);
  const markets = [...watched, ...rates];
  const before = await loadMarketStates();
  const changes: MarketStates = {};
  const quotes = new Map<string, MarketQuote>();

  const loaded = await inBatches(markets, (market) => fetchMarketQuote(market, now));
  loaded.forEach((result, index) => {
    const symbol = markets[index].symbol;
    const last = before[symbol];
    if (result.status === "rejected") {
      report.failed.push(symbol);
      changes[symbol] = { price: last?.price ?? 0, at: last?.at ?? now.toISOString(), live: false, note: "Price feed did not answer", checkedAt: now.toISOString(), lastBar: last?.lastBar };
      return;
    }
    const { quote, live, disagreement, reason } = result.value;
    quotes.set(symbol, result.value);
    report.prices += 1;
    changes[symbol] = { price: quote.mid, at: quote.sourceTimestamp, live, note: reason || (disagreement ? "Two sources disagree" : last?.live ? last.note : "Checking"), checkedAt: now.toISOString(), lastBar: last?.lastBar };
  });
  await saveMarketStates(changes);

  // Strategies read closed candles only, so a market is analysed once per closed M5 candle.
  const bar = new Date(Math.floor(now.getTime() / BAR_MS) * BAR_MS).toISOString();
  const due = watched
    .filter((market) => quotes.get(market.symbol)?.live && before[market.symbol]?.lastBar !== bar)
    .sort((a, b) => String(before[a.symbol]?.lastBar ?? "").localeCompare(String(before[b.symbol]?.lastBar ?? "")));
  if (!due.length) return report;
  // While the desk is paused, prices and candles stay fresh for open signals, but no new setups are searched.
  const search = (await loadSignalSettings()).publicationEnabled;
  const calendar = await calendarAround(now);
  for (const market of due) {
    if (Date.now() - started > BUDGET_MS) break;
    let note = "Feed is good";
    try {
      const result = await analyse(market, quotes.get(market.symbol)!, calendar, options, now, search && listed.has(market.symbol));
      report.analysed.push(market.symbol);
      report.created.push(...result.created);
      if (result.issues.length) note = "Candles have a gap, signals wait";
    } catch (error) {
      report.failed.push(market.symbol);
      note = `Check failed: ${error instanceof Error ? error.message.slice(0, 80) : "unknown"}`;
    }
    await saveMarketStates({ [market.symbol]: { ...changes[market.symbol], note, lastBar: bar } });
  }
  return report;
}

async function analyse(
  market: MarketSpec,
  current: MarketQuote,
  calendar: CalendarEvent[] | null,
  options: { transport: TelegramTransport | null; notifyOwner?: (signal: SignalRow) => Promise<void> },
  now: Date,
  search: boolean,
): Promise<{ created: string[]; issues: string[] }> {
  const frames = await Promise.all(FRAMES.map((timeframe) => fetchMarketCandles(market, timeframe)));
  const candles = Object.fromEntries(FRAMES.map((timeframe, index) => [timeframe, frames[index]])) as Partial<Record<Timeframe, Candle[]>>;
  // The signal card and the result monitor read these. A daily signal shows daily candles.
  await storeCandles(market.symbol, [...(candles.M15 ?? []), ...(candles.H1 ?? []).slice(-90), ...(hasSwingStrategy(market.symbol) ? (candles.D1 ?? []).slice(-90) : [])]);
  const issues = [...new Set(FRAMES.flatMap((timeframe) => validateCandles((candles[timeframe] ?? []).filter((candle) => candle.complete), timeframe).map((issue) => `${timeframe} ${issue}`)))];
  if (!search) return { created: [], issues };
  const engine = await runSignalEngine({
    market,
    now,
    transport: options.transport,
    notifyOwner: options.notifyOwner,
    bundle: {
      quote: current.quote,
      stale: !current.live,
      disagreement: current.disagreement,
      candles,
      candleIssues: issues,
      calendar: calendar?.filter((event) => market.news.includes(eventCurrency(event))) ?? null,
    },
  });
  return { created: engine.created, issues };
}
