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
