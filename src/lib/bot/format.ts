import type { Quote } from "@/lib/market/types";
import { sessionLabel } from "@/lib/sessions";
import { formatDeskTime } from "@/lib/time/display";
import { formatGoldPriceOrDash, GOLD_PRICE_DECIMALS } from "@/lib/format/price";
import { marketStatusLabel, type MarketDataStatus } from "@/lib/market/status";

export function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function formatPrice(value: number | null | undefined, digits = GOLD_PRICE_DECIMALS): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "unavailable";
  if (digits === GOLD_PRICE_DECIMALS) return formatGoldPriceOrDash(value, "unavailable");
  return value.toFixed(digits);
}

export function marketCard(input: {
  quote: Quote;
  crossCheck: Quote | null;
  stale: boolean;
  disagreement: boolean;
  status?: MarketDataStatus;
  statusLabel?: string;
  summary?: string;
}): string {
  const statusLabel = input.statusLabel ?? (input.status ? marketStatusLabel(input.status) : input.stale ? "Delayed" : "Live");
  const lines = [
    "<b>TELES FX V3 · XAUUSD</b>",
    `Bid <code>${formatPrice(input.quote.bid)}</code>   Ask <code>${formatPrice(input.quote.ask)}</code>`,
    `Mid <code>${formatPrice(input.quote.mid)}</code>   Spread <code>${formatPrice(input.quote.spread)}</code>`,
    `Session: ${escapeHtml(sessionLabel())}`,
    `Source: ${escapeHtml(input.quote.provider)} / ${escapeHtml(input.quote.sourceLabel)}`,
    `Quote time: <code>${escapeHtml(formatDeskTime(input.quote.sourceTimestamp))}</code>`,
    `Data status: ${escapeHtml(statusLabel)}`,
  ];
  if (input.crossCheck) {
    lines.push(`Cross-check Swissquote mid: <code>${formatPrice(input.crossCheck.mid)}</code>`);
  } else {
    lines.push("Cross-check: unavailable");
  }
  if (input.disagreement) lines.push("Data status: providers disagree beyond tolerance.");
  if (input.summary) lines.push("", `<pre>${escapeHtml(input.summary)}</pre>`);
  lines.push("", "Indicative market data. Not a broker fill price.");
  return lines.join("\n");
}
