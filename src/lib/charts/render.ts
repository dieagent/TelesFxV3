import { createCanvas } from "@napi-rs/canvas";
import { ema } from "@/lib/analysis/indicators";
import type { Candle } from "@/lib/market/types";
import { formatAbsoluteTime } from "@/lib/format/time";

export type ChartLevels = {
  entry?: number | null;
  stopLoss?: number | null;
  tp1?: number | null;
  tp2?: number | null;
  tp3?: number | null;
  direction?: string | null;
  support?: number | null;
  resistance?: number | null;
};

export async function renderCandleChart(input: {
  symbol: string;
  timeframe: string;
  provider: string;
  candles: Candle[];
  levels?: ChartLevels;
  indicators?: boolean;
  generatedAt?: string;
}): Promise<Buffer> {
  const candles = input.candles.filter((candle) => Number.isFinite(candle.close));
  if (candles.length < 2) throw new Error("not enough candles to render a chart");
  const width = 1200;
  const height = 680;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#0b0f14";
  ctx.fillRect(0, 0, width, height);

  const pad = { l: 70, r: 30, t: 70, b: 50 };
  const plotW = width - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;
  const highs = candles.map((candle) => candle.high);
  const lows = candles.map((candle) => candle.low);
  const levelValues = Object.values(input.levels ?? {}).filter((value): value is number => typeof value === "number");
  const max = Math.max(...highs, ...levelValues);
  const min = Math.min(...lows, ...levelValues);
  const span = max - min || 1;
  const y = (price: number) => pad.t + ((max - price) / span) * plotH;
  const slot = plotW / candles.length;

  ctx.strokeStyle = "#1c2834";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const gy = pad.t + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.l, gy);
    ctx.lineTo(width - pad.r, gy);
    ctx.stroke();
    const price = max - (span * i) / 4;
    ctx.fillStyle = "#8aa0b5";
    ctx.font = "16px sans-serif";
    ctx.fillText(price.toFixed(2), 8, gy + 4);
  }

  candles.forEach((candle, index) => {
    const x = pad.l + index * slot + slot / 2;
    const up = candle.close >= candle.open;
    ctx.strokeStyle = up ? "#3dd68c" : "#f07178";
    ctx.fillStyle = up ? "#3dd68c" : "#f07178";
    ctx.beginPath();
    ctx.moveTo(x, y(candle.high));
    ctx.lineTo(x, y(candle.low));
    ctx.stroke();
    const top = y(Math.max(candle.open, candle.close));
    const body = Math.max(1, Math.abs(y(candle.open) - y(candle.close)));
    ctx.fillRect(x - Math.max(1, slot * 0.3), top, Math.max(2, slot * 0.6), body);
  });

  if (input.indicators) {
    drawSeries(ctx, ema(candles.map((candle) => candle.close), 20), "#f0c14b", pad.l, slot, y);
    drawSeries(ctx, ema(candles.map((candle) => candle.close), 50), "#6cb6ff", pad.l, slot, y);
  }

  const drawLevel = (price: number | null | undefined, color: string, label: string) => {
    if (price === null || price === undefined) return;
    ctx.strokeStyle = color;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(pad.l, y(price));
    ctx.lineTo(width - pad.r, y(price));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.fillText(`${label} ${price.toFixed(2)}`, pad.l + 8, y(price) - 6);
  };
  drawLevel(input.levels?.entry, "#f0c14b", "ENTRY");
  drawLevel(input.levels?.stopLoss, "#f07178", "SL");
  drawLevel(input.levels?.tp1, "#3dd68c", "TP1");
  drawLevel(input.levels?.tp2, "#3dd68c", "TP2");
  drawLevel(input.levels?.tp3, "#3dd68c", "TP3");
  drawLevel(input.levels?.support, "#8aa0b5", "SUP");
  drawLevel(input.levels?.resistance, "#8aa0b5", "RES");

  ctx.fillStyle = "#f4efe4";
  ctx.font = "28px sans-serif";
  ctx.fillText(`${input.symbol}  ${input.timeframe}${input.levels?.direction ? `  ${input.levels.direction}` : ""}`, pad.l, 36);
  ctx.fillStyle = "#8aa0b5";
  ctx.font = "16px sans-serif";
  const generatedAt = formatAbsoluteTime(input.generatedAt ?? new Date().toISOString()) ?? (input.generatedAt ?? new Date().toISOString());
  ctx.fillText(`Source: ${input.provider}   Candles: ${candles.length}   Generated: ${generatedAt}`, pad.l, height - 18);
  return canvas.toBuffer("image/png");
}

function drawSeries(
  ctx: ReturnType<ReturnType<typeof createCanvas>["getContext"]>,
  series: Array<number | null>,
  color: string,
  left: number,
  slot: number,
  y: (price: number) => number,
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  let started = false;
  series.forEach((value, index) => {
    if (value === null) return;
    const x = left + index * slot + slot / 2;
    if (!started) {
      ctx.moveTo(x, y(value));
      started = true;
    } else {
      ctx.lineTo(x, y(value));
    }
  });
  ctx.stroke();
}
