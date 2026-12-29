import { adx, atr, bollinger, ema, lastNumber, macd, rsi } from "@/lib/analysis/indicators";
import { confirmedSwings, structureBias } from "@/lib/analysis/structure";
import type { Candle } from "@/lib/market/types";
import { sessionLabel } from "@/lib/sessions";

export type TimeframeEvidence = {
  timeframe: string;
  close: number;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  rsi: number | null;
  atr: number | null;
  adx: number | null;
  macd: number | null;
  bias: "bullish" | "bearish" | "neutral";
  lastSwingHigh: number | null;
  lastSwingLow: number | null;
};

export function analyzeCandles(timeframe: string, candles: Candle[]): TimeframeEvidence {
  const closed = candles.filter((candle) => candle.complete);
  const closes = closed.map((candle) => candle.close);
  const highs = closed.map((candle) => candle.high);
  const lows = closed.map((candle) => candle.low);
  const swings = confirmedSwings(closed);
  const macdLine = macd(closes);
  return {
    timeframe,
    close: closes.at(-1) ?? 0,
    ema20: lastNumber(ema(closes, 20)),
    ema50: lastNumber(ema(closes, 50)),
    ema200: lastNumber(ema(closes, 200)),
    rsi: lastNumber(rsi(closes, 14)),
    atr: lastNumber(atr(highs, lows, closes, 14)),
    adx: lastNumber(adx(highs, lows, closes, 14)),
    macd: lastNumber(macdLine.macd),
    bias: structureBias(swings),
    lastSwingHigh: [...swings].reverse().find((swing) => swing.kind === "high")?.price ?? null,
    lastSwingLow: [...swings].reverse().find((swing) => swing.kind === "low")?.price ?? null,
  };
}

export function summarizeEvidence(frames: TimeframeEvidence[], digits = 2): string {
  const lines = frames.map((frame) => {
    const rsiText = frame.rsi === null ? "RSI n/a" : `RSI ${frame.rsi.toFixed(1)}`;
    const adxText = frame.adx === null ? "ADX n/a" : `ADX ${frame.adx.toFixed(1)}`;
    return `${frame.timeframe}: ${frame.bias}, close ${frame.close.toFixed(digits)}, ${rsiText}, ${adxText}`;
  });
  lines.push(`Session: ${sessionLabel()}`);
  return lines.join("\n");
}

export function bollingerSnapshot(candles: Candle[]) {
  const closes = candles.filter((candle) => candle.complete).map((candle) => candle.close);
  const bands = bollinger(closes);
  return {
    mid: lastNumber(bands.mid),
    upper: lastNumber(bands.upper),
    lower: lastNumber(bands.lower),
  };
}
