import { afterEach, describe, expect, it, vi } from "vitest";
import { formatGoldPrice, formatPercent, formatSignedGoldChange } from "@/lib/format/price";
import { formatAbsoluteTime, formatDeskTimestamp, formatRelativeTime } from "@/lib/format/time";
import { CHART_TIMEFRAMES, aggregateCandles } from "@/lib/market/aggregate";
import { buildCalendarWeekView } from "@/lib/market/calendar";
import { goldMarketClock, goldSessionWindow, isGoldMarketOpen } from "@/lib/market/hours";
import { buildMarketMoodFromFixtures, classicPivots } from "@/lib/market/mood";
import { computeSessionDayStats } from "@/lib/market/session-day";
import { classifyQuoteStatus, marketStatusLabel, uiStatusContainsForbiddenWord } from "@/lib/market/status";
import { formatPrice, marketCard } from "@/lib/bot/format";
import { loadQuote } from "@/lib/market/service";
import { candle, series } from "./helpers/candles";
import type { CalendarEvent, Quote } from "@/lib/market/types";

function quote(partial: Partial<Quote> & { sourceTimestamp: string; mid?: number }): Quote {
  return {
    provider: "fixture",
    symbol: "XAUUSD",
    bid: 3594.62,
    ask: 3594.78,
    mid: partial.mid ?? 3594.7,
    spread: 0.16,
    receivedAt: partial.sourceTimestamp,
    sourceLabel: "fixture",
    stale: false,
    ...partial,
  };
}

describe("1 feed status", () => {
  it("labels the daily gold halt as market closed and never uses stale", () => {
    const halt = new Date("2026-12-28T22:10:00Z");
    expect(goldMarketClock(halt).closed).toBe(true);
    expect(goldMarketClock(halt).reason).toBe("daily_break");
    const status = classifyQuoteStatus(quote({ sourceTimestamp: "2026-12-28T21:57:30Z" }), halt);
    expect(status).toBe("market_closed");
    expect(marketStatusLabel(status)).toBe("Market closed");
    expect(uiStatusContainsForbiddenWord(marketStatusLabel(status))).toBe(false);
  });

  it("marks an open-market quote older than the delay window as delayed", () => {
    const now = new Date("2026-12-28T15:00:00Z");
    expect(isGoldMarketOpen(now)).toBe(true);
    const status = classifyQuoteStatus(quote({ sourceTimestamp: "2026-12-28T14:50:00Z" }), now, 120);
    expect(status).toBe("delayed");
    expect(marketStatusLabel(status)).toBe("Delayed");
  });

  it("marks a fresh open-market quote as live", () => {
    const now = new Date("2026-12-28T15:00:00Z");
    expect(classifyQuoteStatus(quote({ sourceTimestamp: "2026-12-28T14:59:30Z" }), now, 120)).toBe("live");
    expect(marketStatusLabel("live")).toBe("Live");
  });

  it("falls back to Swissquote when the primary quote request fails", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("biquote.io")) {
        return new Response("nope", { status: 503 });
      }
      if (url.includes("swissquote.com")) {
        return Response.json([
          {
            spreadProfilePrices: [{ spreadProfile: "premium", bid: 3596.47, ask: 3597.13 }],
            ts: Date.parse("2026-12-28T15:00:00Z"),
          },
        ]);
      }
      return new Response("missing", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const loaded = await loadQuote();
    expect(loaded.quote.provider).toBe("swissquote");
    expect(["live", "delayed", "market_closed"]).toContain(loaded.status);
    expect(loaded.statusLabel.toLowerCase()).not.toContain("stale");
    expect(loaded.quote.mid).toBeGreaterThan(1000);
  });
});

describe("2 session day stats", () => {
  it("computes day high, low, open, and change from session candles", () => {
    const now = new Date("2026-12-28T16:00:00Z");
    const window = goldSessionWindow(now);
    const candles = [
      candle({ timeframe: "H1", openTime: window.start.toISOString(), open: 3600, high: 3610, low: 3595, close: 3604 }),
      candle({
        timeframe: "H1",
        openTime: new Date(window.start.getTime() + 3600_000).toISOString(),
        open: 3604,
        high: 3622,
        low: 3601,
        close: 3618,
      }),
    ];
    const stats = computeSessionDayStats({ candles, currentPrice: 3615.126, now });
    expect(stats.dayOpen).toBe(3600);
    expect(stats.dayHigh).toBe(3622);
    expect(stats.dayLow).toBe(3595);
    expect(stats.change).toBeCloseTo(15.126);
    expect(stats.changePct).toBeCloseTo((15.126 / 3600) * 100);
  });

  it("returns nulls when session candles are missing", () => {
    const stats = computeSessionDayStats({ candles: [], currentPrice: 3600, now: new Date("2026-12-28T16:00:00Z") });
    expect(stats.dayHigh).toBeNull();
    expect(stats.dayLow).toBeNull();
    expect(stats.dayOpen).toBeNull();
    expect(stats.change).toBeNull();
    expect(stats.changePct).toBeNull();
  });
});

describe("3 gold price decimals", () => {
  it("formats gold to 2 decimals", () => {
    expect(formatGoldPrice(3594.628)).toBe("3594.63");
    expect(formatPrice(3594.628)).toBe("3594.63");
    expect(formatSignedGoldChange(-1.2)).toBe("-1.20");
    expect(formatPercent(1.5)).toBe("+1.50%");
  });
});

describe("4 timestamps", () => {
  it("formats absolute IST time and relative age", () => {
    expect(formatAbsoluteTime("2026-12-28T21:57:30Z", "Asia/Kolkata")).toBe("29 Dec, 3:27 AM IST");
    const now = new Date("2026-12-28T21:59:30Z");
    expect(formatRelativeTime("2026-12-28T21:57:30Z", now)).toBe("2 min ago");
    expect(formatDeskTimestamp("2026-12-28T21:57:30Z", "Asia/Kolkata", now)?.combined).toBe("29 Dec, 3:27 AM IST · 2 min ago");
  });
});

describe("5 calendar week view", () => {
  const events: CalendarEvent[] = [
    {
      id: "1",
      time: "2026-12-30T14:45:00Z",
      countryCode: "US",
      currency: "USD",
      name: "Chicago PMI",
      importance: "high",
      actual: null,
      forecast: 59.4,
      previous: 57.4,
      source: "biquote",
    },
    {
      id: "2",
      time: "2026-12-31T13:30:00Z",
      countryCode: "US",
      currency: "USD",
      name: "Jobless Claims",
      importance: "high",
      actual: null,
      forecast: null,
      previous: null,
      source: "biquote",
    },
    {
      id: "3",
      time: "2026-12-29T10:00:00Z",
      countryCode: "EU",
      currency: "EUR",
      name: "Low impact print",
      importance: "low",
      actual: 1,
      forecast: 1,
      previous: 1,
      source: "biquote",
    },
  ];

  it("groups this week by day and hides empty values", () => {
    const view = buildCalendarWeekView({
      events,
      now: new Date("2026-12-28T12:00:00Z"),
      timeZone: "Asia/Kolkata",
    });
    expect(view.title).toBe("This week");
    expect(view.days.map((day) => day.date)).toEqual(["2026-12-29", "2026-12-30", "2026-12-31"]);
    const claims = view.days.find((day) => day.date === "2026-12-31")?.events[0];
    expect(claims?.forecast).toBeNull();
    expect(claims?.previous).toBeNull();
    expect(claims?.actual).toBeNull();
    expect(claims?.currency).toBe("USD");
    expect(claims?.impact).toBe("high");
  });

  it("filters to high impact only", () => {
    const view = buildCalendarWeekView({
      events,
      now: new Date("2026-12-28T12:00:00Z"),
      timeZone: "UTC",
      highImpactOnly: true,
    });
    expect(view.highImpactOnly).toBe(true);
    expect(view.eventCount).toBe(2);
    expect(view.days.every((day) => day.events.every((event) => event.impact === "high"))).toBe(true);
  });
});

describe("6 chart timeframes", () => {
  it("always lists M5 through D1", () => {
    expect([...CHART_TIMEFRAMES]).toEqual(["M5", "M15", "M30", "H1", "H4", "D1"]);
  });

  it("aggregates M15 candles into M30", () => {
    const source = [
      candle({ timeframe: "M15", openTime: "2026-12-28T10:00:00Z", open: 10, high: 12, low: 9, close: 11 }),
      candle({ timeframe: "M15", openTime: "2026-12-28T10:15:00Z", open: 11, high: 13, low: 10, close: 12 }),
    ];
    const m30 = aggregateCandles(source, "M30");
    expect(m30).toHaveLength(1);
    expect(m30[0].open).toBe(10);
    expect(m30[0].high).toBe(13);
    expect(m30[0].low).toBe(9);
    expect(m30[0].close).toBe(12);
    expect(m30[0].timeframe).toBe("M30");
  });
});

describe("7 market mood", () => {
  it("builds trend, volatility, pivots, and degrades when data is missing", () => {
    const h1 = series({
      timeframe: "H1",
      count: 40,
      start: 3500,
      step: 1.5,
      startTime: "2026-12-26T00:00:00Z",
      intervalMs: 3600_000,
    });
    const mood = buildMarketMoodFromFixtures({
      now: new Date("2026-12-28T15:00:00Z"),
      h1,
      h4: h1.map((row) => ({ ...row, timeframe: "H4" })),
      d1: [
        candle({ timeframe: "D1", openTime: "2026-12-26T00:00:00Z", open: 3500, high: 3520, low: 3490, close: 3510 }),
        candle({ timeframe: "D1", openTime: "2026-12-27T00:00:00Z", open: 3510, high: 3530, low: 3500, close: 3522 }),
      ],
      events: [
        {
          id: "n1",
          time: "2026-12-30T14:45:00Z",
          countryCode: "US",
          currency: "USD",
          name: "Chicago PMI",
          importance: "high",
          actual: null,
          forecast: 59.4,
          previous: 57.4,
          source: "biquote",
        },
      ],
      status: "live",
    });
    expect(mood.session === "London" || mood.session === "New York" || mood.session === "Asia").toBe(true);
    expect(mood.volatility.label).not.toBe("unavailable");
    expect(mood.trend.H1).not.toBe("unavailable");
    expect(mood.levels?.pivot).toBeGreaterThan(0);
    expect(mood.nextHighImpactEvents[0]?.name).toBe("Chicago PMI");
    expect(mood.summary).toBeNull();

    const empty = buildMarketMoodFromFixtures({ now: new Date("2026-12-28T15:00:00Z") });
    expect(empty.volatility.label).toBe("unavailable");
    expect(empty.trend.H1).toBe("unavailable");
    expect(empty.levels).toBeNull();
    expect(empty.missing).toContain("H1");
  });

  it("computes classic floor pivots", () => {
    const pivots = classicPivots(110, 100, 105);
    expect(pivots.pivot).toBe(105);
    expect(pivots.r1).toBe(110);
    expect(pivots.s1).toBe(100);
  });
});

describe("UI copy", () => {
  it("does not put the word stale on the market card", () => {
    const html = marketCard({
      quote: quote({ sourceTimestamp: "2026-12-28T21:57:30Z" }),
      crossCheck: null,
      stale: true,
      disagreement: false,
      status: "market_closed",
    });
    expect(html.toLowerCase()).not.toContain("stale");
    expect(html).toContain("Market closed");
    expect(html).toContain("3594.70");
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
