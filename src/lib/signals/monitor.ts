import { emitDeskEvent, type DeskEventType } from "@/lib/events";
import { loadStoredCandlesAfter } from "@/lib/market/store";
import type { Candle } from "@/lib/market/types";
import { applyMonitorEvents, monitorCandle, type MonitoredSignal, type SignalState } from "@/lib/signals/lifecycle";
import { publishSignalUpdate } from "@/lib/signals/publisher";
import { loadSignalSettings } from "@/lib/signals/settings";
import { persistClosedMetrics } from "@/lib/signals/stats";
import {
  loadMonitorableSignals,
  loadTargets,
  markTargetHit,
  transitionSignal,
  type SignalRow,
} from "@/lib/signals/store";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { sql } from "@/lib/db";

function eventTypeFor(status: SignalState): DeskEventType {
  if (status === "ACTIVE") return "signal.entry";
  if (status === "TP1_HIT") return "signal.tp1";
  if (status === "TP2_HIT") return "signal.tp2";
  if (status === "TP3_HIT") return "signal.tp3";
  if (status === "STOP_LOSS_HIT") return "signal.sl";
  if (status === "BREAK_EVEN") return "signal.breakeven";
  if (status === "EXPIRED") return "signal.expired";
  if (status === "INVALIDATED") return "signal.invalidated";
  if (status === "AMBIGUOUS") return "signal.ambiguous";
  if (status === "CLOSED") return "signal.closed";
  return "monitor.tick";
}

function toMonitored(signal: SignalRow, targets: Array<{ index: number; price: number; hit: boolean }>, breakEvenAfterTp1: boolean): MonitoredSignal {
  return {
    direction: signal.direction,
    status: signal.status,
    entry: Number(signal.entry),
    stopLoss: Number(signal.stop_loss),
    originalStopLoss: Number(signal.original_stop_loss ?? signal.stop_loss),
    entryZoneLow: signal.entry_zone_low === null ? null : Number(signal.entry_zone_low),
    entryZoneHigh: signal.entry_zone_high === null ? null : Number(signal.entry_zone_high),
    targets,
    expiresAt: signal.expires_at,
    breakEvenAfterTp1,
    breakEvenApplied: signal.break_even_applied,
  };
}

export async function monitorOpenSignals(options?: {
  candles?: Candle[];
  transport?: TelegramTransport | null;
  now?: Date;
}): Promise<{ processed: number; events: number }> {
  const settings = await loadSignalSettings();
  const signals = await loadMonitorableSignals();
  let eventsWritten = 0;
  const now = options?.now ?? new Date();

  for (const signal of signals) {
    const candles = options?.candles
      ?? await loadStoredCandlesAfter("M15", signal.last_monitored_open_time, 200);
    let targets = await loadTargets(signal.id);
    let monitored = toMonitored(signal, targets, settings.breakEvenAfterTp1);
    for (const candle of candles) {
      const events = monitorCandle(monitored, candle, now);
      for (const event of events) {
        const wrote = await transitionSignal(signal, event.toStatus, event.key, event.price, {
          candleOpenTime: candle.openTime,
          high: candle.high,
          low: candle.low,
          close: candle.close,
          ambiguous: event.ambiguous ?? false,
        });
        if (!wrote) continue;
        eventsWritten += 1;
        if (event.targetIndex) await markTargetHit(signal.id, event.targetIndex);
        if (event.key.startsWith("be-arm:")) {
          await sql("update signals set break_even_applied = true, stop_loss = entry, status = $2 where id = $1", [signal.id, "BREAK_EVEN"]);
          signal.break_even_applied = true;
          signal.stop_loss = signal.entry;
          signal.status = "BREAK_EVEN";
        }
        await emitDeskEvent({
          type: eventTypeFor(event.toStatus),
          entity: "signal",
          entityId: signal.public_id,
          payload: { status: event.toStatus, price: event.price, candle: candle.openTime },
        });
        if (["ACTIVE", "TP1_HIT", "TP2_HIT", "TP3_HIT", "STOP_LOSS_HIT", "BREAK_EVEN", "EXPIRED", "AMBIGUOUS", "CLOSED"].includes(event.toStatus)) {
          await publishSignalUpdate(signal, event.toStatus, event.price, options?.transport ?? null);
        }
        if (["STOP_LOSS_HIT", "CLOSED", "BREAK_EVEN", "TP3_HIT"].includes(event.toStatus) && !event.key.startsWith("be-arm:")) {
          await persistClosedMetrics(
            signal.id,
            signal.direction,
            Number(signal.entry),
            Number(signal.original_stop_loss ?? signal.stop_loss),
            event.price,
            event.toStatus === "TP3_HIT" ? "CLOSED" : event.toStatus,
          );
        }
      }
      monitored = applyMonitorEvents(monitored, events);
      targets = monitored.targets;
      await sql("update signals set last_monitored_open_time = $2 where id = $1", [signal.id, candle.openTime]);
      signal.last_monitored_open_time = candle.openTime;
      if (["CLOSED", "EXPIRED", "CANCELLED", "INVALIDATED", "STOP_LOSS_HIT", "AMBIGUOUS"].includes(monitored.status)) break;
      if (monitored.status === "BREAK_EVEN" && events.some((event) => event.key.startsWith("be:"))) break;
    }
  }

  await emitDeskEvent({
    type: "monitor.tick",
    payload: { signals: signals.length, events: eventsWritten },
  });
  return { processed: signals.length, events: eventsWritten };
}
