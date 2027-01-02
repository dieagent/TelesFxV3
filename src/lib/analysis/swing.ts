import type { SetupProposal, StrategyCode, StrategyOutcome } from "@/lib/analysis/setups";
import type { Candle } from "@/lib/market/types";

/**
 * Slow strategies on daily candles. They hold for days, keep their first stop until the end and close
 * by themselves when the time limit is over. Numbers behind the rules: docs/13-signal-engine.md.
 */
export const SWING_STRATEGIES = ["index_dip", "crypto_breakout", "gold_daily"] as const;
export type SwingCode = (typeof SWING_STRATEGIES)[number];
export function isSwing(code: string): code is SwingCode {
  return (SWING_STRATEGIES as readonly string[]).includes(code);
}

const DIP_MARKETS = new Set(["NAS100", "US500", "US30"]);
/**
 * Index dip markets that close the rest of the trade on strength: after a daily close above the day before's high,
 * the signal ends at the next price. TP2 then sits further away (2 ATR). US30 keeps the old exits (it tested worse).
 */
export const STRENGTH_EXIT_MARKETS = new Set(["NAS100", "US500"]);
const BREAKOUT_MARKETS = new Set(["BTCUSD", "ETHUSD"]);
const GOLD_MARKETS = new Set(["XAUUSD"]);
/** Markets whose daily candles are needed for the signal card too. */
export function hasSwingStrategy(symbol: string): boolean {
  return DIP_MARKETS.has(symbol) || BREAKOUT_MARKETS.has(symbol) || GOLD_MARKETS.has(symbol);
}
const DAY = 86_400_000;
const ATR_LENGTH = 20;
const LOOKBACK = 100;
/** A setup belongs to the first six hours of trading after the daily close, counted in M5 candles. */
const FRESH_CANDLES = 72;
/** After a bigger move than this since the daily close, in daily ATR, the tested entry is gone. */
const MAX_DRIFT = 0.5;

export type SwingInput = { symbol: string; daily: Candle[]; m5: Candle[]; digits: number };

export function dailyAtr(candles: Candle[], length = ATR_LENGTH): number | null {
  if (candles.length <= length) return null;
  let value = 0;
  candles.forEach((candle, index) => {
    const before = candles[index - 1]?.close ?? candle.open;
    const range = Math.max(candle.high - candle.low, Math.abs(candle.high - before), Math.abs(candle.low - before));
    value = index === 0 ? range : value + (range - value) / length;
  });
  return value;
}

function ema(values: number[], length: number): number {
  const weight = 2 / (length + 1);
  return values.reduce((sum, value, index) => (index === 0 ? value : sum + (value - sum) * weight), 0);
}

/** Some feeds add a short candle for Sunday evening. It is not a trading day. */
export function tradingDays(candles: Candle[], everyDay: boolean): Candle[] {
  return candles.filter((candle) => {
    if (!candle.complete) return false;
    const at = new Date(candle.openTime);
    return everyDay || !([0, 6].includes(at.getUTCDay()) && at.getUTCHours() === 0);
  });
}

function addTradingDays(from: number, days: number, closed?: (dayStart: number) => boolean): number {
  let at = from;
  for (let left = days; left > 0;) {
    at += DAY;
    if (![0, 6].includes(new Date(at - 1).getUTCDay()) && !closed?.(at - DAY)) left -= 1;
  }
  return at;
}

const no = (strategyCode: StrategyCode, reason: string): StrategyOutcome => ({ strategyCode, status: "no_trade", proposal: null, reasons: [reason] });

function build(input: SwingInput, code: SwingCode, direction: "LONG" | "SHORT", daily: Candle[], plan: {
  stop: number; targets: [number, number, number | null]; closeAfter: (dayEnd: number) => number; invalidation: string; reasons: string[]; closeOnStrength?: boolean;
}): StrategyOutcome {
  const lastDay = daily.at(-1)!;
  const atr = dailyAtr(daily);
  if (!atr) return no(code, "atr_unavailable");
  const dayEnd = Date.parse(lastDay.openTime) + DAY;
  const since = input.m5.filter((candle) => candle.complete && Date.parse(candle.openTime) >= dayEnd);
  if (!since.length) return no(code, "waiting_for_market_open");
  if (since.length > FRESH_CANDLES) return no(code, "daily_setup_too_old");
  const entry = since.at(-1)!.close;
  if (Math.abs(entry - lastDay.close) > atr * MAX_DRIFT) return no(code, "price_moved_away");
  const sign = direction === "LONG" ? 1 : -1;
  const price = (value: number) => Number(value.toFixed(input.digits));
  const at = (distance: number | null) => (distance === null ? null : price(entry + sign * distance * atr));
  const finalTarget = plan.targets[2] ?? plan.targets[1];
  const proposal: SetupProposal = {
    strategyCode: code, direction, timeframe: "D1", entry: price(entry),
    entryZoneLow: price(entry - atr * 0.05), entryZoneHigh: price(entry + atr * 0.05),
    stopLoss: at(-plan.stop)!, tp1: at(plan.targets[0])!, tp2: at(plan.targets[1])!, tp3: at(plan.targets[2]),
    rewardRisk: Math.round((finalTarget / plan.stop) * 100) / 100,
    confidence: 50, invalidation: plan.invalidation, reasonCodes: plan.reasons,
    evidence: { dailyClose: lastDay.close, dailyAtr: atr, day: lastDay.openTime, keepStop: true, closeAfter: new Date(plan.closeAfter(dayEnd)).toISOString(), ...(plan.closeOnStrength ? { closeOnStrength: true } : {}) },
  };
  return { strategyCode: code, status: "setup", proposal, reasons: proposal.reasonCodes };
}

/** US indices: buy after three lower daily closes in a row. Small target, wide stop, eight trading days. */
export function evaluateIndexDip(input: SwingInput): StrategyOutcome {
  const daily = tradingDays(input.daily, false);
  if (!DIP_MARKETS.has(input.symbol)) return no("index_dip", "not_for_this_market");
  if (daily.length < ATR_LENGTH * 3) return no("index_dip", "missing_daily_data");
  const [a, b, c, d] = daily.slice(-4).map((candle) => candle.close);
  if (!(b < a && c < b && d < c)) return no("index_dip", "no_three_lower_closes");
  const strength = STRENGTH_EXIT_MARKETS.has(input.symbol);
  return build(input, "index_dip", "LONG", daily, {
    stop: 3, targets: strength ? [0.5, 2, null] : [0.5, 1, null], closeAfter: (dayEnd) => addTradingDays(dayEnd, 8),
    invalidation: strength
      ? "Closes after the first daily close above the day before's high, or after 8 trading days at the latest"
      : "Closes by itself after 8 trading days",
    reasons: ["THREE_LOWER_DAILY_CLOSES"], closeOnStrength: strength,
  });
}

/** Bitcoin and Ethereum: follow a daily close outside the previous 100 days, up to 30 days. */
export function evaluateCryptoBreakout(input: SwingInput): StrategyOutcome {
  const daily = tradingDays(input.daily, true);
  if (!BREAKOUT_MARKETS.has(input.symbol)) return no("crypto_breakout", "not_for_this_market");
  if (daily.length < LOOKBACK + ATR_LENGTH) return no("crypto_breakout", "missing_daily_data");
  const close = daily.at(-1)!.close;
  const before = daily.slice(-LOOKBACK - 1, -1);
  const average = ema(daily.map((candle) => candle.close), LOOKBACK);
  const up = close > Math.max(...before.map((candle) => candle.high)) && close > average;
  const down = close < Math.min(...before.map((candle) => candle.low)) && close < average;
  if (!up && !down) return no("crypto_breakout", "inside_100_day_range");
  return build(input, "crypto_breakout", up ? "LONG" : "SHORT", daily, {
    stop: 2, targets: [2, 4, 6], closeAfter: (dayEnd) => dayEnd + 30 * DAY,
    invalidation: "Closes by itself after 30 days", reasons: [up ? "CLOSE_ABOVE_100_DAY_HIGH" : "CLOSE_BELOW_100_DAY_LOW"],
  });
}

/**
 * Exit on strength for a long daily signal made on the daily candle that opened at `signalDay`.
 * Returns the time (end of that daily candle) of the first completed trading day after it whose close is above
 * the previous trading day's high, or null while there is none.
 */
export function strengthExitTime(candles: Candle[], signalDay: string): string | null {
  const daily = tradingDays(candles, false).sort((a, b) => Date.parse(a.openTime) - Date.parse(b.openTime));
  const start = daily.findIndex((candle) => Date.parse(candle.openTime) === Date.parse(signalDay));
  if (start < 0) return null;
  for (let index = start + 1; index < daily.length; index += 1) {
    if (daily[index].close > daily[index - 1].high) return new Date(Date.parse(daily[index].openTime) + DAY).toISOString();
  }
  return null;
}

/** What a gold rule sees: completed trading days only, oldest first, the last one is the day that just closed. */
export type GoldDailyView = { closes: number[]; highs: number[]; lows: number[]; daily: Candle[] };

/**
 * A gold daily rule. `entry` reads the closed days and answers the direction or null. Distances are in daily ATR(20):
 * `stop` below (LONG) or above (SHORT) the entry, `targets` TP1, TP2 and an optional TP3 (null = none, TP2 is final).
 * `days` is the time limit in trading days after the daily close; the stop stays where it is until then.
 */
export type GoldDailyRule = {
  entry: (view: GoldDailyView) => "LONG" | "SHORT" | null;
  stop: number;
  targets: [number, number, number | null];
  days: number;
  reason: string;
  /** Closed days the rule needs before it can answer. At least 60 (three ATR lengths). */
  minDays?: number;
  /** Weekdays the market is shut, skipped when counting `days` (day start, UTC ms). */
  closed?: (dayStart: number) => boolean;
};

/** Placeholder until a tested rule exists: it never fires, so nothing changes. */
export const GOLD_DAILY_PLACEHOLDER: GoldDailyRule = {
  entry: () => null, stop: 1, targets: [1, 2, null], days: 5, reason: "GOLD_DAILY_PLACEHOLDER",
};
/** The rule the live engine uses. Replace this one constant with a tested rule (see docs/13-signal-engine.md). */
/** US market holidays tested with the gold rule: New Year, MLK, Presidents, Good Friday, Memorial, July 4, Labor, Thanksgiving, Christmas. UTC dates. */
export function usHolidays(year: number): number[] {
  const utc = (m: number, d: number) => Date.UTC(year, m, d);
  const observed = (at: number) => { const w = new Date(at).getUTCDay(); return w === 6 ? at - DAY : w === 0 ? at + DAY : at; };
  const nth = (m: number, weekday: number, n: number) => { let at = utc(m, 1); while (new Date(at).getUTCDay() !== weekday) at += DAY; return at + (n - 1) * 7 * DAY; };
  const last = (m: number, weekday: number) => { let at = utc(m + 1, 0); while (new Date(at).getUTCDay() !== weekday) at -= DAY; return at; };
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const easter = Date.UTC(year, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
  return [observed(utc(0, 1)), nth(0, 1, 3), nth(1, 1, 3), easter - 2 * DAY, last(4, 1), observed(utc(6, 4)), nth(8, 1, 1), nth(10, 4, 4), observed(utc(11, 25))];
}
const previousWeekday = (at: number) => { let x = at - DAY; while ([0, 6].includes(new Date(x).getUTCDay())) x -= DAY; return x; };
/** True when the day that just closed is two weekdays before a US holiday (the signal day of the tested rule). */
export function isPreHolidaySignalDay(dayOpenTime: string): boolean {
  const day = Date.parse(dayOpenTime.slice(0, 10) + "T00:00:00Z");
  const year = new Date(day).getUTCFullYear();
  return [year, year + 1].flatMap(usHolidays).some((holiday) => previousWeekday(previousWeekday(holiday)) === day);
}
/** Days gold has no daily candle in the tested data: 25 Dec, 1 Jan and Good Friday. */
export function goldClosed(dayStart: number): boolean {
  const at = new Date(dayStart); const md = `${at.getUTCMonth() + 1}-${at.getUTCDate()}`;
  return md === "12-25" || md === "1-1" || usHolidays(at.getUTCFullYear())[3] === dayStart;
}
/**
 * Tested gold rule (round 3, Jan 2027): buy at the close two weekdays before a US market holiday, stop 2 ATR, target 3 ATR, out after 2 trading days.
 * Past prices after spread: 2003-22 +0.10R (179 signals), 2023-24 +0.16R (17), sealed 2025-26 +0.12R (15); random buys with the same exits +0.01/+0.06/+0.06.
 * About 9 signals a year. A small edge, not a promise.
 */
export const GOLD_PRE_HOLIDAY: GoldDailyRule = {
  entry: ({ daily }) => (isPreHolidaySignalDay(daily.at(-1)!.openTime) ? "LONG" : null),
  stop: 2, targets: [1.5, 3, null], days: 2, reason: "TWO_DAYS_BEFORE_US_HOLIDAY",
  closed: goldClosed,
};
export const GOLD_DAILY_RULE: GoldDailyRule = GOLD_PRE_HOLIDAY;
/** False while the placeholder is plugged in. The owner panel says so next to the switch. */
export const GOLD_DAILY_READY: boolean = (GOLD_DAILY_RULE as GoldDailyRule) !== GOLD_DAILY_PLACEHOLDER;
/** A strategy slot that exists but has no tested rule yet, so it can never send a signal. */
export function waitingForRule(code: string): boolean {
  return code === "gold_daily" && !GOLD_DAILY_READY;
}

/** Gold: whatever the plugged-in rule says, on the same entry window, drift check and exits as the other daily strategies. */
export function evaluateGoldDaily(input: SwingInput, rule: GoldDailyRule = GOLD_DAILY_RULE): StrategyOutcome {
  if (!GOLD_MARKETS.has(input.symbol)) return no("gold_daily", "not_for_this_market");
  const daily = tradingDays(input.daily, false);
  if (daily.length < Math.max(ATR_LENGTH * 3, rule.minDays ?? 0)) return no("gold_daily", "missing_daily_data");
  const valid = rule.stop > 0 && rule.days >= 1 && Number.isInteger(rule.days) && rule.targets[0] > 0 && rule.targets[1] >= rule.targets[0]
    && (rule.targets[2] === null || rule.targets[2] >= rule.targets[1]);
  if (!valid) return no("gold_daily", "rule_not_valid");
  let direction: "LONG" | "SHORT" | null;
  try {
    direction = rule.entry({ closes: daily.map((c) => c.close), highs: daily.map((c) => c.high), lows: daily.map((c) => c.low), daily });
  } catch {
    return no("gold_daily", "rule_failed");
  }
  if (direction !== "LONG" && direction !== "SHORT") return no("gold_daily", "no_gold_setup");
  return build(input, "gold_daily", direction, daily, {
    stop: rule.stop, targets: rule.targets, closeAfter: (dayEnd) => addTradingDays(dayEnd, rule.days, rule.closed),
    invalidation: `Closes by itself after ${rule.days} trading day${rule.days === 1 ? "" : "s"}`, reasons: [rule.reason],
  });
}

export function runSwingStrategies(input: SwingInput): StrategyOutcome[] {
  return [evaluateIndexDip(input), evaluateCryptoBreakout(input), evaluateGoldDaily(input)].filter((outcome) => !outcome.reasons.includes("not_for_this_market"));
}
