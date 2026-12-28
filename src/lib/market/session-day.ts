import { goldSessionWindow } from "@/lib/market/hours";
import type { Candle } from "@/lib/market/types";

export type SessionDayStats = {
  dayHigh: number | null;
  dayLow: number | null;
  dayOpen: number | null;
  change: number | null;
  changePct: number | null;
  sessionStart: string;
  sessionEnd: string;
  candleCount: number;
};

function inWindow(candle: Candle, startMs: number, endMs: number): boolean {
  const open = Date.parse(candle.openTime);
  return open >= startMs && open < endMs;
}

export function computeSessionDayStats(input: {
  candles: Candle[];
  currentPrice?: number | null;
  now?: Date;
}): SessionDayStats {
  const now = input.now ?? new Date();
  const window = goldSessionWindow(now);
  const startMs = window.start.getTime();
  const endMs = Math.min(window.end.getTime(), now.getTime() + 1);
  const sessionCandles = input.candles
    .filter((candle) => Number.isFinite(candle.open) && Number.isFinite(candle.high) && Number.isFinite(candle.low) && Number.isFinite(candle.close))
    .filter((candle) => inWindow(candle, startMs, endMs))
    .sort((a, b) => Date.parse(a.openTime) - Date.parse(b.openTime));

  if (!sessionCandles.length) {
    return {
      dayHigh: null,
      dayLow: null,
      dayOpen: null,
      change: null,
      changePct: null,
      sessionStart: window.start.toISOString(),
      sessionEnd: window.end.toISOString(),
      candleCount: 0,
    };
  }

  const dayOpen = sessionCandles[0].open;
  let dayHigh = Math.max(...sessionCandles.map((candle) => candle.high));
  let dayLow = Math.min(...sessionCandles.map((candle) => candle.low));
  const lastClose = sessionCandles.at(-1)!.close;
  const price = input.currentPrice !== null && input.currentPrice !== undefined && Number.isFinite(input.currentPrice)
    ? input.currentPrice
    : lastClose;
  if (Number.isFinite(price)) {
    dayHigh = Math.max(dayHigh, price);
    dayLow = Math.min(dayLow, price);
  }
  const change = Number.isFinite(price) && Number.isFinite(dayOpen) ? price - dayOpen : null;
  const changePct = change !== null && dayOpen !== 0 ? (change / dayOpen) * 100 : null;

  return {
    dayHigh,
    dayLow,
    dayOpen,
    change,
    changePct,
    sessionStart: window.start.toISOString(),
    sessionEnd: window.end.toISOString(),
    candleCount: sessionCandles.length,
  };
}
