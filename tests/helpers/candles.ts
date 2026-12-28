import type { Timeframe } from "@/lib/config";
import type { Candle } from "@/lib/market/types";

export function candle(
  partial: Partial<Candle> & { openTime: string; open: number; high: number; low: number; close: number; timeframe?: Timeframe },
): Candle {
  return {
    provider: "fixture",
    symbol: "XAUUSD",
    timeframe: partial.timeframe ?? "M15",
    volume: 1,
    tickVolume: 1,
    complete: true,
    sourceTimestamp: partial.openTime,
    receivedAt: partial.openTime,
    ...partial,
  };
}

export function series(input: {
  timeframe: Timeframe;
  count: number;
  start: number;
  step: number;
  startTime: string;
  intervalMs: number;
  wick?: number;
}): Candle[] {
  const candles: Candle[] = [];
  let price = input.start;
  const start = Date.parse(input.startTime);
  for (let i = 0; i < input.count; i += 1) {
    const open = price;
    const close = price + input.step;
    const high = Math.max(open, close) + (input.wick ?? Math.abs(input.step) * 0.3 + 0.2);
    const low = Math.min(open, close) - (input.wick ?? Math.abs(input.step) * 0.3 + 0.2);
    candles.push(candle({
      timeframe: input.timeframe,
      openTime: new Date(start + i * input.intervalMs).toISOString(),
      open,
      high,
      low,
      close,
    }));
    price = close;
  }
  return candles;
}
