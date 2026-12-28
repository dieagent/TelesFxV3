import type { Timeframe } from "@/lib/config";
import { formatGoldPrice, formatPercent, formatSignedGoldChange } from "@/lib/format/price";
import { formatDeskTimestamp } from "@/lib/format/time";
import { CHART_TIMEFRAMES, type ChartTimeframe } from "@/lib/market/aggregate";
import { loadCalendarWeekView, type CalendarWeekView } from "@/lib/market/calendar";
import { loadMarketMoodView, type MarketMoodView } from "@/lib/market/mood";
import { computeSessionDayStats, type SessionDayStats } from "@/lib/market/session-day";
import { loadCandles, loadChartCandles, loadQuote, type LoadedQuote } from "@/lib/market/service";
import { loadStoredCandles } from "@/lib/market/store";
import { marketStatusLabel, type MarketDataStatus } from "@/lib/market/status";
import { loadDisplayTimeZone } from "@/lib/settings/display";
import { sessionLabel } from "@/lib/sessions";

export { CHART_TIMEFRAMES, type ChartTimeframe };
export { loadCalendarWeekView, type CalendarWeekView };
export { loadMarketMoodView, type MarketMoodView };
export { loadChartCandles, loadQuote };
export type { LoadedQuote, MarketDataStatus, SessionDayStats };

export type MarketSnapshotView = {
  symbol: "XAUUSD";
  price: string | null;
  bid: string | null;
  ask: string | null;
  spread: string | null;
  dayHigh: string | null;
  dayLow: string | null;
  dayOpen: string | null;
  change: string | null;
  changePct: string | null;
  session: string;
  status: MarketDataStatus;
  statusLabel: string;
  updatedAt: string | null;
  updatedRelative: string | null;
  updatedCombined: string | null;
  source: string;
  timezone: string;
  raw: {
    mid: number;
    bid: number | null;
    ask: number | null;
    spread: number | null;
    dayHigh: number | null;
    dayLow: number | null;
    dayOpen: number | null;
    change: number | null;
    changePct: number | null;
    sourceTimestamp: string;
  };
};

async function sessionCandles() {
  try {
    const stored = await loadStoredCandles("M15", 200);
    if (stored.length) return stored;
  } catch {
    // Fall through to a live candle fetch.
  }
  try {
    return (await loadCandles("M15", 200)).candles;
  } catch {
    try {
      return (await loadCandles("H1", 48)).candles;
    } catch {
      return [];
    }
  }
}

export async function loadSessionDayStats(currentPrice?: number | null, now = new Date()): Promise<SessionDayStats> {
  const candles = await sessionCandles();
  return computeSessionDayStats({ candles, currentPrice, now });
}

export async function loadMarketSnapshotView(now = new Date()): Promise<MarketSnapshotView> {
  const timeZone = await loadDisplayTimeZone();
  const loaded = await loadQuote();
  const stats = await loadSessionDayStats(loaded.quote.mid, now);
  const stamp = formatDeskTimestamp(loaded.quote.sourceTimestamp, timeZone, now);
  return {
    symbol: "XAUUSD",
    price: formatGoldPrice(loaded.quote.mid),
    bid: formatGoldPrice(loaded.quote.bid),
    ask: formatGoldPrice(loaded.quote.ask),
    spread: formatGoldPrice(loaded.quote.spread),
    dayHigh: formatGoldPrice(stats.dayHigh),
    dayLow: formatGoldPrice(stats.dayLow),
    dayOpen: formatGoldPrice(stats.dayOpen),
    change: formatSignedGoldChange(stats.change),
    changePct: formatPercent(stats.changePct),
    session: sessionLabel(now),
    status: loaded.status,
    statusLabel: loaded.statusLabel,
    updatedAt: stamp?.absolute ?? null,
    updatedRelative: stamp?.relative ?? null,
    updatedCombined: stamp?.combined ?? null,
    source: `${loaded.quote.provider}/${loaded.quote.sourceLabel}`,
    timezone: timeZone,
    raw: {
      mid: loaded.quote.mid,
      bid: loaded.quote.bid,
      ask: loaded.quote.ask,
      spread: loaded.quote.spread,
      dayHigh: stats.dayHigh,
      dayLow: stats.dayLow,
      dayOpen: stats.dayOpen,
      change: stats.change,
      changePct: stats.changePct,
      sourceTimestamp: loaded.quote.sourceTimestamp,
    },
  };
}

export function snapshotHidesMissingRows(view: MarketSnapshotView): boolean {
  return view.dayHigh === null && view.dayLow === null && view.change === null;
}

export async function loadChartMenuView(): Promise<{
  timeframes: ChartTimeframe[];
  availability: Record<ChartTimeframe, boolean>;
}> {
  const availability = {} as Record<ChartTimeframe, boolean>;
  for (const timeframe of CHART_TIMEFRAMES) {
    const loaded = await loadChartCandles(timeframe, 40);
    availability[timeframe] = loaded.available;
  }
  return { timeframes: [...CHART_TIMEFRAMES], availability };
}

export function marketSnapshotCopyValues(view: MarketSnapshotView): Record<string, string> {
  return {
    price: view.price ?? "unavailable",
    bid: view.bid ?? "unavailable",
    ask: view.ask ?? "unavailable",
    spread: view.spread ?? "unavailable",
    day_high: view.dayHigh ?? "",
    day_low: view.dayLow ?? "",
    change: view.change ?? "",
    change_pct: view.changePct ?? "",
    session: view.session,
    market_status: view.statusLabel,
    updated_at: view.updatedCombined ?? view.updatedAt ?? "",
    data_source: view.source,
  };
}

export function describeStatus(status: MarketDataStatus): string {
  return marketStatusLabel(status);
}

export async function loadChartCaptionValues(timeframe: Timeframe, now = new Date()) {
  const timeZone = await loadDisplayTimeZone();
  const loaded = await loadChartCandles(timeframe, 80);
  const last = loaded.candles.at(-1);
  const first = loaded.candles[0];
  const changePct = first && last && first.close ? ((last.close - first.close) / first.close) * 100 : null;
  const stamp = last ? formatDeskTimestamp(last.openTime, timeZone, now) : null;
  return {
    timeframe,
    price: formatGoldPrice(last?.close) ?? "unavailable",
    change_pct: formatPercent(changePct) ?? "",
    candle_count: String(loaded.candles.length),
    updated_at: stamp?.combined ?? "",
    data_source: loaded.candles[0]?.provider ?? "unknown",
    available: loaded.available,
    candles: loaded.candles,
  };
}
