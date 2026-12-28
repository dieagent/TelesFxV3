import type { Timeframe } from "@/lib/config";
import type { Candle } from "@/lib/market/types";

export const CHART_TIMEFRAMES = ["M5", "M15", "M30", "H1", "H4", "D1"] as const;
export type ChartTimeframe = (typeof CHART_TIMEFRAMES)[number];

export const TIMEFRAME_MS: Record<Timeframe, number> = {
  M1: 60_000,
  M5: 300_000,
  M15: 900_000,
  M30: 1_800_000,
  H1: 3_600_000,
  H4: 14_400_000,
  D1: 86_400_000,
};

const FINER_SOURCE: Partial<Record<Timeframe, Timeframe[]>> = {
  M5: ["M1"],
  M15: ["M5", "M1"],
  M30: ["M15", "M5", "M1"],
  H1: ["M30", "M15", "M5"],
  H4: ["H1", "M30", "M15"],
  D1: ["H4", "H1", "M30"],
};

export function isChartTimeframe(value: string): value is ChartTimeframe {
  return (CHART_TIMEFRAMES as readonly string[]).includes(value);
}

export function finerSourcesFor(timeframe: Timeframe): Timeframe[] {
  return FINER_SOURCE[timeframe] ?? [];
}

function bucketStart(openTime: string, timeframe: Timeframe): number {
  const ms = Date.parse(openTime);
  const step = TIMEFRAME_MS[timeframe];
  return Math.floor(ms / step) * step;
}

export function aggregateCandles(source: Candle[], target: Timeframe): Candle[] {
  if (!source.length) return [];
  const ordered = [...source].sort((a, b) => Date.parse(a.openTime) - Date.parse(b.openTime));
  const buckets = new Map<number, Candle[]>();
  for (const candle of ordered) {
    const key = bucketStart(candle.openTime, target);
    const group = buckets.get(key) ?? [];
    group.push(candle);
    buckets.set(key, group);
  }
  const receivedAt = ordered.at(-1)?.receivedAt ?? new Date().toISOString();
  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([start, group]) => {
      const first = group[0];
      const last = group[group.length - 1];
      const volume = group.every((candle) => candle.volume === null)
        ? null
        : group.reduce((sum, candle) => sum + (candle.volume ?? 0), 0);
      const tickVolume = group.every((candle) => candle.tickVolume === null)
        ? null
        : group.reduce((sum, candle) => sum + (candle.tickVolume ?? 0), 0);
      return {
        provider: first.provider,
        symbol: first.symbol,
        timeframe: target,
        openTime: new Date(start).toISOString(),
        open: first.open,
        high: Math.max(...group.map((candle) => candle.high)),
        low: Math.min(...group.map((candle) => candle.low)),
        close: last.close,
        volume,
        tickVolume,
        complete: group.every((candle) => candle.complete) && group.length >= Math.max(1, TIMEFRAME_MS[target] / TIMEFRAME_MS[first.timeframe] - 0),
        sourceTimestamp: last.sourceTimestamp,
        receivedAt,
      } satisfies Candle;
    });
}

export function candlesAreUsable(candles: Candle[], minimum = 2): boolean {
  return candles.filter((candle) => Number.isFinite(candle.close)).length >= minimum;
}
