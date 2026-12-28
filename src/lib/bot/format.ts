import type { Quote } from "@/lib/market/types";
import { sessionLabel } from "@/lib/sessions";
import { formatDeskTime } from "@/lib/time/display";

export function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function formatPrice(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "unavailable";
  return value.toFixed(digits);
}

export function marketCard(input: {
  quote: Quote;
  crossCheck: Quote | null;
  stale: boolean;
  disagreement: boolean;
  summary?: string;
}): string {
  const lines = [
    "<b>TELES FX V3 · XAUUSD</b>",
    `Bid <code>${formatPrice(input.quote.bid)}</code>   Ask <code>${formatPrice(input.quote.ask)}</code>`,
    `Mid <code>${formatPrice(input.quote.mid)}</code>   Spread <code>${formatPrice(input.quote.spread)}</code>`,
    `Session: ${escapeHtml(sessionLabel())}`,
    `Source: ${escapeHtml(input.quote.provider)} / ${escapeHtml(input.quote.sourceLabel)}`,
    `Quote time: <code>${escapeHtml(formatDeskTime(input.quote.sourceTimestamp))}</code>`,
  ];
  if (input.crossCheck) {
    lines.push(`Cross-check Swissquote mid: <code>${formatPrice(input.crossCheck.mid)}</code>`);
  } else {
    lines.push("Cross-check: unavailable");
  }
  if (input.stale) lines.push("Data status: delayed. Analysis is blocked.");
  if (input.disagreement) lines.push("Data status: providers disagree beyond tolerance.");
  if (input.summary) lines.push("", `<pre>${escapeHtml(input.summary)}</pre>`);
  lines.push("", "Indicative market data. Not a broker fill price.");
  return lines.join("\n");
}
