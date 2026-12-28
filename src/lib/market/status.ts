import { goldMarketClock, isGoldMarketOpen } from "@/lib/market/hours";
import type { Quote } from "@/lib/market/types";
import { quoteAgeSeconds } from "@/lib/market/validate";

export type MarketDataStatus = "live" | "delayed" | "market_closed";

export const MARKET_STATUS_LABELS: Record<MarketDataStatus, string> = {
  live: "Live",
  delayed: "Delayed",
  market_closed: "Market closed",
};

export function marketStatusLabel(status: MarketDataStatus): string {
  return MARKET_STATUS_LABELS[status];
}

export function classifyQuoteStatus(
  quote: Pick<Quote, "sourceTimestamp" | "stale"> | null,
  now = new Date(),
  delayedAfterSeconds = 120,
): MarketDataStatus {
  if (!isGoldMarketOpen(now)) return "market_closed";
  if (!quote) return "delayed";
  if (quote.stale) return "delayed";
  if (quoteAgeSeconds(quote as Quote, now.getTime()) > delayedAfterSeconds) return "delayed";
  return "live";
}

export function marketClosedReason(now = new Date()): "weekend" | "daily_break" | null {
  const clock = goldMarketClock(now);
  if (!clock.closed || clock.reason === "open") return null;
  return clock.reason;
}

export function uiStatusContainsForbiddenWord(value: string): boolean {
  return /\bstale\b/i.test(value);
}
