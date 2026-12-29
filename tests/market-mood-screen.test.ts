import { afterEach, describe, expect, it } from "vitest";
import { buildMarketMoodFromFixtures } from "@/lib/market/mood";
import {
  buildMoodScreenModel,
  moodCopyValues,
  moodFallbackHtml,
  pickMoodExplanation,
  scoreMoodMeter,
} from "@/lib/market/mood-screen";
import type { Timeframe } from "@/lib/config";
import { candle, series } from "./helpers/candles";

const FORBIDDEN = /undefined|null|stale|—|not stored|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/i;
const NOW = new Date("2026-12-28T15:00:00Z");

function assertSafe(text: string): void {
  expect(text.length).toBeGreaterThan(0);
  expect(text).not.toMatch(FORBIDDEN);
}

function trendingSeries(input: {
  timeframe: Timeframe;
  count: number;
  start: number;
  step: number;
  startTime: string;
  intervalMs: number;
}) {
  const start = Date.parse(input.startTime);
  const amp = Math.abs(input.step) * 3;
  return Array.from({ length: input.count }, (_, index) => {
    const wave = Math.sin(index * Math.PI / 2) * amp;
    const mid = input.start + index * input.step + wave;
    const open = mid - input.step * 0.2;
    const close = mid + input.step * 0.2;
    return candle({
      timeframe: input.timeframe,
      openTime: new Date(start + index * input.intervalMs).toISOString(),
      open,
      high: Math.max(open, close) + amp * 0.3,
      low: Math.min(open, close) - amp * 0.3,
      close,
    });
  });
}

function risingFrames() {
  const h1 = trendingSeries({
    timeframe: "H1",
    count: 40,
    start: 3500,
    step: 1.5,
    startTime: "2026-12-24T00:00:00Z",
    intervalMs: 3600_000,
  });
  return {
    h1,
    h4: trendingSeries({
      timeframe: "H4",
      count: 40,
      start: 3500,
      step: 1.5,
      startTime: "2026-12-20T00:00:00Z",
      intervalMs: 4 * 3600_000,
    }),
    d1: trendingSeries({
      timeframe: "D1",
      count: 40,
      start: 3500,
      step: 1.5,
      startTime: "2026-11-19T00:00:00Z",
      intervalMs: 24 * 3600_000,
    }),
  };
}

function fallingFrames() {
  return {
    h1: trendingSeries({
      timeframe: "H1",
      count: 40,
      start: 3700,
      step: -1.5,
      startTime: "2026-12-24T00:00:00Z",
      intervalMs: 3600_000,
    }),
    h4: trendingSeries({
      timeframe: "H4",
      count: 40,
      start: 3700,
      step: -1.5,
      startTime: "2026-12-20T00:00:00Z",
      intervalMs: 4 * 3600_000,
    }),
    d1: trendingSeries({
      timeframe: "D1",
      count: 40,
      start: 3700,
      step: -1.5,
      startTime: "2026-11-19T00:00:00Z",
      intervalMs: 24 * 3600_000,
    }),
  };
}

describe("market mood screen presenter", () => {
  afterEach(() => {
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
  });

  it("leans the meter bull when H1/H4/D1 are bullish on a rising series", () => {
    const view = buildMarketMoodFromFixtures({ now: NOW, ...risingFrames(), status: "live" });
    expect(view.trend).toEqual({ H1: "bullish", H4: "bullish", D1: "bullish" });
    const meter = scoreMoodMeter(view);
    expect(meter.lean).toBe("bull");
    expect(meter.bullScore).toBeGreaterThan(meter.bearScore);
    expect(meter.bar).toContain("Bruno");
    expect(meter.bar).toContain("Bram");
    expect(meter.bar).toContain("{e:chart_up}");
    expect(meter.bar).toContain("{e:chart_down}");
    assertSafe(meter.bar);
  });

  it("leans the meter bear on a falling series with a negative step", () => {
    const view = buildMarketMoodFromFixtures({ now: NOW, ...fallingFrames(), status: "live" });
    expect(view.trend).toEqual({ H1: "bearish", H4: "bearish", D1: "bearish" });
    const meter = scoreMoodMeter(view);
    expect(meter.lean).toBe("bear");
    expect(meter.bearScore).toBeGreaterThan(meter.bullScore);
    expect(meter.bar).toContain("Bruno");
    expect(meter.bar).toContain("Bram");
    assertSafe(meter.bar);
  });

  it("keeps empty fixtures free of forbidden words and still renders a waiting meter", () => {
    const view = buildMarketMoodFromFixtures({ now: NOW });
    const meter = scoreMoodMeter(view);
    const values = moodCopyValues(view, "Desk is waiting on candles.");
    const html = moodFallbackHtml(view, "Desk is waiting on candles.");
    expect(meter.lean).toBe("balanced");
    expect(meter.bar).toContain("Bruno");
    expect(meter.bar).toContain("Bram");
    expect(meter.bar.toLowerCase()).toContain("waiting");
    expect(values.bias_h1.toLowerCase()).toContain("waiting");
    expect(values.bias_h4.toLowerCase()).toContain("waiting");
    expect(values.bias_d1.toLowerCase()).toContain("waiting");
    expect(values.bias.toLowerCase()).toContain("waiting");
    for (const value of Object.values(values)) assertSafe(value);
    assertSafe(html);
    expect(html.toLowerCase()).not.toContain("unavailable");
  });

  it("exposes copy values for the meter, Bruno, Bram, session, and each timeframe bias", () => {
    const view = buildMarketMoodFromFixtures({ now: NOW, ...risingFrames(), status: "live" });
    const values = moodCopyValues(view, "Bruno has the cleaner higher-timeframe read.");
    expect(values.mood_meter).toContain("Bruno");
    expect(values.mood_meter).toContain("Bram");
    expect(values.session.length).toBeGreaterThan(0);
    expect(values.bias_h1).toBe("bullish");
    expect(values.bias_h4).toBe("bullish");
    expect(values.bias_d1).toBe("bullish");
    expect(values.mood_lean).toBe("Bruno leads");
    for (const key of [
      "session",
      "market_status",
      "volatility",
      "atr",
      "bias",
      "bias_h1",
      "bias_h4",
      "bias_d1",
      "support",
      "resistance",
      "mood_meter",
      "bull_score",
      "bear_score",
      "mood_lean",
      "mood_explain",
      "events",
    ]) {
      expect(values[key], key).toBeTruthy();
      assertSafe(values[key]);
    }
  });

  it("renders fallback html with a compact table, details, and h3 rather than h1", () => {
    const view = buildMarketMoodFromFixtures({ now: NOW, ...risingFrames(), status: "live" });
    const html = moodFallbackHtml(view, "Bruno leads while New York is open.");
    expect(html).toContain("<h3>");
    expect(html).not.toContain("<h1>");
    expect(html).toContain("<table");
    expect(html).toContain("<details>");
    expect(html).toContain("Session");
    expect(html).toContain("Support");
    expect(html).toContain("Resistance");
    expect(html).toContain("Bruno");
    expect(html).toContain("Bram");
    assertSafe(html);
  });

  it("returns a non-empty explanation with AI off", async () => {
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    const view = buildMarketMoodFromFixtures({ now: NOW, ...risingFrames(), status: "live" });
    expect(view.summary).toBeNull();
    const explanation = await pickMoodExplanation("mood-screen-test", view);
    assertSafe(explanation);
    const model = await buildMoodScreenModel("mood-screen-test", view);
    assertSafe(model.values.mood_explain);
    expect(model.html).toContain("<h3>");
    expect(model.meter.lean).toBe("bull");
  });

  it("formats support and resistance to 2 decimals when levels exist", () => {
    const view = buildMarketMoodFromFixtures({ now: NOW, ...risingFrames(), status: "live" });
    expect(view.levels?.s1).toEqual(expect.any(Number));
    expect(view.levels?.r1).toEqual(expect.any(Number));
    const values = moodCopyValues(view, "Levels are on the desk.");
    expect(values.support).toMatch(/^\d+\.\d{2}$/);
    expect(values.resistance).toMatch(/^\d+\.\d{2}$/);
    expect(values.atr).toMatch(/^\d+\.\d{2}$/);
  });

  it("still builds a rising helper series from the shared candle utilities", () => {
    const monotonic = series({
      timeframe: "H1",
      count: 24,
      start: 3500,
      step: 1.5,
      startTime: "2026-12-26T00:00:00Z",
      intervalMs: 3600_000,
    });
    expect(monotonic).toHaveLength(24);
    expect(monotonic.at(-1)!.close).toBeGreaterThan(monotonic[0].close);
  });
});
