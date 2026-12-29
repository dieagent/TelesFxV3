import { emitDeskEvent } from "@/lib/events";
import { levelsOrdered, rewardRisk } from "@/lib/risk/validate";
import { publishSignal } from "@/lib/signals/publisher";
import { loadSignalSettings } from "@/lib/signals/settings";
import {
  loadSignalByPublicId,
  loadTargets,
  transitionSignal,
  updateSignalLevels,
  type SignalRow,
} from "@/lib/signals/store";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { sql } from "@/lib/db";

export async function approveSignal(
  publicId: string,
  actorTelegramId: number,
  transport: TelegramTransport | null,
): Promise<{ ok: boolean; message: string }> {
  const signal = await loadSignalByPublicId(publicId);
  if (!signal) return { ok: false, message: "Signal not found." };
  if (signal.status !== "PENDING_APPROVAL") return { ok: false, message: `Signal is ${signal.status}, not pending approval.` };
  await sql("update signals set approved_by = $2, approved_at = now() where id = $1", [signal.id, actorTelegramId]);
  await sql("insert into audit_logs (actor_telegram_id, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5::jsonb)", [
    actorTelegramId,
    "signal_approve",
    "signal",
    publicId,
    JSON.stringify({ status: signal.status }),
  ]);
  await emitDeskEvent({ type: "signal.approved", entity: "signal", entityId: publicId, payload: { actorTelegramId } });
  const published = await publishSignal(signal, transport);
  if (!published.published) {
    return { ok: true, message: `Approved ${publicId}. Publication held: ${published.reason}.` };
  }
  return { ok: true, message: `Approved and published ${publicId}.` };
}

export async function rejectSignal(publicId: string, actorTelegramId: number): Promise<{ ok: boolean; message: string }> {
  const signal = await loadSignalByPublicId(publicId);
  if (!signal) return { ok: false, message: "Signal not found." };
  if (!["PENDING_APPROVAL", "DRAFT", "VALIDATING"].includes(signal.status)) {
    return { ok: false, message: `Signal is ${signal.status} and cannot be rejected from this state.` };
  }
  await transitionSignal(signal, "CANCELLED", `rejected:${publicId}:${Date.now()}`, Number(signal.entry), { actorTelegramId });
  await sql("insert into audit_logs (actor_telegram_id, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5::jsonb)", [
    actorTelegramId,
    "signal_reject",
    "signal",
    publicId,
    JSON.stringify({}),
  ]);
  await emitDeskEvent({ type: "signal.rejected", entity: "signal", entityId: publicId, payload: { actorTelegramId } });
  return { ok: true, message: `Rejected ${publicId}.` };
}

export async function editSignalLevels(
  publicId: string,
  actorTelegramId: number,
  levels: { entry: number; stopLoss: number; tp1: number | null; tp2: number | null; tp3: number | null },
): Promise<{ ok: boolean; message: string }> {
  const signal = await loadSignalByPublicId(publicId);
  if (!signal) return { ok: false, message: "Signal not found." };
  if (signal.status !== "PENDING_APPROVAL") return { ok: false, message: "Only pending signals can be edited." };
  const draft = { direction: signal.direction, ...levels };
  if (!levelsOrdered(draft)) return { ok: false, message: "Edited levels are not ordered for the direction." };
  const settings = await loadSignalSettings();
  const rr = rewardRisk(settings.rewardTarget === "tp2" && levels.tp2 !== null ? { ...draft, tp1: levels.tp2 } : draft);
  if (rr === null || rr < settings.minRewardRisk) return { ok: false, message: "Edited reward/risk is below the configured minimum." };
  await updateSignalLevels(signal.id, levels);
  await sql(
    "update signals set reward_risk = $2, analysis_summary = coalesce(analysis_summary,'') || $3 where id = $1",
    [signal.id, rr, `\nOwner edit by ${actorTelegramId}: entry ${levels.entry} SL ${levels.stopLoss}`],
  );
  await sql("insert into audit_logs (actor_telegram_id, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5::jsonb)", [
    actorTelegramId,
    "signal_edit",
    "signal",
    publicId,
    JSON.stringify(levels),
  ]);
  await emitDeskEvent({ type: "signal.edited", entity: "signal", entityId: publicId, payload: { actorTelegramId, levels } });
  return { ok: true, message: `Updated ${publicId}. Approve again to publish.` };
}

export async function pendingApprovalCards(): Promise<Array<{ signal: SignalRow; targets: Array<{ index: number; price: number; hit: boolean }> }>> {
  const { listPendingApprovals } = await import("@/lib/signals/store");
  const rows = await listPendingApprovals();
  const cards = [];
  for (const signal of rows) {
    cards.push({ signal, targets: await loadTargets(signal.id) });
  }
  return cards;
}
