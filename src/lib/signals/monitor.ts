import { emitDeskEvent, type DeskEventType } from "@/lib/events";
import { strengthExitTime } from "@/lib/analysis/swing";
import { loadStoredCandlesAfter } from "@/lib/market/store";
import type { Candle } from "@/lib/market/types";
import { applyMonitorEvents, monitorCandle, type MonitoredSignal, type SignalState } from "@/lib/signals/lifecycle";
import { publishSignalUpdate } from "@/lib/signals/publisher";
import { loadSignalSettings } from "@/lib/signals/settings";
import { persistClosedMetrics } from "@/lib/signals/stats";
import {
  loadMonitorableSignals,
  loadSignalById,
  loadTargets,
  markTargetHit,
  transitionSignal,
  type SignalRow,
} from "@/lib/signals/store";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { safeErrorMessage } from "@/lib/telegram/redact";
import { sql, withTransaction } from "@/lib/db";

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

type DailyPlan = { keepStop?: boolean; closeAfter?: string; closeOnStrength?: boolean; day?: string };

export function toMonitored(signal: SignalRow, targets: Array<{ index: number; price: number; hit: boolean }>, breakEvenAfterTp1: boolean, closeOnStrengthAt: string | null = null): MonitoredSignal {
  const plan = signal.source_evidence as DailyPlan | null | undefined;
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
    breakEvenAfterTp1: breakEvenAfterTp1 && plan?.keepStop !== true,
    closeAfter: plan?.closeAfter ?? null,
    closeOnStrengthAt,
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

  for (const signal of signals) try {
    const cursor = signal.published_at && signal.last_monitored_open_time && new Date(signal.last_monitored_open_time).getTime() > new Date(signal.published_at).getTime() ? signal.last_monitored_open_time : signal.published_at;
    if (!cursor) continue;
    const duration = 15 * 60_000;
    const source = options?.candles ?? await loadStoredCandlesAfter("M15", cursor, 200, signal.symbol);
    const candles = [...new Map(source.filter(c => c.complete && c.timeframe === "M15" && Date.parse(c.openTime) > Date.parse(String(cursor)) && Date.parse(c.openTime) + duration <= now.getTime()).map(c => [c.openTime,c])).values()].sort((a,b) => Date.parse(a.openTime)-Date.parse(b.openTime));
    const plan = signal.source_evidence as DailyPlan | null | undefined;
    let strengthAt: string | null = null;
    if (plan?.closeOnStrength && plan.day && signal.direction === "LONG") {
      const daily = await loadStoredCandlesAfter("D1", new Date(Date.parse(plan.day) - 1).toISOString(), 30, signal.symbol);
      strengthAt = strengthExitTime(daily, plan.day);
    }
    let monitored = toMonitored(signal, await loadTargets(signal.id), settings.breakEvenAfterTp1, strengthAt);
    for (const candle of candles) {
      const eventTime = new Date(Date.parse(candle.openTime) + duration);
      const events = monitorCandle(monitored, candle, eventTime);
      await withTransaction(async () => {
        for (const event of events) {
          const price = event.ambiguous || event.toStatus === "EXPIRED" || event.toStatus === "INVALIDATED" ? null : event.price;
          if (!(await transitionSignal(signal, event.toStatus, event.key, price, { candleOpenTime: candle.openTime, high: candle.high, low: candle.low, close: candle.close, ambiguous: event.ambiguous ?? false }))) continue;
          eventsWritten += 1;
          if (event.targetIndex) await markTargetHit(signal.id, event.targetIndex);
          if (event.key.startsWith("be-arm:")) {
            await sql("update signals set break_even_applied = true, stop_loss = entry where id = $1", [signal.id]);
            signal.break_even_applied = true;
            signal.stop_loss = signal.entry;
          }
          const finalTarget = Boolean(event.targetIndex && events.some(e => e.toStatus === "CLOSED") && event.targetIndex === Math.max(...monitored.targets.map(t=>t.index)));
          if (price !== null && (finalTarget || (event.toStatus === "CLOSED" && !events.some(e => e.targetIndex)) || event.toStatus === "STOP_LOSS_HIT" || event.key.startsWith("be:"))) {
            await persistClosedMetrics(signal.id, signal.direction, Number(signal.entry), Number(signal.original_stop_loss ?? signal.stop_loss), price, finalTarget ? "CLOSED" : event.toStatus);
          }
          await emitDeskEvent({ type: eventTypeFor(event.toStatus), entity: "signal", entityId: signal.public_id, payload: { status: event.toStatus, price, candle: candle.openTime } });
          if (event.toStatus !== "CLOSED" || !events.some(e => e.targetIndex)) {
            const refreshed = await loadSignalById(signal.id);
            await publishSignalUpdate(refreshed ?? signal, event.toStatus, price, options?.transport ?? null, event.key);
          }
        }
        await sql("update signals set last_monitored_open_time = $2 where id = $1", [signal.id, candle.openTime]);
      });
      monitored = applyMonitorEvents(monitored, events);
      if (["CLOSED", "EXPIRED", "CANCELLED", "INVALIDATED", "STOP_LOSS_HIT", "AMBIGUOUS"].includes(monitored.status) || events.some(event => event.key.startsWith("be:"))) break;
    }
    if ((options?.candles || source.length < 200) && monitored.status === "PENDING_ENTRY" && signal.expires_at && Date.parse(String(signal.expires_at)) <= now.getTime()) {
      const key = `expired:${new Date(signal.expires_at).toISOString()}`;
      await withTransaction(async () => {
        if (!(await transitionSignal(signal, "EXPIRED", key, null, { reason: "entry validity elapsed" }))) return;
        eventsWritten += 1;
        await emitDeskEvent({ type: "signal.expired", entity: "signal", entityId: signal.public_id, payload: { reason: "entry validity elapsed" } });
        await publishSignalUpdate(signal, "EXPIRED", null, options?.transport ?? null, key);
      });
    }
  } catch (error) {
    // One broken signal must not stop the results of the others.
    await enqueueOwnerLog("errors", `Signal ${signal.public_id} could not be checked: ${safeErrorMessage(error)}`);
  }

  await emitDeskEvent({
    type: "monitor.tick",
    payload: { signals: signals.length, events: eventsWritten },
  });
  return { processed: signals.length, events: eventsWritten };
}
