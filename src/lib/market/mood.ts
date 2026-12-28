import { analyzeCandles } from "@/lib/analysis/engine";
import { atr, lastNumber } from "@/lib/analysis/indicators";
import { aiConfigured } from "@/lib/ai/config";
import { completeTask } from "@/lib/ai/client";
import { formatGoldPrice } from "@/lib/format/price";
import { formatClockTime } from "@/lib/format/time";
import { previousGoldSessionWindow } from "@/lib/market/hours";
import { nextHighImpactEvents } from "@/lib/market/calendar";
import { fetchCalendarRange } from "@/lib/market/biquote";
import { loadCandles, loadQuote } from "@/lib/market/service";
import { loadStoredCandles } from "@/lib/market/store";
import type { CalendarEvent, Candle } from "@/lib/market/types";
import { currentSessions } from "@/lib/sessions";
import { isGoldMarketOpen } from "@/lib/market/hours";
import { loadDisplayTimeZone } from "@/lib/settings/display";
import type { MarketDataStatus } from "@/lib/market/status";

export type MoodSession = "Asia" | "London" | "New York" | "closed";
export type TrendBias = "bullish" | "bearish" | "neutral" | "unavailable";
export type VolatilityLabel = "quiet" | "normal" | "elevated" | "unavailable";

export type MarketMoodView = {
  session: MoodSession;
  sessionsOpen: string[];
  status: MarketDataStatus | "unavailable";
  volatility: {
    atr: number | null;
    atrLabel: string | null;
    label: VolatilityLabel;
  };
  trend: {
    H1: TrendBias;
    H4: TrendBias;
    D1: TrendBias;
  };
  levels: {
    priorDayHigh: number | null;
    priorDayLow: number | null;
    pivot: number | null;
    r1: number | null;
    s1: number | null;
    r2: number | null;
    s2: number | null;
  } | null;
  nextHighImpactEvents: Array<{
    id: string;
    name: string;
    currency: string;
    timeIso: string;
    timeLabel: string;
    impact: "high";
  }>;
  summary: string | null;
  missing: string[];
};

function primarySession(now: Date): { session: MoodSession; sessionsOpen: string[] } {
  if (!isGoldMarketOpen(now)) return { session: "closed", sessionsOpen: [] };
  const open = currentSessions(now).filter((name) => name !== "Off hours");
  if (!open.length) return { session: "closed", sessionsOpen: [] };
  const rank: MoodSession[] = ["New York", "London", "Asia"];
  const session = rank.find((name) => open.includes(name as "Asia" | "London" | "New York")) ?? "closed";
  return { session, sessionsOpen: open };
}

function trendFor(timeframe: string, candles: Candle[] | undefined): TrendBias {
  if (!candles || candles.filter((candle) => candle.complete).length < 20) return "unavailable";
  return analyzeCandles(timeframe, candles).bias;
}

function volatilityFrom(candles: Candle[] | undefined): MarketMoodView["volatility"] {
  if (!candles || candles.length < 16) {
    return { atr: null, atrLabel: null, label: "unavailable" };
  }
  const closed = candles.filter((candle) => candle.complete);
  const value = lastNumber(atr(closed.map((c) => c.high), closed.map((c) => c.low), closed.map((c) => c.close), 14));
  if (value === null) return { atr: null, atrLabel: null, label: "unavailable" };
  const price = closed.at(-1)?.close ?? 0;
  const pct = price > 0 ? (value / price) * 100 : 0;
  const label: VolatilityLabel = pct < 0.12 ? "quiet" : pct > 0.35 ? "elevated" : "normal";
  return { atr: value, atrLabel: formatGoldPrice(value), label };
}

function priorSessionCandle(d1: Candle[], h1: Candle[], now: Date): { high: number; low: number; close: number } | null {
  const window = previousGoldSessionWindow(now);
  const inPrev = (candle: Candle) => {
    const open = Date.parse(candle.openTime);
    return open >= window.start.getTime() && open < window.end.getTime();
  };
  const sessionBars = h1.filter(inPrev);
  if (sessionBars.length) {
    return {
      high: Math.max(...sessionBars.map((candle) => candle.high)),
      low: Math.min(...sessionBars.map((candle) => candle.low)),
      close: sessionBars.at(-1)!.close,
    };
  }
  const completed = d1.filter((candle) => candle.complete);
  const prior = completed.length >= 2 ? completed.at(-2) : completed.at(-1);
  if (!prior) return null;
  return { high: prior.high, low: prior.low, close: prior.close };
}

export function classicPivots(high: number, low: number, close: number) {
  const pivot = (high + low + close) / 3;
  return {
    pivot,
    r1: 2 * pivot - low,
    s1: 2 * pivot - high,
    r2: pivot + (high - low),
    s2: pivot - (high - low),
  };
}

async function loadFrame(timeframe: "H1" | "H4" | "D1"): Promise<Candle[]> {
  try {
    const stored = await loadStoredCandles(timeframe, 220);
    if (stored.length >= 20) return stored;
  } catch {
    // Stored candles are optional for mood.
  }
  try {
    return (await loadCandles(timeframe, 220)).candles;
  } catch {
    return [];
  }
}

async function optionalAiSummary(evidence: string): Promise<string | null> {
  if (!aiConfigured()) return null;
  try {
    const result = await completeTask({
      task: "commentary",
      user: "Write one short sentence describing gold market mood from the facts only. No prices that are not in the facts. No trade advice.",
      evidence,
      cacheTtlSeconds: 300,
    });
    if (result.unavailable || !result.text.trim()) return null;
    return result.text.trim().split("\n")[0] ?? null;
  } catch {
    return null;
  }
}

export async function loadMarketMoodView(now = new Date()): Promise<MarketMoodView> {
  const missing: string[] = [];
  const timeZone = await loadDisplayTimeZone();
  const sessionInfo = primarySession(now);

  let status: MarketMoodView["status"] = "unavailable";
  try {
    status = (await loadQuote()).status;
  } catch {
    missing.push("quote");
  }

  const [h1, h4, d1] = await Promise.all([loadFrame("H1"), loadFrame("H4"), loadFrame("D1")]);
  if (!h1.length) missing.push("H1");
  if (!h4.length) missing.push("H4");
  if (!d1.length) missing.push("D1");

  const prior = priorSessionCandle(d1, h1, now);
  const levels = prior
    ? {
        priorDayHigh: prior.high,
        priorDayLow: prior.low,
        ...classicPivots(prior.high, prior.low, prior.close),
      }
    : null;
  if (!levels) missing.push("levels");

  let events: CalendarEvent[] = [];
  try {
    const from = new Date(now.getTime() - 12 * 3600_000).toISOString().slice(0, 10);
    const to = new Date(now.getTime() + 7 * 24 * 3600_000).toISOString().slice(0, 10);
    events = await fetchCalendarRange({ from, to, importance: "high" });
  } catch {
    missing.push("calendar");
  }

  const nextEvents = nextHighImpactEvents(events, now, 3).map((event) => ({
    id: event.id,
    name: event.name,
    currency: event.currency ?? event.countryCode,
    timeIso: event.time,
    timeLabel: formatClockTime(event.time, timeZone) ?? event.time,
    impact: "high" as const,
  }));

  const view: MarketMoodView = {
    session: sessionInfo.session,
    sessionsOpen: sessionInfo.sessionsOpen,
    status,
    volatility: volatilityFrom(h1),
    trend: {
      H1: trendFor("H1", h1),
      H4: trendFor("H4", h4),
      D1: trendFor("D1", d1),
    },
    levels,
    nextHighImpactEvents: nextEvents,
    summary: null,
    missing,
  };

  const evidence = [
    `session ${view.session}`,
    `status ${view.status}`,
    `volatility ${view.volatility.label} atr ${view.volatility.atrLabel ?? "unavailable"}`,
    `trend H1 ${view.trend.H1} H4 ${view.trend.H4} D1 ${view.trend.D1}`,
    levels
      ? `prior high ${formatGoldPrice(levels.priorDayHigh)} low ${formatGoldPrice(levels.priorDayLow)} pivot ${formatGoldPrice(levels.pivot)}`
      : "levels unavailable",
    nextEvents.length ? `next events ${nextEvents.map((event) => event.name).join(", ")}` : "no upcoming high-impact events",
  ].join("\n");
  view.summary = await optionalAiSummary(evidence);
  return view;
}

export function buildMarketMoodFromFixtures(input: {
  now?: Date;
  h1?: Candle[];
  h4?: Candle[];
  d1?: Candle[];
  events?: CalendarEvent[];
  status?: MarketDataStatus;
}): MarketMoodView {
  const now = input.now ?? new Date();
  const sessionInfo = primarySession(now);
  const prior = priorSessionCandle(input.d1 ?? [], input.h1 ?? [], now);
  const levels = prior
    ? { priorDayHigh: prior.high, priorDayLow: prior.low, ...classicPivots(prior.high, prior.low, prior.close) }
    : null;
  const missing: string[] = [];
  if (!input.h1?.length) missing.push("H1");
  if (!input.h4?.length) missing.push("H4");
  if (!input.d1?.length) missing.push("D1");
  if (!levels) missing.push("levels");
  return {
    session: sessionInfo.session,
    sessionsOpen: sessionInfo.sessionsOpen,
    status: input.status ?? "unavailable",
    volatility: volatilityFrom(input.h1),
    trend: {
      H1: trendFor("H1", input.h1),
      H4: trendFor("H4", input.h4),
      D1: trendFor("D1", input.d1),
    },
    levels,
    nextHighImpactEvents: nextHighImpactEvents(input.events ?? [], now, 3).map((event) => ({
      id: event.id,
      name: event.name,
      currency: event.currency ?? event.countryCode,
      timeIso: event.time,
      timeLabel: event.time,
      impact: "high" as const,
    })),
    summary: null,
    missing,
  };
}
