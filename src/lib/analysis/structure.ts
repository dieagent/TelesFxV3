import type { Candle } from "@/lib/market/types";

export type Swing = { index: number; price: number; kind: "high" | "low"; time: string };

export function confirmedSwings(candles: Candle[], left = 2, right = 2): Swing[] {
  const swings: Swing[] = [];
  for (let i = left; i < candles.length - right; i += 1) {
    const high = candles[i].high;
    const low = candles[i].low;
    const isHigh = candles.slice(i - left, i).every((candle) => candle.high < high)
      && candles.slice(i + 1, i + right + 1).every((candle) => candle.high <= high);
    const isLow = candles.slice(i - left, i).every((candle) => candle.low > low)
      && candles.slice(i + 1, i + right + 1).every((candle) => candle.low >= low);
    if (isHigh) swings.push({ index: i, price: high, kind: "high", time: candles[i].openTime });
    if (isLow) swings.push({ index: i, price: low, kind: "low", time: candles[i].openTime });
  }
  return swings;
}

export function structureBias(swings: Swing[]): "bullish" | "bearish" | "neutral" {
  const highs = swings.filter((swing) => swing.kind === "high").slice(-2);
  const lows = swings.filter((swing) => swing.kind === "low").slice(-2);
  if (highs.length < 2 || lows.length < 2) return "neutral";
  const higherHigh = highs[1].price > highs[0].price;
  const higherLow = lows[1].price > lows[0].price;
  const lowerHigh = highs[1].price < highs[0].price;
  const lowerLow = lows[1].price < lows[0].price;
  if (higherHigh && higherLow) return "bullish";
  if (lowerHigh && lowerLow) return "bearish";
  return "neutral";
}

export type StructureEvent = {
  kind: "BOS" | "CHOCH";
  direction: "bullish" | "bearish";
  level: number;
  time: string;
};

export function lastSwing(swings: Swing[], kind: "high" | "low"): Swing | null {
  return [...swings].reverse().find((swing) => swing.kind === kind) ?? null;
}

export function detectStructureEvent(
  candles: Candle[],
  swings: Swing[],
  priorBias: "bullish" | "bearish" | "neutral",
): StructureEvent | null {
  const closed = candles.filter((candle) => candle.complete);
  const last = closed.at(-1);
  if (!last) return null;
  const swingHigh = lastSwing(swings, "high");
  const swingLow = lastSwing(swings, "low");
  if (swingHigh && last.close > swingHigh.price) {
    return {
      kind: priorBias === "bearish" ? "CHOCH" : "BOS",
      direction: "bullish",
      level: swingHigh.price,
      time: last.openTime,
    };
  }
  if (swingLow && last.close < swingLow.price) {
    return {
      kind: priorBias === "bullish" ? "CHOCH" : "BOS",
      direction: "bearish",
      level: swingLow.price,
      time: last.openTime,
    };
  }
  return null;
}

export function equalLevels(prices: number[], tolerance: number): number[][] {
  const groups: number[][] = [];
  const used = new Set<number>();
  for (let i = 0; i < prices.length; i += 1) {
    if (used.has(i)) continue;
    const group = [prices[i]];
    used.add(i);
    for (let j = i + 1; j < prices.length; j += 1) {
      if (used.has(j)) continue;
      if (Math.abs(prices[j] - prices[i]) <= tolerance) {
        group.push(prices[j]);
        used.add(j);
      }
    }
    if (group.length >= 2) groups.push(group);
  }
  return groups;
}

export function rangeBounds(candles: Candle[], lookback = 20): { high: number; low: number; width: number } | null {
  const closed = candles.filter((candle) => candle.complete).slice(-lookback);
  if (closed.length < 8) return null;
  const high = Math.max(...closed.map((candle) => candle.high));
  const low = Math.min(...closed.map((candle) => candle.low));
  return { high, low, width: high - low };
}

export function isRejectionCandle(candle: Candle, side: "support" | "resistance"): boolean {
  const range = candle.high - candle.low;
  if (range <= 0) return false;
  const body = Math.abs(candle.close - candle.open);
  if (side === "support") {
    const lowerWick = Math.min(candle.open, candle.close) - candle.low;
    return lowerWick >= range * 0.4 && candle.close >= candle.open && body <= range * 0.6;
  }
  const upperWick = candle.high - Math.max(candle.open, candle.close);
  return upperWick >= range * 0.4 && candle.close <= candle.open && body <= range * 0.6;
}
