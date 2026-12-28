import { formatPrice } from "@/lib/bot/format";
import { goldMarketClock } from "@/lib/market/hours";
import { loadCandles, loadQuote } from "@/lib/market/service";
import type { Quote } from "@/lib/market/types";
import { sessionLabel } from "@/lib/sessions";
import { formatDeskTime, relativeAge } from "@/lib/time/display";

export type MarketPulse = {
  quote: Quote | null;
  price: string;
  direction: string;
  session: string;
  status: string;
  statusLine: string;
  updated: string;
  dayHigh: string | null;
  dayLow: string | null;
  change: string | null;
  changePct: string | null;
  closed: boolean;
  delayed: boolean;
};

export async function loadMarketPulse(timeZone = "Asia/Kolkata"): Promise<MarketPulse> {
  const clock = goldMarketClock();
  let quote: Quote | null = null;
  let delayed = false;
  try {
    const loaded = await loadQuote();
    quote = loaded.quote;
    delayed = loaded.stale;
  } catch {
    quote = null;
  }

  const stats = await dayStats().catch(() => null);
  const session = sessionLabel();
  if (!quote) {
    return {
      quote: null,
      price: "unavailable",
      direction: "flat",
      session,
      status: clock.closed ? "Market closed" : "Price unavailable",
      statusLine: clock.closed ? "Market closed" : "Price feed is quiet",
      updated: "update time unavailable",
      dayHigh: stats?.high ?? null,
      dayLow: stats?.low ?? null,
      change: stats?.change ?? null,
      changePct: stats?.changePct ?? null,
      closed: clock.closed,
      delayed: true,
    };
  }

  const price = formatPrice(quote.mid);
  const direction = quote.direction === "DOWN" ? "down" : quote.direction === "UP" ? "up" : stats?.direction ?? "flat";
  let status = "Live";
  if (clock.closed) status = "Market closed, last price";
  else if (delayed) status = relativeAge(quote.sourceTimestamp);
  const statusLine = clock.closed
    ? `Market closed, last price ${price}`
    : delayed
      ? `${price} · ${relativeAge(quote.sourceTimestamp)}`
      : `${price} · Live · ${session}`;

  return {
    quote,
    price,
    direction,
    session,
    status,
    statusLine,
    updated: `${relativeAge(quote.sourceTimestamp)} · ${formatDeskTime(quote.sourceTimestamp, timeZone)}`,
    dayHigh: stats?.high ?? (quote.dayHigh != null ? formatPrice(quote.dayHigh) : null),
    dayLow: stats?.low ?? (quote.dayLow != null ? formatPrice(quote.dayLow) : null),
    change: stats?.change ?? null,
    changePct: stats?.changePct ?? (quote.dayChangePct != null ? `${quote.dayChangePct.toFixed(2)}%` : null),
    closed: clock.closed,
    delayed,
  };
}

async function dayStats(): Promise<{ high: string; low: string; change: string; changePct: string; direction: string } | null> {
  const { candles } = await loadCandles("H1", 30);
  const usable = candles.filter((candle) => Number.isFinite(candle.high) && Number.isFinite(candle.low));
  if (usable.length < 2) return null;
  const high = Math.max(...usable.map((candle) => candle.high));
  const low = Math.min(...usable.map((candle) => candle.low));
  const first = usable[0].open;
  const last = usable.at(-1)?.close ?? first;
  const change = last - first;
  const pct = first ? (change / first) * 100 : 0;
  return {
    high: formatPrice(high),
    low: formatPrice(low),
    change: `${change >= 0 ? "+" : ""}${formatPrice(change)}`,
    changePct: `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`,
    direction: change > 0 ? "up" : change < 0 ? "down" : "flat",
  };
}
