import type { Candle } from "@/lib/market/types";

export type SignalState =
  | "DRAFT"
  | "VALIDATING"
  | "PENDING_APPROVAL"
  | "PENDING_ENTRY"
  | "ACTIVE"
  | "TP1_HIT"
  | "TP2_HIT"
  | "TP3_HIT"
  | "BREAK_EVEN"
  | "STOP_LOSS_HIT"
  | "CLOSED"
  | "EXPIRED"
  | "CANCELLED"
  | "INVALIDATED"
  | "AMBIGUOUS";

export type MonitoredSignal = {
  direction: "LONG" | "SHORT";
  status: SignalState;
  entry: number;
  stopLoss: number;
  originalStopLoss?: number;
  entryZoneLow?: number | null;
  entryZoneHigh?: number | null;
  targets: Array<{ index: number; price: number; hit: boolean }>;
  expiresAt?: string | null;
  breakEvenAfterTp1?: boolean;
  breakEvenApplied?: boolean;
  /** The signal closes at the market price of the first candle that ends after this time. */
  closeAfter?: string | null;
  /** Exit on strength: the rest closes at the market price of the first candle that ends after this time. */
  closeOnStrengthAt?: string | null;
};

export type MonitorEvent = {
  key: string;
  toStatus: SignalState;
  price: number;
  ambiguous?: boolean;
  targetIndex?: number;
};

function touched(candle: Candle, price: number): boolean {
  return candle.low <= price && candle.high >= price;
}

/** A level also counts as reached when the price jumped over it, for example after a weekend. */
function reachedStop(signal: MonitoredSignal, candle: Candle, stop: number): boolean {
  return signal.direction === "LONG" ? candle.low <= stop : candle.high >= stop;
}

function reachedTarget(signal: MonitoredSignal, candle: Candle, target: number): boolean {
  return signal.direction === "LONG" ? candle.high >= target : candle.low <= target;
}

/** Opening past the stop means the exit is the opening price, not the better stop price. */
function openedPastStop(signal: MonitoredSignal, candle: Candle, stop: number): boolean {
  return signal.direction === "LONG" ? candle.open < stop : candle.open > stop;
}

function overlapsZone(candle: Candle, low: number, high: number): boolean {
  return candle.low <= high && candle.high >= low;
}

function entryTouched(signal: MonitoredSignal, candle: Candle): boolean {
  if (signal.entryZoneLow != null && signal.entryZoneHigh != null) {
    return overlapsZone(candle, signal.entryZoneLow, signal.entryZoneHigh);
  }
  return touched(candle, signal.entry);
}

const TERMINAL = ["CLOSED", "EXPIRED", "CANCELLED", "INVALIDATED", "STOP_LOSS_HIT", "AMBIGUOUS"];

export function monitorCandle(signal: MonitoredSignal, candle: Candle, now = new Date()): MonitorEvent[] {
  if ((TERMINAL as string[]).includes(signal.status) || signal.status === "TP3_HIT") {
    return [];
  }
  if (signal.expiresAt && Date.parse(signal.expiresAt) <= now.getTime() && signal.status === "PENDING_ENTRY") {
    return [{ key: `expired:${candle.openTime}`, toStatus: "EXPIRED", price: candle.close }];
  }

  const events: MonitorEvent[] = [];
  let status: SignalState = signal.status;
  let stopLoss = signal.stopLoss;
  let breakEvenApplied = Boolean(signal.breakEvenApplied);

  if (status === "PENDING_ENTRY" && entryTouched(signal, candle)) {
    status = "ACTIVE";
    events.push({ key: `entry:${candle.openTime}`, toStatus: "ACTIVE", price: signal.entry });
  }
  if (status === "PENDING_ENTRY") {
    if (reachedStop(signal, candle, signal.originalStopLoss ?? signal.stopLoss)) {
      return [{ key: `invalidated:${candle.openTime}`, toStatus: "INVALIDATED", price: candle.close }];
    }
    return events;
  }

  const stopTouched = reachedStop(signal, candle, stopLoss);
  const jumped = signal.status !== "PENDING_ENTRY" && openedPastStop(signal, candle, stopLoss);
  const remaining = signal.targets.filter((target) => !target.hit).sort((a,b) => a.index-b.index);
  const hit = remaining.filter((target) => reachedTarget(signal, candle, target.price));
  const ambiguous = () : MonitorEvent[] => [{ key: `ambiguous:${candle.openTime}`, toStatus: "AMBIGUOUS", price: candle.close, ambiguous: true }];
  const entryAtOpen = candle.open >= (signal.entryZoneLow ?? signal.entry) && candle.open <= (signal.entryZoneHigh ?? signal.entry);
  if ((stopTouched && hit.length && !jumped) || (signal.status === "PENDING_ENTRY" && !entryAtOpen && (stopTouched || hit.length))) return ambiguous();
  if (stopTouched) {
    if (breakEvenApplied && Math.abs(stopLoss - signal.entry) < 1e-9) {
      return [...events, { key: `be:${candle.openTime}`, toStatus: "BREAK_EVEN", price: jumped ? candle.open : signal.entry }];
    }
    return [...events, { key: `sl:${candle.openTime}`, toStatus: "STOP_LOSS_HIT", price: jumped ? candle.open : stopLoss }];
  }
  if (hit.some((target, i) => target.index !== remaining[i]?.index)) return ambiguous();
  for (const target of hit) {
    const toStatus = (`TP${target.index}_HIT` as SignalState);
    events.push({ key: `tp${target.index}:${candle.openTime}`, toStatus, price: target.price, targetIndex: target.index });
    if (target.index === 1 && signal.breakEvenAfterTp1 && !breakEvenApplied) {
      // OHLC cannot establish a retrace's order relative to TP1.
      if (touched(candle, signal.entry)) return [...events, ...ambiguous()];
      if (hit.length === remaining.length) continue;
      breakEvenApplied = true;
      stopLoss = signal.entry;
      events.push({ key: `be-arm:${candle.openTime}`, toStatus: "BREAK_EVEN", price: signal.entry });
    }
  }
  if (hit.length && hit.length === remaining.length) {
    events.push({ key: `closed:${candle.openTime}`, toStatus: "CLOSED", price: hit.at(-1)!.price });
  }
  const strengthDue = Boolean(signal.closeOnStrengthAt && Date.parse(signal.closeOnStrengthAt) <= now.getTime());
  const timeDue = Boolean(signal.closeAfter && Date.parse(signal.closeAfter) <= now.getTime());
  if (!hit.length && (strengthDue || timeDue)) {
    events.push({ key: `${strengthDue && !timeDue ? "strength" : "time"}:${candle.openTime}`, toStatus: "CLOSED", price: candle.close });
  }
  void status;
  return events;
}

export function applyMonitorEvents(signal: MonitoredSignal, events: MonitorEvent[]): MonitoredSignal {
  const next: MonitoredSignal = {
    ...signal,
    targets: signal.targets.map((target) => ({ ...target })),
  };
  for (const event of events) {
    next.status = event.toStatus;
    if (event.targetIndex) {
      const target = next.targets.find((item) => item.index === event.targetIndex);
      if (target) target.hit = true;
    }
    if (event.key.startsWith("be-arm:")) {
      next.breakEvenApplied = true;
      next.stopLoss = next.entry;
    }
  }
  return next;
}
