import type { CalendarEvent } from "@/lib/market/types";
import { validateSignal, type SignalDraft, type ValidationResult } from "@/lib/risk/validate";

export type OpenSignalRef = {
  direction: "LONG" | "SHORT";
  status: string;
  entry: number;
};

export type GateInput = {
  draft: SignalDraft;
  minRewardRisk: number;
  spread: number | null;
  maxSpread: number;
  stale: boolean;
  candleIssues: string[];
  killSwitch: boolean;
  openSignals: OpenSignalRef[];
  maxConcurrent: number;
  atr: number | null;
  minAtr: number;
  maxAtr: number;
  quoteDisagreement: boolean;
  calendarAvailable: boolean;
  calendarEvents: CalendarEvent[];
  newsBlackoutMinutesBefore: number;
  newsBlackoutMinutesAfter: number;
  now?: Date;
  strategyConflict: boolean;
  /** Signals of the same side closer than this are duplicates. */
  duplicateDistance?: number;
  /** The strategy's own reward/risk, when it is not measured on TP1. */
  rewardRisk?: number | null;
  /** The spread may take at most this share of the stop distance. */
  maxSpreadShare?: number;
  /** The stop must be at least this far away. Null when the H1 range is unknown. */
  minStopDistance?: number | null;
  /** The market already sent a signal in this clock hour. */
  sentThisHour?: boolean;
};

/** A stop inside the spread or inside normal hourly noise is hit by chance, whatever the direction. */
export function stopProblems(input: Pick<GateInput, "draft" | "spread" | "maxSpreadShare" | "minStopDistance">): string[] {
  const distance = Math.abs(input.draft.entry - input.draft.stopLoss);
  const reasons: string[] = [];
  if (input.maxSpreadShare !== undefined && input.spread !== null && input.spread > distance * input.maxSpreadShare) reasons.push("spread takes too much of the stop distance");
  if (input.minStopDistance != null && distance < input.minStopDistance) reasons.push("stop is closer than the normal hourly range");
  return reasons;
}

const OPEN_STATUSES = new Set([
  "DRAFT",
  "VALIDATING",
  "PENDING_APPROVAL",
  "PENDING_ENTRY",
  "ACTIVE",
  "TP1_HIT",
  "TP2_HIT",
  "BREAK_EVEN",
]);

export function isOpenSignalStatus(status: string): boolean {
  return OPEN_STATUSES.has(status);
}

export function findNewsBlackout(
  events: CalendarEvent[],
  now: Date,
  beforeMinutes: number,
  afterMinutes: number,
): CalendarEvent | null {
  const ts = now.getTime();
  for (const event of events) {
    if (event.importance && event.importance.toLowerCase() !== "high") continue;
    const eventTs = Date.parse(event.time);
    if (!Number.isFinite(eventTs)) continue;
    const start = eventTs - beforeMinutes * 60_000;
    const end = eventTs + afterMinutes * 60_000;
    if (ts >= start && ts <= end) return event;
  }
  return null;
}

export function duplicateOrConflict(draft: SignalDraft, open: OpenSignalRef[], distance = 1.5): { duplicate: boolean; conflict: boolean } {
  const live = open.filter((signal) => isOpenSignalStatus(signal.status));
  const duplicate = live.some((signal) => signal.direction === draft.direction && Math.abs(signal.entry - draft.entry) <= distance);
  const conflict = live.some((signal) => signal.direction !== draft.direction);
  return { duplicate, conflict };
}

export function volatilitySane(atr: number | null, minAtr: number, maxAtr: number): boolean {
  return atr !== null && Number.isFinite(atr) && atr >= minAtr && atr <= maxAtr;
}

export function validatePublicationGate(input: GateInput): ValidationResult {
  const now = input.now ?? new Date();
  const overlap = duplicateOrConflict(input.draft, input.openSignals, input.duplicateDistance);
  const base = validateSignal({
    draft: input.draft,
    rewardRisk: input.rewardRisk ?? null,
    minRewardRisk: input.minRewardRisk,
    spread: input.spread,
    maxSpread: input.maxSpread,
    stale: input.stale,
    candleIssues: input.candleIssues,
    killSwitch: input.killSwitch,
    openSignals: input.openSignals.filter((signal) => isOpenSignalStatus(signal.status)).length,
    maxConcurrent: input.maxConcurrent,
    duplicate: overlap.duplicate,
  });
  const reasons = [...base.reasons];
  if (!volatilitySane(input.atr, input.minAtr, input.maxAtr)) reasons.push("volatility is outside configured ATR limits");
  if (overlap.conflict) reasons.push("conflicting active signal in the opposite direction");
  reasons.push(...stopProblems(input));
  if (input.sentThisHour) reasons.push("this market already sent a signal in this hour");
  if (input.strategyConflict) reasons.push("strategies disagree on direction");
  if (input.quoteDisagreement) reasons.push("providers disagree beyond tolerance");
  if (!input.calendarAvailable) reasons.push("news calendar unavailable");
  const blackout = input.calendarAvailable
    ? findNewsBlackout(input.calendarEvents, now, input.newsBlackoutMinutesBefore, input.newsBlackoutMinutesAfter)
    : null;
  if (blackout) reasons.push(`news blackout around ${blackout.name}`);

  if (reasons.length === 0) return { status: "APPROVED", reasons, rewardRisk: base.rewardRisk };
  const reviewOnly = reasons.every((reason) =>
    reason.includes("gap ")
    || reason.includes("disagree")
    || reason.includes("unavailable")
    || reason.includes("strategies disagree"),
  );
  return { status: reviewOnly ? "NEEDS_REVIEW" : "REJECTED", reasons, rewardRisk: base.rewardRisk };
}
