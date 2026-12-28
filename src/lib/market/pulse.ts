import { formatPrice } from "@/lib/bot/format";
import { goldMarketClock } from "@/lib/market/hours";
import { loadMarketSnapshotView } from "@/lib/market/views";
import type { Quote } from "@/lib/market/types";
import { sessionLabel } from "@/lib/sessions";
import { formatDeskTime, relativeAge } from "@/lib/time/display";
import type { MarketDataStatus } from "@/lib/market/status";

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
  dataStatus: MarketDataStatus | "unavailable";
};

export async function loadMarketPulse(timeZone = "Asia/Kolkata"): Promise<MarketPulse> {
  const clock = goldMarketClock();
  try {
    const snapshot = await loadMarketSnapshotView();
    const price = snapshot.price ?? "unavailable";
    const closed = snapshot.status === "market_closed" || clock.closed;
    const delayed = snapshot.status === "delayed";
    const direction = snapshot.raw.change == null ? "flat" : snapshot.raw.change > 0 ? "up" : snapshot.raw.change < 0 ? "down" : "flat";
    const status = snapshot.statusLabel;
    const statusLine = closed
      ? `Market closed, last price ${price}`
      : delayed
        ? `${price} · Delayed`
        : `${price} · Live · ${snapshot.session}`;
    return {
      quote: {
        provider: snapshot.source.split("/")[0] ?? "market",
        symbol: "XAUUSD",
        bid: snapshot.raw.bid,
        ask: snapshot.raw.ask,
        mid: snapshot.raw.mid,
        spread: snapshot.raw.spread,
        sourceTimestamp: snapshot.raw.sourceTimestamp,
        receivedAt: snapshot.raw.sourceTimestamp,
        sourceLabel: snapshot.source,
        stale: snapshot.status !== "live",
      },
      price,
      direction,
      session: snapshot.session,
      status,
      statusLine,
      updated: snapshot.updatedCombined
        ?? `${relativeAge(snapshot.raw.sourceTimestamp)} · ${formatDeskTime(snapshot.raw.sourceTimestamp, timeZone)}`,
      dayHigh: snapshot.dayHigh,
      dayLow: snapshot.dayLow,
      change: snapshot.change,
      changePct: snapshot.changePct,
      closed,
      delayed,
      dataStatus: snapshot.status,
    };
  } catch {
    return {
      quote: null,
      price: "unavailable",
      direction: "flat",
      session: sessionLabel(),
      status: clock.closed ? "Market closed" : "Price unavailable",
      statusLine: clock.closed ? "Market closed" : "Price feed is quiet",
      updated: "update time unavailable",
      dayHigh: null,
      dayLow: null,
      change: null,
      changePct: null,
      closed: clock.closed,
      delayed: true,
      dataStatus: "unavailable",
    };
  }
}

export function pulsePrice(value: number | null | undefined): string {
  return formatPrice(value);
}
