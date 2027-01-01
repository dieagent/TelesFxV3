import { describe, expect, it } from "vitest";
import type { Candle } from "@/lib/market/types";
import { stopProblems, validatePublicationGate, type GateInput } from "@/lib/risk/gate";
import { closedBy } from "@/lib/signals/backtest";
import { monitorCandle, type MonitoredSignal } from "@/lib/signals/lifecycle";
import { SIGNAL_SETTING_DEFAULTS } from "@/lib/signals/settings";

const candle = (open: number, high: number, low: number, close: number, openTime = "2026-12-28T00:00:00.000Z") =>
  ({ provider: "t", symbol: "XAUUSD", timeframe: "M15", openTime, open, high, low, close, volume: 0, tickVolume: 0, complete: true, sourceTimestamp: openTime, receivedAt: openTime }) as Candle;

const gate: GateInput = {
  draft: { direction: "LONG", entry: 100, stopLoss: 98, tp1: 102, tp2: 104, tp3: 106 },
  rewardRisk: 2, minRewardRisk: 1.5, spread: 0.2, maxSpread: 1.5, stale: false, candleIssues: [], killSwitch: false, openSignals: [], maxConcurrent: 1,
  atr: 1, minAtr: 0.1, maxAtr: 80, quoteDisagreement: false, calendarAvailable: true, calendarEvents: [], newsBlackoutMinutesBefore: 30, newsBlackoutMinutesAfter: 15,
  strategyConflict: false, maxSpreadShare: 0.15, minStopDistance: 1.5, sentThisHour: false, now: new Date("2026-12-28T12:00:00Z"),
};

describe("signal quality gate", () => {
  it("passes a stop that is wide enough", () => {
    expect(validatePublicationGate(gate)).toMatchObject({ status: "APPROVED", reasons: [] });
  });
  it("refuses a stop that the spread or normal movement can hit", () => {
    expect(validatePublicationGate({ ...gate, spread: 0.31 }).status).toBe("REJECTED");
    expect(validatePublicationGate({ ...gate, minStopDistance: 2.1 }).status).toBe("REJECTED");
    expect(stopProblems({ draft: gate.draft, spread: 0.3, maxSpreadShare: 0.15, minStopDistance: 2 })).toEqual([]);
  });
  it("allows one open signal per market and one per hour", () => {
    expect(validatePublicationGate({ ...gate, openSignals: [{ direction: "LONG", status: "ACTIVE", entry: 90 }] }).status).toBe("REJECTED");
    expect(validatePublicationGate({ ...gate, sentThisHour: true }).status).toBe("REJECTED");
  });
  it("starts with the tested limits, every tested strategy on and the gold slot off", () => {
    expect(SIGNAL_SETTING_DEFAULTS).toMatchObject({ maxSpreadShare: 0.15, minStopAtr: 1, maxPerMarket: 1, strategiesOff: ["gold_daily"] });
  });
});

describe("price gaps", () => {
  const long: MonitoredSignal = { direction: "LONG", status: "ACTIVE", entry: 100, stopLoss: 98, targets: [{ index: 1, price: 102, hit: false }, { index: 2, price: 104, hit: false }] };
  const short: MonitoredSignal = { direction: "SHORT", status: "ACTIVE", entry: 100, stopLoss: 102, targets: [{ index: 1, price: 98, hit: false }] };
  it("records a stop that the price jumped over, at the opening price", () => {
    expect(monitorCandle(long, candle(96, 97, 95, 96.5))).toMatchObject([{ toStatus: "STOP_LOSS_HIT", price: 96 }]);
    expect(monitorCandle(short, candle(104, 105, 103, 104))).toMatchObject([{ toStatus: "STOP_LOSS_HIT", price: 104 }]);
  });
  it("counts the jump as the stop even when the candle then runs to a target", () => {
    expect(monitorCandle(long, candle(96, 103, 95, 102))).toMatchObject([{ toStatus: "STOP_LOSS_HIT", price: 96 }]);
  });
  it("keeps the stop price for a normal touch, and the target price for a jumped target", () => {
    expect(monitorCandle(long, candle(99, 99.5, 97, 98.5))).toMatchObject([{ toStatus: "STOP_LOSS_HIT", price: 98 }]);
    expect(monitorCandle(short, candle(97, 97.5, 96, 97)).map((event) => [event.toStatus, event.price])).toEqual([["TP1_HIT", 98], ["CLOSED", 98]]);
  });
  it("drops a waiting signal whose stop was jumped before entry", () => {
    expect(monitorCandle({ ...long, status: "PENDING_ENTRY" }, candle(96, 97, 95, 96))).toMatchObject([{ toStatus: "INVALIDATED" }]);
  });
});

it("replays only candles that were finished at that moment", () => {
  const hours = ["10", "11"].map((hour) => candle(1, 1, 1, 1, `2026-12-28T${hour}:00:00.000Z`));
  expect(closedBy(hours, "H1", "2026-12-28T11:15:00.000Z")).toHaveLength(1);
  expect(closedBy(hours, "H1", "2026-12-28T11:45:00.000Z")).toHaveLength(2);
});
