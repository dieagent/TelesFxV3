import type { Candle } from "@/lib/market/types";

export type SignalState =
  | "DRAFT"
  | "VALIDATING"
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
  targets: Array<{ index: number; price: number; hit: boolean }>;
  expiresAt?: string | null;
};

export type MonitorEvent = {
  key: string;
  toStatus: SignalState;
  price: number;
  ambiguous?: boolean;
};

function touched(candle: Candle, price: number): boolean {
  return candle.low <= price && candle.high >= price;
}

export function monitorCandle(signal: MonitoredSignal, candle: Candle, now = new Date()): MonitorEvent[] {
  if (["CLOSED", "EXPIRED", "CANCELLED", "INVALIDATED", "STOP_LOSS_HIT", "AMBIGUOUS"].includes(signal.status)) {
    return [];
  }
  if (signal.expiresAt && Date.parse(signal.expiresAt) <= now.getTime() && signal.status === "PENDING_ENTRY") {
    return [{ key: `expired:${candle.openTime}`, toStatus: "EXPIRED", price: candle.close }];
  }

  const events: MonitorEvent[] = [];
  let status = signal.status;

  if (status === "PENDING_ENTRY" && touched(candle, signal.entry)) {
    status = "ACTIVE";
    events.push({ key: `entry:${candle.openTime}`, toStatus: "ACTIVE", price: signal.entry });
  }
  if (status === "PENDING_ENTRY") return events;

  const stopTouched = touched(candle, signal.stopLoss);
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
    return [...events, { key: `sl:${candle.openTime}`, toStatus: "STOP_LOSS_HIT", price: signal.stopLoss }];
  }
  if (nextTarget) {
    const toStatus = (`TP${nextTarget.index}_HIT` as SignalState);
    events.push({ key: `tp${nextTarget.index}:${candle.openTime}`, toStatus, price: nextTarget.price });
    const remaining = signal.targets.filter((target) => !target.hit && target.index !== nextTarget.index);
    if (remaining.length === 0) {
      events.push({ key: `closed:${candle.openTime}`, toStatus: "CLOSED", price: nextTarget.price });
    }
  }
  return events;
}
