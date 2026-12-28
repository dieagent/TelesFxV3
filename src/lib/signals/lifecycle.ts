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
    if (touched(candle, signal.originalStopLoss ?? signal.stopLoss)) {
      return [{ key: `invalidated:${candle.openTime}`, toStatus: "INVALIDATED", price: candle.close }];
    }
    return events;
  }

  const stopTouched = touched(candle, stopLoss);
  const nextTarget = signal.targets.find((target) => !target.hit && touched(candle, target.price));
  if (stopTouched && nextTarget) {
    return [{
      key: `ambiguous:${candle.openTime}`,
      toStatus: "AMBIGUOUS",
      price: candle.close,
      ambiguous: true,
    }];
  }
  if (stopTouched) {
    if (breakEvenApplied && Math.abs(stopLoss - signal.entry) < 1e-9) {
      return [...events, { key: `be:${candle.openTime}`, toStatus: "BREAK_EVEN", price: signal.entry }];
    }
    return [...events, { key: `sl:${candle.openTime}`, toStatus: "STOP_LOSS_HIT", price: stopLoss }];
  }
  if (nextTarget) {
    const toStatus = (`TP${nextTarget.index}_HIT` as SignalState);
    events.push({ key: `tp${nextTarget.index}:${candle.openTime}`, toStatus, price: nextTarget.price, targetIndex: nextTarget.index });
    const remaining = signal.targets.filter((target) => !target.hit && target.index !== nextTarget.index);
    if (nextTarget.index === 1 && signal.breakEvenAfterTp1 && !breakEvenApplied) {
      breakEvenApplied = true;
      stopLoss = signal.entry;
      events.push({ key: `be-arm:${candle.openTime}`, toStatus: "BREAK_EVEN", price: signal.entry });
      status = "BREAK_EVEN";
    } else {
      status = toStatus;
    }
    if (remaining.length === 0) {
      events.push({ key: `closed:${candle.openTime}`, toStatus: "CLOSED", price: nextTarget.price });
    }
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
