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
  currentPrice?: number | null;
  timeZone?: string;
}): Promise<Buffer> {
  const candles = input.candles.filter((c) => [c.open,c.high,c.low,c.close].every(Number.isFinite) && c.high >= Math.max(c.open,c.close) && c.low <= Math.min(c.open,c.close));
  if (candles.length < 2) throw new Error("not enough candles to render a chart");
  const width = 1200;
  const height = 680;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#08090c";
  ctx.fillRect(0, 0, width, height);

  const pad = { l: 32, r: 125, t: 80, b: 80 };
  const plotW = width - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;
  const highs = candles.map((candle) => candle.high);
  const lows = candles.map((candle) => candle.low);
  const current = typeof input.currentPrice === "number" && Number.isFinite(input.currentPrice) ? input.currentPrice : candles.at(-1)!.close;
  const levelValues = Object.values(input.levels ?? {}).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const rawMax = Math.max(...highs, current, ...levelValues);
  const rawMin = Math.min(...lows, current, ...levelValues);
  const margin = Math.max(rawMax - rawMin, 0.1) * 0.08;
  const max = rawMax + margin;
  const min = rawMin - margin;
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
    ctx.fillText(price.toFixed(2), width-pad.r+12, gy + 4);
  }

  const timeFormat = new Intl.DateTimeFormat("en-GB", {timeZone: input.timeZone ?? "Asia/Kolkata", day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
  for (const index of [...new Set([0, Math.floor((candles.length-1)*0.25), Math.floor((candles.length-1)*0.5), Math.floor((candles.length-1)*0.75), candles.length-1])]) {
    const date = new Date(candles[index].openTime);
    if (!Number.isFinite(date.getTime())) continue;
    const x = pad.l + slot*(index+0.5);
    ctx.strokeStyle = "#21262d";
    ctx.beginPath(); ctx.moveTo(x,pad.t); ctx.lineTo(x,height-pad.b); ctx.stroke();
    ctx.fillStyle="#8aa0b5"; ctx.font="16px sans-serif";
    ctx.textAlign=index===0?"left":index===candles.length-1?"right":"center";
    ctx.fillText(timeFormat.format(date),x,height-pad.b+26);
  }
  ctx.textAlign="left";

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
    if (price === null || price === undefined || !Number.isFinite(price)) return;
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
  drawLevel(current, "#EBC77B", input.currentPrice == null ? "LAST CLOSE" : "CURRENT");
  const currentY = y(current);
  ctx.fillStyle = "#EBC77B";
  ctx.fillRect(width-pad.r+4,currentY-13,pad.r-11,26);
  ctx.fillStyle = "#15120e"; ctx.font = "bold 16px sans-serif";
  ctx.fillText(current.toFixed(2),width-pad.r+12,currentY+6);

  ctx.fillStyle = "#f4efe4";
  ctx.font = "28px sans-serif";
  ctx.fillText(`${input.symbol}  ${input.timeframe}${input.levels?.direction ? `  ${input.levels.direction}` : ""}`, pad.l, 36);
  ctx.fillStyle = "#8aa0b5";
  ctx.font = "16px sans-serif";
  const generatedAt = formatAbsoluteTime(input.generatedAt ?? new Date().toISOString(), input.timeZone ?? "Asia/Kolkata") ?? "Current chart";
  ctx.fillText(`Source: ${input.provider}   Candles: ${candles.length}   Generated: ${generatedAt}`, pad.l, height - 15);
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
