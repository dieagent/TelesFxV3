import { analyzeCandles, type TimeframeEvidence } from "@/lib/analysis/engine";
import {
  confirmedSwings,
  detectStructureEvent,
  equalLevels,
  isRejectionCandle,
  lastSwing,
  rangeBounds,
  structureBias,
} from "@/lib/analysis/structure";
import type { Timeframe } from "@/lib/config";
import type { Candle } from "@/lib/market/types";
import { sessionLabel } from "@/lib/sessions";
import type { Direction } from "@/lib/risk/validate";

export type StrategyCode =
  | "trend_continuation"
  | "pullback_entry"
  | "breakout_retest"
  | "liquidity_sweep"
  | "range_bound"
  | "index_dip"
  | "crypto_breakout"
  | "gold_daily";

export type SetupProposal = {
  strategyCode: StrategyCode;
  direction: Direction;
  timeframe: Timeframe;
  entry: number;
  entryZoneLow: number;
  entryZoneHigh: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number | null;
  rewardRisk: number;
  confidence: number;
  invalidation: string;
  reasonCodes: string[];
  evidence: Record<string, unknown>;
};

export type StrategyContext = {
  candles: Partial<Record<Timeframe, Candle[]>>;
  evidence: Partial<Record<Timeframe, TimeframeEvidence>>;
  adxTrendMin: number;
  adxRangeMax: number;
  atrStopBuffer: number;
  minRewardRisk: number;
  now?: Date;
  /** Price decimals and smallest entry-zone half width of the market. Gold uses 3 and 0.2. */
  digits?: number;
  minZonePad?: number;
  /** Which target the minimum reward/risk is measured on. */
  rewardTarget?: "tp1" | "tp2";
};

export type StrategyOutcome = {
  strategyCode: StrategyCode;
  status: "setup" | "no_trade";
  proposal: SetupProposal | null;
  reasons: string[];
};

function closed(candles: Candle[] | undefined): Candle[] {
  return (candles ?? []).filter((candle) => candle.complete);
}

function last(candles: Candle[]): Candle | null {
  return candles.at(-1) ?? null;
}

function roundPrice(value: number, digits = 3): number {
  return Number(value.toFixed(digits));
}

/** A level inside a sentence, with the decimals of its market. */
function shownLevel(ctx: StrategyContext, value: number): string {
  return value.toFixed(ctx.digits === undefined ? 2 : ctx.digits);
}

function rr(direction: Direction, entry: number, stop: number, tp1: number): number | null {
  const risk = Math.abs(entry - stop);
  if (risk === 0) return null;
  const reward = direction === "LONG" ? tp1 - entry : entry - tp1;
  if (reward <= 0) return null;
  return reward / risk;
}

function targetsFromRisk(direction: Direction, entry: number, stop: number, extra?: number | null, digits?: number): {
  tp1: number;
  tp2: number;
  tp3: number | null;
} {
  const risk = Math.abs(entry - stop);
  const sign = direction === "LONG" ? 1 : -1;
  const tp1 = roundPrice(entry + sign * risk, digits);
  const tp2 = roundPrice(entry + sign * risk * 2, digits);
  let tp3: number | null = roundPrice(entry + sign * risk * 3, digits);
  if (extra !== null && extra !== undefined) {
    const beyond = direction === "LONG" ? extra > tp2 : extra < tp2;
    if (beyond) tp3 = roundPrice(extra, digits);
  }
  return { tp1, tp2, tp3 };
}

function zoneAround(price: number, atr: number, digits?: number, minPad = 0.2): { low: number; high: number } {
  const pad = Math.max(atr * 0.15, minPad);
  return { low: roundPrice(price - pad, digits), high: roundPrice(price + pad, digits) };
}

function confidenceScore(parts: boolean[]): number {
  const hits = parts.filter(Boolean).length;
  return Math.round((hits / parts.length) * 100);
}

function buildProposal(input: {
  strategyCode: StrategyCode;
  direction: Direction;
  timeframe: Timeframe;
  entry: number;
  stopLoss: number;
  atr: number;
  extraTarget?: number | null;
  invalidation: string;
  reasonCodes: string[];
  evidence: Record<string, unknown>;
  confidenceParts: boolean[];
  minRewardRisk: number;
  ctx: StrategyContext;
}): SetupProposal | null {
  const { tp1, tp2, tp3 } = targetsFromRisk(input.direction, input.entry, input.stopLoss, input.extraTarget, input.ctx.digits);
  const rewardRisk = rr(input.direction, input.entry, input.stopLoss, input.ctx.rewardTarget === "tp2" ? tp2 : tp1);
  if (rewardRisk === null || rewardRisk < input.minRewardRisk) return null;
  const zone = zoneAround(input.entry, input.atr, input.ctx.digits, input.ctx.minZonePad);
  return {
    strategyCode: input.strategyCode,
    direction: input.direction,
    timeframe: input.timeframe,
    entry: roundPrice(input.entry, input.ctx.digits),
    entryZoneLow: zone.low,
    entryZoneHigh: zone.high,
    stopLoss: roundPrice(input.stopLoss, input.ctx.digits),
    tp1,
    tp2,
    tp3,
    rewardRisk: Math.round(rewardRisk * 100) / 100,
    confidence: confidenceScore(input.confidenceParts),
    invalidation: input.invalidation,
    reasonCodes: input.reasonCodes,
    evidence: input.evidence,
  };
}

function noTrade(strategyCode: StrategyCode, reasons: string[]): StrategyOutcome {
  return { strategyCode, status: "no_trade", proposal: null, reasons };
}

export function evaluateTrendContinuation(ctx: StrategyContext): StrategyOutcome {
  const h4 = closed(ctx.candles.H4);
  const h1 = closed(ctx.candles.H1);
  const m15 = closed(ctx.candles.M15);
  const m5 = closed(ctx.candles.M5);
  const h4e = ctx.evidence.H4;
  const h1e = ctx.evidence.H1;
  const m15e = ctx.evidence.M15;
  if (!h4e || !h1e || !m15e || !last(h1) || !last(m15) || !last(m5)) {
    return noTrade("trend_continuation", ["missing_timeframe_data"]);
  }
  if (h1e.adx === null || h1e.adx < ctx.adxTrendMin) return noTrade("trend_continuation", ["adx_below_threshold"]);
  if (h1e.atr === null || m15e.atr === null) return noTrade("trend_continuation", ["atr_unavailable"]);
  const h4Event = detectStructureEvent(h4, confirmedSwings(h4), h4e.bias);
  if (h4Event?.kind === "CHOCH") return noTrade("trend_continuation", ["opposing_h4_choch"]);

  const longOk = h4e.bias === "bullish" && h1e.ema50 !== null && last(h1)!.close > h1e.ema50;
  const shortOk = h4e.bias === "bearish" && h1e.ema50 !== null && last(h1)!.close < h1e.ema50;
  if (!longOk && !shortOk) return noTrade("trend_continuation", ["h4_h1_trend_not_aligned"]);

  const direction: Direction = longOk ? "LONG" : "SHORT";
  const m15Last = last(m15)!;
  const emaZone = [m15e.ema20, m15e.ema50].filter((value): value is number => value !== null);
  if (!emaZone.length) return noTrade("trend_continuation", ["m15_ema_unavailable"]);
  const nearEma = emaZone.some((ema) => Math.abs(m15Last.close - ema) <= (m15e.atr ?? 0) * 0.8 || (m15Last.low <= ema && m15Last.high >= ema));
  if (!nearEma) return noTrade("trend_continuation", ["m15_not_in_pullback_zone"]);

  const m5Last = last(m5)!;
  const confirmed = direction === "LONG" ? m5Last.close > m5Last.open : m5Last.close < m5Last.open;
  if (!confirmed) return noTrade("trend_continuation", ["m5_confirmation_missing"]);

  const swings = confirmedSwings(m15);
  const swing = direction === "LONG" ? lastSwing(swings, "low") : lastSwing(swings, "high");
  if (!swing) return noTrade("trend_continuation", ["pullback_swing_unconfirmed"]);
  const buffer = (m15e.atr ?? h1e.atr) * ctx.atrStopBuffer;
  const stopLoss = direction === "LONG" ? swing.price - buffer : swing.price + buffer;
  const extra = direction === "LONG" ? h1e.lastSwingHigh : h1e.lastSwingLow;
  const proposal = buildProposal({
    strategyCode: "trend_continuation",
    direction,
    timeframe: "M15",
    entry: m5Last.close,
    stopLoss,
    atr: m15e.atr,
    extraTarget: extra,
    invalidation: direction === "LONG"
      ? `H1 close below pullback swing ${shownLevel(ctx, swing.price)}`
      : `H1 close above pullback swing ${shownLevel(ctx, swing.price)}`,
    reasonCodes: [
      direction === "LONG" ? "H4_BULLISH_STRUCTURE" : "H4_BEARISH_STRUCTURE",
      direction === "LONG" ? "H1_CLOSE_ABOVE_EMA50" : "H1_CLOSE_BELOW_EMA50",
      "ADX_TREND",
      "M15_PULLBACK_EMA",
      direction === "LONG" ? "M5_CONFIRM_LONG" : "M5_CONFIRM_SHORT",
    ],
    evidence: { h4: h4e, h1: h1e, m15: m15e, session: sessionLabel(ctx.now) },
    confidenceParts: [true, true, h1e.adx >= ctx.adxTrendMin, nearEma, confirmed, h4e.bias !== "neutral"],
    minRewardRisk: ctx.minRewardRisk,
    ctx,
  });
  if (!proposal) return noTrade("trend_continuation", ["reward_risk_below_minimum"]);
  return { strategyCode: "trend_continuation", status: "setup", proposal, reasons: proposal.reasonCodes };
}

export function evaluatePullbackEntry(ctx: StrategyContext): StrategyOutcome {
  const h1 = closed(ctx.candles.H1);
  const m15 = closed(ctx.candles.M15);
  const m5 = closed(ctx.candles.M5);
  const h1e = ctx.evidence.H1;
  const m15e = ctx.evidence.M15;
  if (!h1e || !m15e || !last(h1) || !last(m15) || m5.length < 3) {
    return noTrade("pullback_entry", ["missing_timeframe_data"]);
  }
  if (h1e.bias === "neutral" || h1e.ema20 === null || h1e.atr === null) {
    return noTrade("pullback_entry", ["h1_trend_not_established"]);
  }
  const h1Event = detectStructureEvent(h1, confirmedSwings(h1), h1e.bias);
  if (h1Event?.kind === "CHOCH") return noTrade("pullback_entry", ["h1_structure_break"]);

  const direction: Direction = h1e.bias === "bullish" ? "LONG" : "SHORT";
  const m15Last = last(m15)!;
  const inZone = m15Last.low <= h1e.ema20 && m15Last.high >= h1e.ema20;
  if (!inZone) return noTrade("pullback_entry", ["no_measured_pullback"]);
  const rejection = isRejectionCandle(m15Last, direction === "LONG" ? "support" : "resistance");
  if (!rejection) return noTrade("pullback_entry", ["m15_rejection_missing"]);

  const m5Swings = confirmedSwings(m5, 1, 1);
  const m5Bias = structureBias(m5Swings);
  const confirmed = direction === "LONG" ? m5Bias === "bullish" || last(m5)!.close > last(m5)!.open : m5Bias === "bearish" || last(m5)!.close < last(m5)!.open;
  if (!confirmed) return noTrade("pullback_entry", ["m5_confirmation_missing"]);

  const origin = direction === "LONG" ? (h1e.lastSwingLow ?? m15e.lastSwingLow) : (h1e.lastSwingHigh ?? m15e.lastSwingHigh);
  if (origin === null) return noTrade("pullback_entry", ["pullback_origin_missing"]);
  const buffer = h1e.atr * ctx.atrStopBuffer;
  const stopLoss = direction === "LONG" ? origin - buffer : origin + buffer;
  const proposal = buildProposal({
    strategyCode: "pullback_entry",
    direction,
    timeframe: "M15",
    entry: last(m5)!.close,
    stopLoss,
    atr: m15e.atr ?? h1e.atr,
    extraTarget: direction === "LONG" ? h1e.lastSwingHigh : h1e.lastSwingLow,
    invalidation: direction === "LONG" ? `H1 close through pullback origin ${shownLevel(ctx, origin)}` : `H1 close through pullback origin ${shownLevel(ctx, origin)}`,
    reasonCodes: [
      direction === "LONG" ? "H1_BULLISH_TREND" : "H1_BEARISH_TREND",
      "PULLBACK_EMA_ZONE",
      "M15_REJECTION",
      direction === "LONG" ? "M5_HIGHER_LOW" : "M5_LOWER_HIGH",
    ],
    evidence: { h1: h1e, m15: m15e, session: sessionLabel(ctx.now) },
    confidenceParts: [true, inZone, rejection, confirmed],
    minRewardRisk: ctx.minRewardRisk,
    ctx,
  });
  if (!proposal) return noTrade("pullback_entry", ["reward_risk_below_minimum"]);
  return { strategyCode: "pullback_entry", status: "setup", proposal, reasons: proposal.reasonCodes };
}

export function evaluateBreakoutRetest(ctx: StrategyContext): StrategyOutcome {
  const h1 = closed(ctx.candles.H1);
  const m15 = closed(ctx.candles.M15);
  const m5 = closed(ctx.candles.M5);
  const h1e = ctx.evidence.H1;
  const m15e = ctx.evidence.M15;
  if (!h1e || !m15e || h1.length < 12 || m15.length < 8 || !last(m5)) {
    return noTrade("breakout_retest", ["missing_timeframe_data"]);
  }
  // The range before the break: with the break candle inside it, no close could ever be outside.
  const bounds = rangeBounds(h1.slice(0, -2), 16);
  if (!bounds || h1e.atr === null) return noTrade("breakout_retest", ["range_unavailable"]);
  const breakCandle = h1.at(-2)!;
  const retest = last(h1)!;
  if (!breakCandle.complete || !retest.complete) return noTrade("breakout_retest", ["incomplete_break_candle"]);

  const bullBreak = breakCandle.close > bounds.high && retest.low <= bounds.high && retest.close > bounds.high;
  const bearBreak = breakCandle.close < bounds.low && retest.high >= bounds.low && retest.close < bounds.low;
  if (!bullBreak && !bearBreak) return noTrade("breakout_retest", ["no_closed_break_and_retest"]);
  if (bullBreak && retest.close < bounds.high) return noTrade("breakout_retest", ["retest_closed_back_inside"]);
  if (bearBreak && retest.close > bounds.low) return noTrade("breakout_retest", ["retest_closed_back_inside"]);

  const direction: Direction = bullBreak ? "LONG" : "SHORT";
  const m5Last = last(m5)!;
  const confirmed = direction === "LONG" ? m5Last.close > m5Last.open : m5Last.close < m5Last.open;
  if (!confirmed) return noTrade("breakout_retest", ["m5_confirmation_missing"]);

  const level = direction === "LONG" ? bounds.high : bounds.low;
  const buffer = h1e.atr * ctx.atrStopBuffer;
  const stopLoss = direction === "LONG" ? Math.min(retest.low, level) - buffer : Math.max(retest.high, level) + buffer;
  const proposal = buildProposal({
    strategyCode: "breakout_retest",
    direction,
    timeframe: "H1",
    entry: m5Last.close,
    stopLoss,
    atr: m15e.atr ?? h1e.atr,
    extraTarget: direction === "LONG" ? bounds.high + bounds.width : bounds.low - bounds.width,
    invalidation: direction === "LONG" ? `H1 close back below ${shownLevel(ctx, level)}` : `H1 close back above ${shownLevel(ctx, level)}`,
    reasonCodes: [
      direction === "LONG" ? "H1_BULL_BREAK" : "H1_BEAR_BREAK",
      "RETEST_HELD",
      direction === "LONG" ? "M5_CONFIRM_LONG" : "M5_CONFIRM_SHORT",
    ],
    evidence: { bounds, h1: h1e, session: sessionLabel(ctx.now) },
    confidenceParts: [true, confirmed, bounds.width > h1e.atr],
    minRewardRisk: ctx.minRewardRisk,
    ctx,
  });
  if (!proposal) return noTrade("breakout_retest", ["reward_risk_below_minimum"]);
  return { strategyCode: "breakout_retest", status: "setup", proposal, reasons: proposal.reasonCodes };
}

export function evaluateLiquiditySweep(ctx: StrategyContext): StrategyOutcome {
  const h1 = closed(ctx.candles.H1);
  const m15 = closed(ctx.candles.M15);
  const m5 = closed(ctx.candles.M5);
  const h1e = ctx.evidence.H1;
  const m15e = ctx.evidence.M15;
  if (!h1e || !m15e || h1e.atr === null || m15.length < 10 || m5.length < 6) {
    return noTrade("liquidity_sweep", ["missing_timeframe_data"]);
  }
  const swings = confirmedSwings(m15);
  const highs = swings.filter((swing) => swing.kind === "high").map((swing) => swing.price);
  const lows = swings.filter((swing) => swing.kind === "low").map((swing) => swing.price);
  const tolerance = h1e.atr * 0.15;
  const equalHighs = equalLevels(highs, tolerance);
  const equalLows = equalLevels(lows, tolerance);
  const sweepCandle = last(m15)!;
  const highPool = equalHighs.at(-1);
  const lowPool = equalLows.at(-1);
  const sweptHigh = Boolean(highPool && sweepCandle.high > Math.max(...highPool) && sweepCandle.close < Math.max(...highPool));
  const sweptLow = Boolean(lowPool && sweepCandle.low < Math.min(...lowPool) && sweepCandle.close > Math.min(...lowPool));
  if (!sweptHigh && !sweptLow) return noTrade("liquidity_sweep", ["no_sweep_close_back_inside"]);

  const direction: Direction = sweptLow ? "LONG" : "SHORT";
  const m5Event = detectStructureEvent(m5, confirmedSwings(m5, 1, 1), direction === "LONG" ? "bearish" : "bullish");
  if (!m5Event || m5Event.kind !== "CHOCH" || (direction === "LONG" ? m5Event.direction !== "bullish" : m5Event.direction !== "bearish")) {
    return noTrade("liquidity_sweep", ["m5_choch_missing"]);
  }
  const extreme = direction === "LONG" ? sweepCandle.low : sweepCandle.high;
  const buffer = h1e.atr * ctx.atrStopBuffer;
  const stopLoss = direction === "LONG" ? extreme - buffer : extreme + buffer;
  const proposal = buildProposal({
    strategyCode: "liquidity_sweep",
    direction,
    timeframe: "M15",
    entry: last(m5)!.close,
    stopLoss,
    atr: m15e.atr ?? h1e.atr,
    extraTarget: direction === "LONG" ? h1e.lastSwingHigh : h1e.lastSwingLow,
    invalidation: direction === "LONG" ? `Close below sweep low ${shownLevel(ctx, extreme)}` : `Close above sweep high ${shownLevel(ctx, extreme)}`,
    reasonCodes: [
      direction === "LONG" ? "EQUAL_LOWS_SWEPT" : "EQUAL_HIGHS_SWEPT",
      "CLOSE_BACK_INSIDE",
      "M5_CHOCH",
    ],
    evidence: { equalHighs, equalLows, sweep: sweepCandle.openTime, session: sessionLabel(ctx.now) },
    confidenceParts: [true, true, true, h1e.bias !== "neutral"],
    minRewardRisk: ctx.minRewardRisk,
    ctx,
  });
  if (!proposal) return noTrade("liquidity_sweep", ["reward_risk_below_minimum"]);
  return { strategyCode: "liquidity_sweep", status: "setup", proposal, reasons: proposal.reasonCodes };
}

export function evaluateRangeBound(ctx: StrategyContext): StrategyOutcome {
  const h1 = closed(ctx.candles.H1);
  const m15 = closed(ctx.candles.M15);
  const h1e = ctx.evidence.H1;
  const m15e = ctx.evidence.M15;
  if (!h1e || !m15e || h1e.adx === null || h1e.atr === null || !last(m15)) {
    return noTrade("range_bound", ["missing_timeframe_data"]);
  }
  if (h1e.adx > ctx.adxRangeMax) return noTrade("range_bound", ["adx_above_range_threshold"]);
  const bounds = rangeBounds(h1, 20);
  if (!bounds) return noTrade("range_bound", ["range_unavailable"]);
  if (bounds.width < h1e.atr * 1.2) return noTrade("range_bound", ["range_too_narrow"]);
  const h1Event = detectStructureEvent(h1, confirmedSwings(h1), h1e.bias);
  if (h1Event?.kind === "BOS") return noTrade("range_bound", ["confirmed_h1_break"]);

  const m15Last = last(m15)!;
  const nearLow = m15Last.low <= bounds.low + h1e.atr * 0.25;
  const nearHigh = m15Last.high >= bounds.high - h1e.atr * 0.25;
  if (!nearLow && !nearHigh) return noTrade("range_bound", ["price_not_at_range_edge"]);
  const direction: Direction = nearLow ? "LONG" : "SHORT";
  const rejection = isRejectionCandle(m15Last, direction === "LONG" ? "support" : "resistance");
  if (!rejection) return noTrade("range_bound", ["edge_rejection_missing"]);

  const buffer = h1e.atr * ctx.atrStopBuffer;
  const stopLoss = direction === "LONG" ? bounds.low - buffer : bounds.high + buffer;
  const mid = (bounds.high + bounds.low) / 2;
  const far = direction === "LONG" ? bounds.high : bounds.low;
  const entry = m15Last.close;
  const risk = Math.abs(entry - stopLoss);
  const tp1 = roundPrice(mid, ctx.digits);
  const rewardRisk = rr(direction, entry, stopLoss, ctx.rewardTarget === "tp2" ? far : tp1);
  if (rewardRisk === null || rewardRisk < ctx.minRewardRisk) return noTrade("range_bound", ["reward_risk_below_minimum"]);
  const zone = zoneAround(entry, m15e.atr ?? h1e.atr, ctx.digits, ctx.minZonePad);
  const proposal: SetupProposal = {
    strategyCode: "range_bound",
    direction,
    timeframe: "H1",
    entry: roundPrice(entry, ctx.digits),
    entryZoneLow: zone.low,
    entryZoneHigh: zone.high,
    stopLoss: roundPrice(stopLoss, ctx.digits),
    tp1,
    tp2: roundPrice(far, ctx.digits),
    tp3: null,
    rewardRisk: Math.round(rewardRisk * 100) / 100,
    confidence: confidenceScore([h1e.adx <= ctx.adxRangeMax, nearLow || nearHigh, rejection, bounds.width >= h1e.atr * 1.2]),
    invalidation: direction === "LONG" ? `H1 close below range low ${shownLevel(ctx, bounds.low)}` : `H1 close above range high ${shownLevel(ctx, bounds.high)}`,
    reasonCodes: ["ADX_RANGE", direction === "LONG" ? "RANGE_LOW_REJECTION" : "RANGE_HIGH_REJECTION"],
    evidence: { bounds, h1: h1e, session: sessionLabel(ctx.now) },
  };
  void risk;
  return { strategyCode: "range_bound", status: "setup", proposal, reasons: proposal.reasonCodes };
}

export const STRATEGY_EVALUATORS = [
  evaluateTrendContinuation,
  evaluatePullbackEntry,
  evaluateBreakoutRetest,
  evaluateLiquiditySweep,
  evaluateRangeBound,
] as const;

export function buildStrategyContext(
  candles: Partial<Record<Timeframe, Candle[]>>,
  settings: Pick<StrategyContext, "adxTrendMin" | "adxRangeMax" | "atrStopBuffer" | "minRewardRisk" | "digits" | "minZonePad" | "rewardTarget">,
  now?: Date,
): StrategyContext {
  const evidence: Partial<Record<Timeframe, TimeframeEvidence>> = {};
  for (const timeframe of ["D1", "H4", "H1", "M15", "M5"] as Timeframe[]) {
    if (candles[timeframe]?.length) evidence[timeframe] = analyzeCandles(timeframe, candles[timeframe]!);
  }
  return { candles, evidence, now, ...settings };
}

export function runStrategies(ctx: StrategyContext): StrategyOutcome[] {
  return STRATEGY_EVALUATORS.map((evaluate) => evaluate(ctx));
}

export function conflictingSetups(outcomes: StrategyOutcome[]): boolean {
  const directions = new Set(outcomes.filter((outcome) => outcome.proposal).map((outcome) => outcome.proposal!.direction));
  return directions.has("LONG") && directions.has("SHORT");
}
