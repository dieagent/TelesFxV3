import { formatPrice } from "@/lib/bot/format";

export function progressBar(input: {
  direction: "LONG" | "SHORT";
  entry: number;
  stop: number;
  target: number;
  price: number;
  width?: number;
}): { bar: string; pct: number; pips: number; rr: number | null } {
  const width = input.width ?? 12;
  const span = input.target - input.stop;
  const raw = span === 0 ? 0 : (input.price - input.stop) / span;
  const pct = Math.max(0, Math.min(1, raw));
  const filled = Math.round(pct * width);
  const bar = `${"█".repeat(filled)}${"░".repeat(Math.max(0, width - filled))}`;
  const move = input.direction === "LONG" ? input.price - input.entry : input.entry - input.price;
  const pips = Math.round((move / 0.1) * 10) / 10;
  const risk = Math.abs(input.entry - input.stop);
  const reward = input.direction === "LONG" ? input.price - input.entry : input.entry - input.price;
  const rr = risk === 0 ? null : Math.round((reward / risk) * 100) / 100;
  return { bar, pct: Math.round(pct * 100), pips, rr };
}

export function progressLines(input: {
  direction: "LONG" | "SHORT";
  entry: number;
  stop: number;
  target: number;
  price: number;
}): string {
  const progress = progressBar(input);
  const rr = progress.rr === null ? "R unavailable" : `${progress.rr.toFixed(2)} R`;
  return [
    `<code>${progress.bar}</code> ${progress.pct}% from stop to target`,
    `SL ${formatPrice(input.stop)} · now ${formatPrice(input.price)} · TP ${formatPrice(input.target)}`,
    `Running ${progress.pips >= 0 ? "+" : ""}${progress.pips} pips · ${rr}`,
  ].join("<br>");
}
