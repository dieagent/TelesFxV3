import { readFile } from "node:fs/promises";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import type { ReactNode } from "react";

const fontDir = path.join(process.cwd(), "src/lib/cards/fonts");

let fontsPromise: Promise<Array<{ name: string; data: Buffer; weight: 400 | 500 | 600 | 700; style: "normal" }>> | null = null;

async function fonts() {
  fontsPromise ??= Promise.all(
    (
      [
        ["Inter-Regular.ttf", 400, "Inter"],
        ["Inter-Medium.ttf", 500, "Inter"],
        ["Inter-SemiBold.ttf", 600, "Inter"],
        ["Inter-Bold.ttf", 700, "Inter"],
        ["NotoSansArabic-Regular.ttf", 400, "Noto Sans Arabic"],
        ["NotoSansDevanagari-Regular.ttf", 400, "Noto Sans Devanagari"],
      ] as const
    ).map(async ([file, weight, name]) => ({
      name,
      data: await readFile(path.join(fontDir, file)),
      weight,
      style: "normal" as const,
    })),
  );
  return fontsPromise;
}

export async function renderCard(node: ReactNode, width: number, height: number): Promise<Buffer> {
  const svg = await satori(node, {
    width,
    height,
    fonts: await fonts(),
  });
  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: width } });
  return Buffer.from(resvg.render().asPng());
}

export function sparklineSvg(points: number[], color: string, width = 640, height = 160): string {
  if (points.length < 2) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"></svg>`;
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const coords = points.map((point, index) => {
    const x = (index / (points.length - 1)) * width;
    const y = height - ((point - min) / span) * (height - 8) - 4;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = coords.join(" ");
  const area = `0,${height} ${line} ${width},${height}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><polygon points="${area}" fill="${color}" fill-opacity="0.22"/><polyline points="${line}" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

export function svgDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}
