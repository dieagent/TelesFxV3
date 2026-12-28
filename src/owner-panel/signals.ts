import { renderCandleChart } from "@/lib/charts/render";
import { loadQuote } from "@/lib/market/service";
import { loadStoredCandles } from "@/lib/market/store";
import { levelsOrdered, rewardRisk } from "@/lib/risk/validate";
import { approveSignal, editSignalLevels, rejectSignal } from "@/lib/signals/approval";
import { formatApprovalCard, formatSignalPost } from "@/lib/signals/format";
import { loadSignalSettings } from "@/lib/signals/settings";
import {
  listPendingApprovals,
  loadOpenSignals,
  loadSignalByPublicId,
  loadTargets,
  nextPublicId,
  transitionSignal,
  type SignalRow,
} from "@/lib/signals/store";
import { sql, sqlOne } from "@/lib/db";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import type { SignalDraftState } from "@/owner-panel/session";
import type { Timeframe } from "@/lib/config";

export function parsePrice(text: string): number | null {
  const match = text.trim().match(/^[0-9]+(?:\.[0-9]+)?$/);
  if (!match) return null;
  const value = Number(match[0]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export async function liveMid(): Promise<number | null> {
  try {
    const { quote } = await loadQuote();
    return quote.mid;
  } catch {
    return null;
  }
}

export function draftIsComplete(draft: SignalDraftState): draft is Required<Pick<SignalDraftState, "direction" | "entry" | "stopLoss">> & SignalDraftState {
  return Boolean(draft.direction && draft.entry && draft.stopLoss && draft.tp1);
}

export function validateDraft(draft: SignalDraftState): { ok: boolean; rewardRisk: number | null } {
  if (!draft.direction || !draft.entry || !draft.stopLoss || !draft.tp1) return { ok: false, rewardRisk: null };
  const levels = {
    direction: draft.direction,
    entry: draft.entry,
    stopLoss: draft.stopLoss,
    tp1: draft.tp1 ?? null,
    tp2: draft.tp2 ?? null,
    tp3: draft.tp3 ?? null,
  };
  if (!levelsOrdered(levels)) return { ok: false, rewardRisk: null };
  return { ok: true, rewardRisk: rewardRisk(levels) };
}

export async function saveManualSignal(draft: SignalDraftState, actorTelegramId: number): Promise<SignalRow> {
  const check = validateDraft(draft);
  if (!check.ok || !draft.direction || !draft.entry || !draft.stopLoss) {
    throw new Error("invalid draft");
  }
  const settings = await loadSignalSettings();
  const expiresAt = new Date(Date.now() + settings.signalExpiryHours * 3_600_000).toISOString();
  const instrument = await sqlOne<{ id: string }>("select id from instruments where symbol = 'XAUUSD'");
  if (!instrument) throw new Error("instrument missing");
  const publicId = await nextPublicId();
  const signal = await sqlOne<SignalRow>(
    `insert into signals (
        public_id, proposal_id, instrument_id, strategy_code, direction, timeframe, status,
        entry, entry_zone_low, entry_zone_high, stop_loss, original_stop_loss, invalidation, reward_risk,
        analysis_summary, commentary_source, provider_code, data_timestamp, expires_at,
        confidence, reason_codes, source_evidence
     ) values ($1,null,$2,'owner_manual',$3,'M15','PENDING_APPROVAL',$4,$4,$4,$5,$5,$6,$7,$8,'owner','owner',now(),$9,null,$10::jsonb,$11::jsonb)
     returning *`,
    [
      publicId,
      instrument.id,
      draft.direction,
      draft.entry,
      draft.stopLoss,
      `Owner stop ${draft.stopLoss}`,
      check.rewardRisk,
      "Owner-created XAUUSD signal. Levels were entered in the owner panel.",
      expiresAt,
      JSON.stringify(["OWNER_MANUAL"]),
      JSON.stringify({ actorTelegramId }),
    ],
  );
  if (!signal) throw new Error("failed to create signal");
  const targets = [draft.tp1 ?? null, draft.tp2 ?? null, draft.tp3 ?? null];
  for (let i = 0; i < targets.length; i += 1) {
    if (targets[i] === null) continue;
    await sql("insert into signal_targets (signal_id, target_index, price) values ($1,$2,$3)", [signal.id, i + 1, targets[i]]);
  }
  await sql("insert into audit_logs (actor_telegram_id, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5::jsonb)", [
    actorTelegramId,
    "signal_manual_create",
    "signal",
    signal.public_id,
    JSON.stringify(draft),
  ]);
  return signal;
}

export async function renderSignalPreview(draft: SignalDraftState): Promise<{ html: string; photo?: Buffer }> {
  const html = formatSignalPost({
    signal: {
      public_id: draft.publicId ?? "DRAFT",
      direction: draft.direction ?? "LONG",
      timeframe: "M15",
      strategy_code: "owner_manual",
      entry: String(draft.entry ?? ""),
      entry_zone_low: String(draft.entry ?? ""),
      entry_zone_high: String(draft.entry ?? ""),
      stop_loss: String(draft.stopLoss ?? ""),
      reward_risk: validateDraft(draft).rewardRisk?.toFixed(2) ?? null,
      analysis_summary: "Owner preview. Not published yet.",
      invalidation: draft.stopLoss ? `Stop ${draft.stopLoss}` : null,
      provider_code: "owner",
      data_timestamp: new Date().toISOString(),
    } as SignalRow,
    targets: [
      draft.tp1 ? { index: 1, price: draft.tp1 } : null,
      draft.tp2 ? { index: 2, price: draft.tp2 } : null,
      draft.tp3 ? { index: 3, price: draft.tp3 } : null,
    ].filter((row): row is { index: number; price: number } => row !== null),
  });
  try {
    const candles = await loadStoredCandles("M15", 80);
    if (candles.length >= 2 && draft.entry && draft.stopLoss) {
      const photo = await renderCandleChart({
        symbol: "XAUUSD",
        timeframe: "M15" as Timeframe,
        provider: candles[0]?.provider ?? "stored",
        candles,
        levels: {
          entry: draft.entry,
          stopLoss: draft.stopLoss,
          tp1: draft.tp1 ?? null,
          tp2: draft.tp2 ?? null,
          tp3: draft.tp3 ?? null,
          direction: draft.direction ?? "LONG",
        },
      });
      return { html, photo };
    }
  } catch {
    // Preview still works as text when candles are missing.
  }
  return { html };
}

export async function pendingSignals() {
  return listPendingApprovals();
}

export async function openSignals() {
  return loadOpenSignals();
}

export async function historySignals(limit = 8) {
  return sql<SignalRow>("select * from signals order by id desc limit $1", [limit]);
}

export async function signalDetail(publicId: string) {
  const signal = await loadSignalByPublicId(publicId);
  if (!signal) return null;
  return { signal, targets: await loadTargets(signal.id), card: formatApprovalCard({ signal, targets: await loadTargets(signal.id) }) };
}

export async function approveFromPanel(publicId: string, actor: number, transport: TelegramTransport | null) {
  return approveSignal(publicId, actor, transport);
}

export async function rejectFromPanel(publicId: string, actor: number) {
  return rejectSignal(publicId, actor);
}

export async function editFromPanel(
  publicId: string,
  actor: number,
  levels: { entry: number; stopLoss: number; tp1: number | null; tp2: number | null; tp3: number | null },
) {
  return editSignalLevels(publicId, actor, levels);
}

export async function closeFromPanel(publicId: string, actor: number): Promise<{ ok: boolean; message: string }> {
  const signal = await loadSignalByPublicId(publicId);
  if (!signal) return { ok: false, message: "Signal not found." };
  const next = ["DRAFT", "VALIDATING", "PENDING_APPROVAL", "PENDING_ENTRY", "ACTIVE"].includes(signal.status)
    ? "CANCELLED"
    : ["TP1_HIT", "TP2_HIT", "BREAK_EVEN", "AMBIGUOUS", "TP3_HIT", "STOP_LOSS_HIT"].includes(signal.status)
      ? "CLOSED"
      : null;
  if (!next) return { ok: false, message: `Signal is already ${signal.status}.` };
  await transitionSignal(signal, next, `owner-close:${publicId}:${Date.now()}`, Number(signal.entry), { actor });
  return { ok: true, message: `Closed ${publicId} as ${next}.` };
}
