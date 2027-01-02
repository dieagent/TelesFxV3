import { describe, expect, it } from "vitest";
import { dailyAtr, evaluateCryptoBreakout, evaluateGoldDaily, evaluateIndexDip, GOLD_DAILY_READY, runSwingStrategies, strengthExitTime, waitingForRule, type GoldDailyRule, type SwingInput } from "@/lib/analysis/swing";
import type { Candle } from "@/lib/market/types";
import { formatResultPost, formatSignalPost } from "@/lib/signals/format";
import { monitorCandle, type MonitoredSignal } from "@/lib/signals/lifecycle";
import { toMonitored } from "@/lib/signals/monitor";
import type { SignalRow } from "@/lib/signals/store";

const DAY = 86_400_000;
const make = (at: number, close: number, timeframe: Candle["timeframe"], complete = true, range = 10) =>
  ({ provider: "t", symbol: "X", timeframe, openTime: new Date(at).toISOString(), open: close, high: close + range / 2, low: close - range / 2, close, volume: 0, tickVolume: 0, complete, sourceTimestamp: "", receivedAt: "" }) as Candle;

/** Daily candles that end on `last`, weekends left out unless asked. */
function days(closes: number[], last: string, everyDay = false): Candle[] {
  const rows: Candle[] = [];
  let at = Date.parse(last);
  for (const close of [...closes].reverse()) {
    while (!everyDay && [0, 6].includes(new Date(at).getUTCDay())) at -= DAY;
    rows.unshift(make(at, close, "D1"));
    at -= DAY;
  }
  return rows;
}
const m5 = (from: string, count: number, close: number) => Array.from({ length: count }, (_, i) => make(Date.parse(from) + i * 300_000, close, "M5", true, 1));
const calm = (count: number) => Array.from({ length: count }, (_, i) => 1000 + (i % 2));
const dip = (extra: Partial<SwingInput> = {}): SwingInput => ({
  symbol: "NAS100", digits: 2, daily: days([...calm(97), 998, 996, 994], "2026-03-04T00:00:00Z"), m5: m5("2026-03-05T00:00:00Z", 3, 995), ...extra,
});

describe("index dip", () => {
  it("buys after three lower daily closes, with the tested distances", () => {
    const { proposal } = evaluateIndexDip(dip());
    const atr = dailyAtr(dip().daily)!;
    expect(proposal).toMatchObject({ direction: "LONG", timeframe: "D1", entry: 995, tp3: null });
    expect(proposal!.stopLoss).toBeCloseTo(995 - 3 * atr, 1);
    expect(proposal!.tp1).toBeCloseTo(995 + 0.5 * atr, 1);
    expect(proposal!.tp2).toBeCloseTo(995 + 2 * atr, 1);
    // Wednesday's candle: the eighth trading day after it is Monday 16 March.
    expect(proposal!.evidence).toMatchObject({ keepStop: true, closeAfter: "2026-03-17T00:00:00.000Z", closeOnStrength: true });
  });
  it("keeps the old exits on US30", () => {
    const { proposal } = evaluateIndexDip(dip({ symbol: "US30" }));
    expect(proposal!.tp2).toBeCloseTo(995 + dailyAtr(dip().daily)!, 1);
    expect(proposal!.evidence).not.toHaveProperty("closeOnStrength");
  });
  it("waits without three lower closes, on other markets, and before the market opens", () => {
    expect(evaluateIndexDip(dip({ daily: days([...calm(97), 998, 996, 996], "2026-03-04T00:00:00Z") })).reasons).toEqual(["no_three_lower_closes"]);
    expect(runSwingStrategies(dip({ symbol: "EURUSD" }))).toEqual([]);
    expect(evaluateIndexDip(dip({ m5: m5("2026-03-04T23:00:00Z", 12, 995) })).reasons).toEqual(["waiting_for_market_open"]);
  });
  it("does not enter late or after a big move", () => {
    expect(evaluateIndexDip(dip({ m5: m5("2026-03-05T00:00:00Z", 73, 995) })).reasons).toEqual(["daily_setup_too_old"]);
    expect(evaluateIndexDip(dip({ m5: m5("2026-03-05T00:00:00Z", 3, 1003) })).reasons).toEqual(["price_moved_away"]);
  });
  it("ignores the open daily candle and a short Sunday candle", () => {
    const daily = days([...calm(97), 998, 996, 994], "2026-03-06T00:00:00Z");
    const extra = [make(Date.parse("2026-03-08T00:00:00Z"), 997, "D1"), make(Date.parse("2026-03-09T00:00:00Z"), 999, "D1", false)];
    expect(evaluateIndexDip(dip({ daily: [...daily, ...extra], m5: m5("2026-03-08T23:00:00Z", 2, 995) })).status).toBe("setup");
  });
});

describe("gold daily slot", () => {
  const gold = (extra: Partial<SwingInput> = {}): SwingInput => ({
    symbol: "XAUUSD", digits: 2, daily: days(calm(100).map((v) => v + 1650), "2026-03-04T00:00:00Z"), m5: m5("2026-03-05T00:00:00Z", 3, 2651), ...extra,
  });
  const rule: GoldDailyRule = { entry: () => "LONG", stop: 1.5, targets: [1, 2, 3], days: 5, reason: "TEST_RULE" };
  it("has the tested pre-holiday rule plugged in and stays quiet on an ordinary day", () => {
    expect(GOLD_DAILY_READY).toBe(true);
    expect(waitingForRule("gold_daily")).toBe(false);
    expect(evaluateGoldDaily(gold())).toMatchObject({ strategyCode: "gold_daily", status: "no_trade", proposal: null, reasons: ["no_gold_setup"] });
    expect(runSwingStrategies(gold()).map((o) => o.strategyCode)).toEqual(["gold_daily"]);
    expect(runSwingStrategies(dip()).some((o) => o.strategyCode === "gold_daily")).toBe(false);
  });
  it("turns a plugged-in rule into a daily setup with its stop, targets and time limit", () => {
    const { proposal } = evaluateGoldDaily(gold(), rule);
    const atr = dailyAtr(gold().daily)!;
    expect(proposal).toMatchObject({ strategyCode: "gold_daily", direction: "LONG", timeframe: "D1", entry: 2651, rewardRisk: 2, reasonCodes: ["TEST_RULE"] });
    expect(proposal!.stopLoss).toBeCloseTo(2651 - 1.5 * atr, 1);
    expect(proposal!.tp3).toBeCloseTo(2651 + 3 * atr, 1);
    expect(proposal!.evidence).toMatchObject({ keepStop: true, closeAfter: "2026-03-12T00:00:00.000Z" });
  });
  it("refuses broken rules and short history", () => {
    expect(evaluateGoldDaily(gold(), { ...rule, targets: [2, 1, null] }).reasons).toEqual(["rule_not_valid"]);
    expect(evaluateGoldDaily(gold(), { ...rule, entry: () => { throw new Error("bad"); } }).reasons).toEqual(["rule_failed"]);
    expect(evaluateGoldDaily(gold(), { ...rule, minDays: 200 }).reasons).toEqual(["missing_daily_data"]);
  });
});

describe("crypto breakout", () => {
  const coin = (last: number): SwingInput => ({ symbol: "BTCUSD", digits: 2, daily: days([...calm(130), last], "2026-03-07T00:00:00Z", true), m5: m5("2026-03-08T00:00:00Z", 1, last) });
  it("follows a daily close outside the previous 100 days, both ways", () => {
    const up = evaluateCryptoBreakout(coin(1010)).proposal!;
    expect(up).toMatchObject({ direction: "LONG", rewardRisk: 3, evidence: { closeAfter: "2026-04-07T00:00:00.000Z" } });
    expect((up.tp3! - up.entry) / (up.entry - up.stopLoss)).toBeCloseTo(3, 2);
    expect(evaluateCryptoBreakout(coin(990)).proposal?.direction).toBe("SHORT");
    expect(evaluateCryptoBreakout(coin(1004)).reasons).toEqual(["inside_100_day_range"]);
  });
});

describe("a daily signal after posting", () => {
  const row = { public_id: "S1", symbol: "BTCUSD", direction: "LONG", status: "TP1_HIT", strategy_code: "crypto_breakout", timeframe: "D1", entry: "100", stop_loss: "90", original_stop_loss: "90", entry_zone_low: null, entry_zone_high: null, reward_risk: "3",
    break_even_applied: false, provider_code: "t", data_timestamp: "2026-03-01T00:00:00Z", expires_at: null, source_evidence: { keepStop: true, closeAfter: "2026-03-10T00:00:00Z" } } as unknown as SignalRow;
  const targets = [{ index: 1, price: 110, hit: false }, { index: 2, price: 120, hit: false }, { index: 3, price: 130, hit: false }];
  const candle = (at: string, low: number, high: number, close: number) => ({ ...make(Date.parse(at), close, "M15"), open: close, low, high });
  it("keeps its stop after a target, while other signals still move it to entry", () => {
    const keep: MonitoredSignal = { ...toMonitored(row, targets, true), status: "ACTIVE" };
    const hit = candle("2026-03-05T00:00:00Z", 105, 111, 109);
    expect(monitorCandle(keep, hit, new Date("2026-03-05T00:15:00Z")).map((event) => event.toStatus)).toEqual(["TP1_HIT"]);
    const usual: MonitoredSignal = { ...toMonitored({ ...row, source_evidence: null }, targets, true), status: "ACTIVE" };
    expect(monitorCandle(usual, hit, new Date("2026-03-05T00:15:00Z")).map((event) => event.toStatus)).toEqual(["TP1_HIT", "BREAK_EVEN"]);
  });
  it("closes at the candle price when the time is over, but a stop in that candle counts first", () => {
    const open = toMonitored(row, targets.map((target) => ({ ...target, hit: target.index === 1 })), true);
    const quiet = candle("2026-03-09T23:45:00Z", 104, 108, 106);
    expect(monitorCandle(open, quiet, new Date("2026-03-09T23:59:00Z"))).toEqual([]);
    expect(monitorCandle(open, quiet, new Date("2026-03-10T00:00:00Z"))).toMatchObject([{ toStatus: "CLOSED", price: 106, key: expect.stringMatching(/^time:/) }]);
    expect(monitorCandle(open, candle("2026-03-09T23:45:00Z", 89, 108, 106), new Date("2026-03-10T00:00:00Z"))).toMatchObject([{ toStatus: "STOP_LOSS_HIT" }]);
  });
  it("says in the post how it ends", () => {
    expect(formatSignalPost({ signal: row, targets })).toContain("closes by itself");
    expect(formatSignalPost({ signal: { ...row, source_evidence: null }, targets })).not.toContain("closes by itself");
    expect(formatResultPost({ signal: row, status: "CLOSED", price: 106, eventKey: "time:x", eventPips: 60, eventR: 0.6 })).toContain("Closed by time limit");
    expect(formatResultPost({ signal: row, status: "CLOSED", price: 106, eventKey: "strength:x", eventPips: 60, eventR: 0.6 })).toContain("Closed on strength");
    expect(formatSignalPost({ signal: { ...row, source_evidence: { ...(row.source_evidence as object), closeOnStrength: true } }, targets })).toContain("first daily close above the day before's high");
  });
});

describe("exit on strength", () => {
  const signalDay = "2026-03-04T00:00:00Z";
  // Wednesday 4 March is the signal day (close 994, high 999). Thursday closes 998 (below 999), Friday 1006 (above Thursday's 1003).
  const daily = [make(Date.parse(signalDay), 994, "D1"), make(Date.parse("2026-03-05T00:00:00Z"), 998, "D1"), make(Date.parse("2026-03-06T00:00:00Z"), 1006, "D1")];
  it("finds the first daily close above the day before's high", () => {
    expect(strengthExitTime(daily, signalDay)).toBe("2026-03-07T00:00:00.000Z");
    expect(strengthExitTime(daily.slice(0, 2), signalDay)).toBeNull();
    expect(strengthExitTime([...daily.slice(0, 2), make(Date.parse("2026-03-06T00:00:00Z"), 1006, "D1", false)], signalDay)).toBeNull();
    expect(strengthExitTime(daily.slice(1), signalDay)).toBeNull();
  });
  it("closes the rest at the next candle after that time, with its own result post", () => {
    const signal: MonitoredSignal = { direction: "LONG", status: "TP1_HIT", entry: 995, stopLoss: 960, targets: [{ index: 1, price: 1000, hit: true }, { index: 2, price: 1020, hit: false }], closeAfter: "2026-03-17T00:00:00.000Z", closeOnStrengthAt: "2026-03-07T00:00:00.000Z" };
    const candle = make(Date.parse("2026-03-09T00:00:00Z"), 1005, "M15", true, 2);
    expect(monitorCandle(signal, candle, new Date("2026-03-06T23:00:00Z"))).toEqual([]);
    expect(monitorCandle(signal, candle, new Date("2026-03-09T00:15:00Z"))).toEqual([{ key: `strength:${candle.openTime}`, toStatus: "CLOSED", price: 1005 }]);
    expect(monitorCandle({ ...signal, closeOnStrengthAt: null }, candle, new Date("2026-03-17T00:15:00Z"))[0].key).toMatch(/^time:/);
  });
});
