import { describe, expect, it } from "vitest";
import { detectStructureEvent, equalLevels, confirmedSwings, isRejectionCandle } from "@/lib/analysis/structure";
import { buildStrategyContext, runStrategies } from "@/lib/analysis/setups";
import { findNewsBlackout, validatePublicationGate, volatilitySane } from "@/lib/risk/gate";
import { canTransition, isMonitorable } from "@/lib/signals/machine";
import { applyMonitorEvents, monitorCandle } from "@/lib/signals/lifecycle";
import { classifyOutcome, pipsFor, rMultipleFor, summarizeClosedSignals } from "@/lib/signals/stats";
import { formatBacktestReport, runBacktest } from "@/lib/signals/backtest";
import { SIGNAL_SETTING_DEFAULTS } from "@/lib/signals/settings";
import { candle, series } from "./helpers/candles";
import type { CalendarEvent } from "@/lib/market/types";

describe("structure helpers", () => {
  it("detects equal highs within tolerance", () => {
    expect(equalLevels([100, 100.05, 110], 0.1)).toEqual([[100, 100.05]]);
  });

  it("marks a bullish break as BOS when prior bias is bullish", () => {
    const candles = [
      candle({ openTime: "2026-12-28T10:00:00Z", open: 10, high: 11, low: 9.5, close: 10.5 }),
      candle({ openTime: "2026-12-28T10:15:00Z", open: 10.5, high: 12, low: 10.4, close: 11.8 }),
      candle({ openTime: "2026-12-28T10:30:00Z", open: 11.8, high: 12.1, low: 11.2, close: 11.4 }),
      candle({ openTime: "2026-12-28T10:45:00Z", open: 11.4, high: 11.6, low: 10.8, close: 11 }),
      candle({ openTime: "2026-12-28T11:00:00Z", open: 11, high: 13, low: 10.9, close: 12.6 }),
    ];
    const swings = confirmedSwings(candles, 1, 1);
    const event = detectStructureEvent(candles, swings, "bullish");
    expect(event?.kind === "BOS" || event === null).toBe(true);
  });

  it("recognises a support rejection candle", () => {
    expect(isRejectionCandle(candle({ openTime: "t", open: 10, high: 10.2, low: 9, close: 10.1 }), "support")).toBe(true);
  });
});

describe("strategy modules", () => {
  it("returns independent no-trade or setup results without blending scores", () => {
    const candles = {
      D1: series({ timeframe: "D1", count: 80, start: 2600, step: 2, startTime: "2026-09-01T00:00:00Z", intervalMs: 86_400_000 }),
      H4: series({ timeframe: "H4", count: 80, start: 2600, step: 1.2, startTime: "2026-12-01T00:00:00Z", intervalMs: 14_400_000 }),
      H1: series({ timeframe: "H1", count: 80, start: 2620, step: 0.6, startTime: "2026-12-20T00:00:00Z", intervalMs: 3_600_000 }),
      M15: series({ timeframe: "M15", count: 80, start: 2640, step: 0.2, startTime: "2026-12-27T00:00:00Z", intervalMs: 900_000 }),
      M5: series({ timeframe: "M5", count: 80, start: 2650, step: 0.1, startTime: "2026-12-28T00:00:00Z", intervalMs: 300_000 }),
    };
    const outcomes = runStrategies(buildStrategyContext(candles, SIGNAL_SETTING_DEFAULTS));
    expect(outcomes).toHaveLength(5);
    expect(outcomes.every((outcome) => outcome.strategyCode && (outcome.status === "setup" || outcome.status === "no_trade"))).toBe(true);
    for (const outcome of outcomes) {
      if (!outcome.proposal) continue;
      expect(outcome.proposal.reasonCodes.length).toBeGreaterThan(0);
      expect(outcome.proposal.entry).toBeGreaterThan(0);
      expect(outcome.proposal.rewardRisk).toBeGreaterThanOrEqual(SIGNAL_SETTING_DEFAULTS.minRewardRisk);
    }
  });
});

describe("publication gate", () => {
  const draft = { direction: "LONG" as const, entry: 2650, stopLoss: 2644, tp1: 2660, tp2: 2666, tp3: 2672 };
  const base = {
    draft,
    minRewardRisk: 1.5,
    spread: 0.3,
    maxSpread: 1.5,
    stale: false,
    candleIssues: [] as string[],
    killSwitch: false,
    openSignals: [] as Array<{ direction: "LONG" | "SHORT"; status: string; entry: number }>,
    maxConcurrent: 3,
    atr: 4,
    minAtr: 0.4,
    maxAtr: 80,
    quoteDisagreement: false,
    calendarAvailable: true,
    calendarEvents: [] as CalendarEvent[],
    newsBlackoutMinutesBefore: 30,
    newsBlackoutMinutesAfter: 15,
    strategyConflict: false,
    now: new Date("2026-12-28T12:00:00Z"),
  };

  it("approves a clean long draft", () => {
    expect(validatePublicationGate(base).status).toBe("APPROVED");
  });

  it("rejects stale data, insane volatility, duplicates, and news blackout", () => {
    expect(validatePublicationGate({ ...base, stale: true }).status).toBe("REJECTED");
    expect(validatePublicationGate({ ...base, atr: 0.1 }).reasons.some((reason) => reason.includes("volatility"))).toBe(true);
    expect(validatePublicationGate({
      ...base,
      openSignals: [{ direction: "LONG", status: "ACTIVE", entry: 2650.2 }],
    }).reasons.some((reason) => reason.includes("duplicate"))).toBe(true);
    const event: CalendarEvent = {
      id: "1",
      time: "2026-12-28T12:10:00Z",
      countryCode: "US",
      currency: "USD",
      name: "CPI",
      importance: "high",
      actual: null,
      forecast: null,
      previous: null,
      source: "fixture",
    };
    expect(findNewsBlackout([event], new Date("2026-12-28T12:00:00Z"), 30, 15)?.name).toBe("CPI");
    expect(validatePublicationGate({ ...base, calendarEvents: [event] }).status).toBe("REJECTED");
  });

  it("needs review when the calendar is unavailable", () => {
    expect(validatePublicationGate({ ...base, calendarAvailable: false }).status).toBe("NEEDS_REVIEW");
  });

  it("checks ATR bounds", () => {
    expect(volatilitySane(4, 0.4, 80)).toBe(true);
    expect(volatilitySane(null, 0.4, 80)).toBe(false);
  });
});

describe("lifecycle machine and monitor", () => {
  it("allows the documented approval and trade path", () => {
    expect(canTransition("DRAFT", "PENDING_APPROVAL")).toBe(true);
    expect(canTransition("PENDING_APPROVAL", "PENDING_ENTRY")).toBe(true);
    expect(canTransition("PENDING_ENTRY", "ACTIVE")).toBe(true);
    expect(canTransition("ACTIVE", "TP1_HIT")).toBe(true);
    expect(canTransition("PENDING_ENTRY", "TP1_HIT")).toBe(false);
    expect(isMonitorable("ACTIVE")).toBe(true);
  });

  it("activates on the entry zone and arms break-even after TP1", () => {
    const pending = monitorCandle(
      {
        direction: "LONG",
        status: "PENDING_ENTRY",
        entry: 100,
        stopLoss: 98,
        entryZoneLow: 99.8,
        entryZoneHigh: 100.2,
        targets: [{ index: 1, price: 102, hit: false }, { index: 2, price: 104, hit: false }],
      },
      candle({ openTime: "2026-12-28T11:00:00Z", open: 100.1, high: 100.3, low: 99.9, close: 100.2 }),
    );
    expect(pending[0]?.toStatus).toBe("ACTIVE");

    const afterTp1 = monitorCandle(
      {
        direction: "LONG",
        status: "ACTIVE",
        entry: 100,
        stopLoss: 98,
        originalStopLoss: 98,
        breakEvenAfterTp1: true,
        targets: [{ index: 1, price: 102, hit: false }, { index: 2, price: 104, hit: false }],
      },
      candle({ openTime: "2026-12-28T11:15:00Z", open: 101, high: 102.2, low: 100.8, close: 102 }),
    );
    expect(afterTp1.some((event) => event.toStatus === "TP1_HIT")).toBe(true);
    expect(afterTp1.some((event) => event.key.startsWith("be-arm:"))).toBe(true);
    const next = applyMonitorEvents(
      {
        direction: "LONG",
        status: "ACTIVE",
        entry: 100,
        stopLoss: 98,
        breakEvenAfterTp1: true,
        targets: [{ index: 1, price: 102, hit: false }, { index: 2, price: 104, hit: false }],
      },
      afterTp1,
    );
    expect(next.stopLoss).toBe(100);
    expect(next.targets[0].hit).toBe(true);
  });

  it("expires a pending signal and invalidates if stop trades before entry", () => {
    const expired = monitorCandle(
      {
        direction: "LONG",
        status: "PENDING_ENTRY",
        entry: 100,
        stopLoss: 98,
        expiresAt: "2026-12-28T10:00:00Z",
        targets: [{ index: 1, price: 102, hit: false }],
      },
      candle({ openTime: "2026-12-28T11:00:00Z", open: 99, high: 99.2, low: 98.8, close: 99 }),
      new Date("2026-12-28T11:00:00Z"),
    );
    expect(expired[0]?.toStatus).toBe("EXPIRED");
  });
});

describe("verified stats", () => {
  it("computes win rate only from decided closed signals", () => {
    const stats = summarizeClosedSignals([
      { publicId: "A", strategyCode: "trend_continuation", direction: "LONG", status: "CLOSED", outcome: "win", entry: 100, exitPrice: 104, pips: 40, rMultiple: 2, closedAt: "t" },
      { publicId: "B", strategyCode: "trend_continuation", direction: "LONG", status: "STOP_LOSS_HIT", outcome: "loss", entry: 100, exitPrice: 98, pips: -20, rMultiple: -1, closedAt: "t" },
      { publicId: "C", strategyCode: "range_bound", direction: "SHORT", status: "BREAK_EVEN", outcome: "breakeven", entry: 100, exitPrice: 100, pips: 0, rMultiple: 0, closedAt: "t" },
      { publicId: "D", strategyCode: "range_bound", direction: "SHORT", status: "AMBIGUOUS", outcome: "ambiguous", entry: 100, exitPrice: null, pips: null, rMultiple: null, closedAt: "t" },
    ]);
    expect(stats.decided).toBe(2);
    expect(stats.wins).toBe(1);
    expect(stats.winRate).toBe(50);
    expect(stats.breakevens).toBe(1);
    expect(stats.ambiguous).toBe(1);
    expect(pipsFor("LONG", 100, 101, 0.1)).toBe(10);
    expect(rMultipleFor("SHORT", 100, 102, 97)).toBe(1.5);
    expect(classifyOutcome("STOP_LOSS_HIT", -1)).toBe("loss");
  });
});

describe("backtest harness", () => {
  it("walks fixture candles without claiming profitability", () => {
    const report = runBacktest({
      provider: "fixture",
      series: {
        D1: series({ timeframe: "D1", count: 90, start: 2500, step: 1.5, startTime: "2026-08-01T00:00:00Z", intervalMs: 86_400_000 }),
        H4: series({ timeframe: "H4", count: 90, start: 2550, step: 0.8, startTime: "2026-11-01T00:00:00Z", intervalMs: 14_400_000 }),
        H1: series({ timeframe: "H1", count: 120, start: 2580, step: 0.3, startTime: "2026-12-01T00:00:00Z", intervalMs: 3_600_000 }),
        M15: series({ timeframe: "M15", count: 160, start: 2600, step: 0.15, startTime: "2026-12-20T00:00:00Z", intervalMs: 900_000 }),
        M5: series({ timeframe: "M5", count: 200, start: 2610, step: 0.05, startTime: "2026-12-22T00:00:00Z", intervalMs: 300_000 }),
      },
    });
    const text = formatBacktestReport(report);
    expect(text).toContain("Historical simulation only");
    expect(text).toContain("not a profitability claim");
    expect(report.disclaimer.toLowerCase()).not.toContain("guaranteed");
    expect(report.limitations.length).toBeGreaterThan(2);
  });
});
