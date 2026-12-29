import { renderCandleChart } from "@/lib/charts/render";
import { loadQuote } from "@/lib/market/service";
import { loadStoredCandles } from "@/lib/market/store";
import { levelsOrdered, rewardRisk } from "@/lib/risk/validate";
import { approveSignal, editSignalLevels, rejectSignal } from "@/lib/signals/approval";
import { formatApprovalCard, formatSignalPost } from "@/lib/signals/format";
import { extraEnabled } from "@/lib/signals/extras";
import { monitorCandle } from "@/lib/signals/lifecycle";
import { toMonitored } from "@/lib/signals/monitor";
import { publishSignalUpdate } from "@/lib/signals/publisher";
import { loadSignalSettings } from "@/lib/signals/settings";
import { persistClosedMetrics, pipsFor, pipSizeFor } from "@/lib/signals/stats";
import {
  listPendingApprovals,
  loadOpenSignals,
  loadSignalByPublicId,
  loadSignalMessages,
  loadTargets,
  nextPublicId,
  SELECT_SIGNAL,
  transitionSignal,
  type SignalRow,
} from "@/lib/signals/store";
import { sql, sqlOne, withTransaction } from "@/lib/db";
import { fetchMarketQuote } from "@/lib/market/feed";
import { marketPrice, marketSpec } from "@/lib/market/instruments";
import { tradePlan } from "@/lib/signals/profit";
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
     returning *, 'XAUUSD' as symbol`,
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
      JSON.stringify({ actorTelegramId, trade: await tradePlan("XAUUSD", null) }),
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

export async function renderSignalPreview(draft: SignalDraftState, symbol = "XAUUSD"): Promise<{ html: string; photo?: Buffer }> {
  const html = formatSignalPost({
    signal: {
      public_id: draft.publicId ?? "DRAFT",
      symbol,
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
    const candles = await loadStoredCandles("M15", 80, undefined, symbol);
    if (candles.length >= 2 && draft.entry && draft.stopLoss) {
      const photo = await renderCandleChart({
        symbol,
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
  return sql<SignalRow>(`${SELECT_SIGNAL} order by signals.id desc limit $1`, [limit]);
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

/** A stop or target already touched since the last check must be recorded as that, not as a manual close. */
async function levelTouched(signal: SignalRow, now: Date): Promise<boolean> {
  const published = Date.parse(String(signal.published_at ?? ""));
  const checked = Date.parse(String(signal.last_monitored_open_time ?? ""));
  const cursor = Math.max(Number.isFinite(published) ? published : 0, Number.isFinite(checked) ? checked : 0);
  if (!cursor) return false;
  const settings = await loadSignalSettings();
  const monitored = toMonitored(signal, await loadTargets(signal.id), settings.breakEvenAfterTp1);
  const candles = (await loadStoredCandles("M15", 20, undefined, signal.symbol)).filter((candle) => Date.parse(candle.openTime) > cursor);
  return candles.some((candle) => monitorCandle(monitored, candle, now).length > 0);
}

export async function closeFromPanel(
  publicId: string,
  actor: number,
  readQuote: (symbol?: string) => Promise<{ mid: number; live: boolean } | null> = liveQuote,
): Promise<{ ok: boolean; message: string }> {
  const signal = await loadSignalByPublicId(publicId);
  if (!signal) return { ok: false, message: "Signal not found." };
  const key = `owner-close:${publicId}`;
  const inTrade = !signal.closed_at && ["ACTIVE", "TP1_HIT", "TP2_HIT", "BREAK_EVEN"].includes(signal.status);

  if (!inTrade) {
    const next = ["DRAFT", "VALIDATING", "PENDING_APPROVAL", "PENDING_ENTRY"].includes(signal.status)
      ? "CANCELLED"
      : ["BREAK_EVEN", "AMBIGUOUS", "TP3_HIT", "STOP_LOSS_HIT"].includes(signal.status)
        ? "CLOSED"
        : null;
    if (!next || (next === "CLOSED" && signal.closed_at)) return { ok: false, message: `Signal is already ${signal.status}.` };
    const posted = await withTransaction(async () => {
      if (!(await transitionSignal(signal, next, key, null, { actor }))) return false;
      return next === "CANCELLED" && announceClose(signal, next, null, key);
    });
    return { ok: true, message: `Closed ${publicId} as ${next}.${posted ? " The channel will be told." : ""}` };
  }

  // The result has to be a real price. Without one the signal stays open.
  const quote = await readQuote(signal.symbol);
  if (!quote?.live) return { ok: false, message: `There is no live ${marketSpec(signal.symbol).name} price right now, so the result cannot be recorded. Try again when the market is open.` };
  if (await levelTouched(signal, new Date())) {
    return { ok: false, message: "A target or the stop was touched in the latest candle. The desk will record that result in a few minutes." };
  }
  const entry = Number(signal.entry);
  const stop = Number(signal.original_stop_loss ?? signal.stop_loss);
  const posted = await withTransaction(async () => {
    if (!(await transitionSignal(signal, "CLOSED", key, quote.mid, { actor, reason: "owner_close" }))) return false;
    await persistClosedMetrics(signal.id, signal.direction, entry, stop, quote.mid, "CLOSED");
    return announceClose(signal, "CLOSED", quote.mid, key);
  });
  const settings = await loadSignalSettings();
  const pips = pipsFor(signal.direction, entry, quote.mid, pipSizeFor(signal.symbol, settings.pipSize));
  return {
    ok: true,
    message: `Closed ${publicId} at ${marketPrice(quote.mid, signal.symbol)} (${pips > 0 ? "+" : ""}${pips} pips).${posted ? " The channel will be told." : " Nothing was posted."}`,
  };
}

async function liveQuote(symbol = "XAUUSD"): Promise<{ mid: number; live: boolean } | null> {
  try {
    if (symbol !== "XAUUSD") {
      const { quote, live, disagreement } = await fetchMarketQuote(marketSpec(symbol));
      return { mid: quote.mid, live: live && !disagreement };
    }
    const loaded = await loadQuote();
    return { mid: loaded.quote.mid, live: !loaded.stale && !loaded.disagreement };
  } catch {
    return null;
  }
}

/** Queues the early close post when its switch is on, or when a teaser promised the result. */
async function announceClose(signal: SignalRow, status: "CLOSED" | "CANCELLED", price: number | null, key: string): Promise<boolean> {
  const messages = await loadSignalMessages(signal.id);
  if (!(await extraEnabled("early")) && !messages.some((row) => row.kind === "signal_teaser")) return false;
  const current = await loadSignalByPublicId(signal.public_id);
  return publishSignalUpdate(current ?? signal, status, price, null, key);
}
