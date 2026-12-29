import { describe, expect, it } from "vitest";
import {
  computeLiveProgress,
  liveProgressCopyValues,
  liveProgressFallbackHtml,
} from "@/lib/signals/live-progress";

const FORBIDDEN = /undefined|null|stale|—|not stored|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/i;

const LONG = {
  direction: "LONG" as const,
  entry: 2650,
  stop: 2640,
  tp1: 2660,
  tp2: 2670,
  tp3: 2680,
};

const SHORT = {
  direction: "SHORT" as const,
  entry: 2650,
  stop: 2660,
  tp1: 2640,
  tp2: 2630,
  tp3: 2620,
};

function assertSafe(text: string): void {
  expect(text.length).toBeGreaterThan(0);
  expect(text).not.toMatch(FORBIDDEN);
}

describe("live TP/SL progress", () => {
  it("puts a LONG halfway from entry to TP1 near 50% with TP1 next and positive pips", () => {
    const progress = computeLiveProgress({ ...LONG, price: 2655 });
    expect(progress.pctToNext).toBeGreaterThanOrEqual(45);
    expect(progress.pctToNext).toBeLessThanOrEqual(55);
    expect(progress.nextTargetLabel).toBe("TP1");
    expect(progress.pipsFromEntry).toBeGreaterThan(0);
    expect(progress.zone).toBe("toward_tp1");
    expect(progress.closed).toBe(false);
  });

  it("counts SHORT pips as positive when price falls", () => {
    const progress = computeLiveProgress({ ...SHORT, price: 2645 });
    expect(progress.pipsFromEntry).toBeGreaterThan(0);
    expect(progress.nextTargetLabel).toBe("TP1");
    expect(progress.pctToNext).toBeGreaterThanOrEqual(45);
    expect(progress.pctToNext).toBeLessThanOrEqual(55);
  });

  it("marks a print through the stop without forbidden words", () => {
    const progress = computeLiveProgress({ ...LONG, price: 2635 });
    expect(["beyond_stop", "toward_stop"]).toContain(progress.zone);
    expect(progress.nextTargetLabel).toBe("stop");
    const blob = JSON.stringify(progress);
    expect(blob).not.toMatch(FORBIDDEN);
    assertSafe(progress.bar);
    assertSafe(progress.nextTargetPrice);
    assertSafe(progress.nowPrice);
  });

  it("advances the next target to TP2 after TP1_HIT", () => {
    const progress = computeLiveProgress({ ...LONG, price: 2662, status: "TP1_HIT" });
    expect(progress.nextTargetLabel).toBe("TP2");
    expect(progress.closed).toBe(false);
  });

  it("uses friendly phrases when TP2 and TP3 are missing", () => {
    const progress = computeLiveProgress({
      direction: "LONG",
      entry: 2650,
      stop: 2640,
      tp1: 2660,
      price: 2652,
    });
    expect(progress.tp2Price).toBe("no second target");
    expect(progress.tp3Price).toBe("no third target");
    const blob = [
      progress.tp2Price,
      progress.tp3Price,
      progress.nextTargetPrice,
      progress.bar,
      JSON.stringify(progress),
    ].join(" ");
    expect(blob).not.toMatch(/null|undefined|—|not stored/i);
  });

  it("draws a one-line bar with stop, gold, and target tokens", () => {
    const progress = computeLiveProgress({ ...LONG, price: 2655 });
    expect(progress.bar).toContain("{e:sl}");
    expect(progress.bar.includes("{e:tp}") || progress.bar.includes("{e:gold}")).toBe(true);
    expect(progress.bar).not.toContain("\n");
    expect(progress.bar).toMatch(/[▓░]/);
  });

  it("formats every gold price to 2 decimals", () => {
    const progress = computeLiveProgress({ ...LONG, price: 2655.126, entry: 2650.1, stop: 2640, tp1: 2660 });
    for (const value of [progress.nowPrice, progress.entryPrice, progress.stopPrice, progress.tp1Price, progress.tp2Price, progress.tp3Price, progress.nextTargetPrice]) {
      if (value === "no second target" || value === "no third target" || value === "all targets reached" || value === "stop reached" || value === "trade closed") {
        continue;
      }
      expect(value).toMatch(/^\d+\.\d{2}$/);
    }
    expect(progress.nowPrice).toBe("2655.13");
    expect(progress.entryPrice).toBe("2650.10");
  });

  it("exports copy values for every key without forbidden tokens", () => {
    const progress = computeLiveProgress({ ...LONG, price: 2655 });
    const values = liveProgressCopyValues(progress);
    const keys = [
      "progress_bar",
      "pct_from_stop",
      "pct_to_next",
      "pips_from_entry",
      "pips_to_next",
      "next_target",
      "next_target_price",
      "now_price",
      "progress_zone",
      "tp2",
      "tp3",
    ];
    expect(Object.keys(values).sort()).toEqual([...keys].sort());
    for (const key of keys) {
      expect(typeof values[key]).toBe("string");
      assertSafe(values[key]);
    }
    expect(values.pct_from_stop).toMatch(/^\d+%$/);
    expect(values.pct_to_next).toMatch(/^\d+%$/);
    expect(values.pips_from_entry).toMatch(/^[+-]\d+\.\d$/);
    expect(values.pips_to_next).toMatch(/^\d+\.\d$/);
  });

  it("renders compact fallback HTML without a heading or forbidden words", () => {
    const progress = computeLiveProgress({ ...LONG, price: 2655 });
    const html = liveProgressFallbackHtml(progress);
    expect(html).not.toMatch(/<h1[\s>]/i);
    expect(html).toContain("<p>");
    expect(html).toContain(progress.bar);
    expect(html).not.toMatch(FORBIDDEN);
    assertSafe(html);
  });
});
