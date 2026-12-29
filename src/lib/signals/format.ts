import { escapeHtml, formatPrice } from "@/lib/bot/format";
import { formatAbsoluteTime } from "@/lib/format/time";
import type { SignalRow } from "@/lib/signals/store";

export function formatSignalPost(input: {
  signal: SignalRow;
  targets: Array<{ index: number; price: number }>;
  brand?: string;
}): string {
  const signal = input.signal;
  const tp = (index: number) => input.targets.find((target) => target.index === index)?.price ?? null;
  const zone = signal.entry_zone_low && signal.entry_zone_high
    ? `${formatPrice(Number(signal.entry_zone_low))} – ${formatPrice(Number(signal.entry_zone_high))}`
    : formatPrice(Number(signal.entry));
  return [
    `<b>${escapeHtml(input.brand ?? "TELES FX V3")}</b>`,
    `<b>XAUUSD · ${escapeHtml(signal.direction)}</b>`,
    `ID <code>${escapeHtml(signal.public_id)}</code>`,
    `Timeframe: ${escapeHtml(signal.timeframe)} · ${escapeHtml(signal.strategy_code)}`,
    `Entry zone: <code>${zone}</code>`,
    `Stop loss: <code>${formatPrice(Number(signal.stop_loss))}</code>`,
    `TP1: <code>${formatPrice(tp(1))}</code>  TP2: <code>${formatPrice(tp(2))}</code>  TP3: <code>${formatPrice(tp(3))}</code>`,
    `Reward/risk: <code>${signal.reward_risk ?? "unavailable"}</code>`,
    signal.confidence ? `Confidence: <code>${signal.confidence}</code>` : null,
    signal.invalidation ? `Invalidation: ${escapeHtml(signal.invalidation)}` : null,
    signal.analysis_summary ? `\n${escapeHtml(signal.analysis_summary)}` : null,
    `Data time: <code>${escapeHtml(formatAbsoluteTime(String(signal.data_timestamp)) ?? "time unavailable")}</code>`,
    `Source: ${escapeHtml(signal.provider_code)}`,
    "",
    "Research signal only. Not an order and not a promise of profit.",
  ].filter((line) => line !== null).join("\n");
}

export function formatResultPost(input: {
  signal: SignalRow;
  status: string;
  price: number | null;
  eventKey?: string;
  eventPips?: number;
  eventR?: number | null;
}): string {
  const arm = input.eventKey?.startsWith("be-arm:");
  const label = arm ? "STOP MOVED TO ENTRY · trade remains open" : input.status;
  return [
    `<b>TELES FX V3 · result</b>`,
    `<code>${escapeHtml(input.signal.public_id)}</code> · ${escapeHtml(input.signal.direction)} · ${escapeHtml(label)}`,
    `Entry <code>${formatPrice(Number(input.signal.entry))}</code>  Level <code>${formatPrice(input.price)}</code>`,
    !arm && Number.isFinite(input.eventPips ?? (input.signal.pips == null ? NaN : Number(input.signal.pips))) ? `Recorded level pips: <code>${input.eventPips ?? input.signal.pips}</code>` : null,
    !arm && (input.eventR ?? input.signal.r_multiple) != null ? `R: <code>${input.eventR ?? input.signal.r_multiple}</code>` : null,
    "Outcome recorded from stored candles. Ambiguous prints stay under review.",
  ].filter((line) => line !== null).join("\n");
}

export function formatApprovalCard(input: {
  signal: SignalRow;
  targets: Array<{ index: number; price: number }>;
  reasons?: string[];
}): string {
  return [
    "<b>Pending approval</b>",
    formatSignalPost({ signal: input.signal, targets: input.targets }),
    input.reasons?.length ? `Gate: ${escapeHtml(input.reasons.join("; "))}` : "Validation: APPROVED",
    "Approve publishes only if publication is enabled and the gate still passes.",
  ].join("\n");
}
