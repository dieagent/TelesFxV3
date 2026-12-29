export function sparklineSvg(
  points: number[],
  color: string,
  width: number,
  height: number,
  fill = true,
): string {
  if (points.length < 2) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"></svg>`;
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const coords = points.map((point, index) => {
    const x = (index / (points.length - 1)) * (width - 8) + 4;
    const y = height - ((point - min) / span) * (height - 16) - 8;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = coords.join(" ");
  const area = `4,${height} ${line} ${width - 4},${height}`;
  const last = coords.at(-1)!.split(",");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${
    fill ? `<polygon points="${area}" fill="${color}" fill-opacity="0.22"/>` : ""
  }<polyline points="${line}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="8" fill="${color}"/></svg>`;
}

export function candlesSvg(
  candles: Array<{ o: number; h: number; l: number; c: number }>,
  width: number,
  height: number,
  up = "#34F5A4",
  down = "#FF4D5E",
): string {
  if (!candles.length) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"></svg>`;
  }
  const highs = candles.map((candle) => candle.h);
  const lows = candles.map((candle) => candle.l);
  const min = Math.min(...lows);
  const max = Math.max(...highs);
  const span = max - min || 1;
  const slot = width / candles.length;
  const bodyW = Math.max(3, slot * 0.55);
  const yAt = (value: number) => 8 + (1 - (value - min) / span) * (height - 16);
  const parts = candles.map((candle, index) => {
    const x = index * slot + slot / 2;
    const color = candle.c >= candle.o ? up : down;
    const top = yAt(Math.max(candle.o, candle.c));
    const bottom = yAt(Math.min(candle.o, candle.c));
    const bodyH = Math.max(2, bottom - top);
    return `<line x1="${x.toFixed(1)}" y1="${yAt(candle.h).toFixed(1)}" x2="${x.toFixed(1)}" y2="${yAt(candle.l).toFixed(1)}" stroke="${color}" stroke-width="2"/><rect x="${(x - bodyW / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bodyW.toFixed(1)}" height="${bodyH.toFixed(1)}" fill="${color}" rx="1"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join("")}</svg>`;
}

export function svgUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}
