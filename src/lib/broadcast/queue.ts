import { GrammyError, HttpError } from "grammy";
import { sql, sqlOne } from "@/lib/db";
import { emitDeskEvent } from "@/lib/events";
import type { DeliveryOptions } from "@/lib/telegram/channel-ui";
import { loadSignalSettings } from "@/lib/signals/settings";

export type BroadcastPayload = {
  kind: "signal" | "signal_update" | "signal_result" | "owner_broadcast";
  signalId: string;
  publicId: string;
  html: string;
  eventKey?: string;
  photoBase64?: string;
  photoName?: string;
};

function notificationKeyFor(kind: BroadcastPayload["kind"]): "new_signals" | "tp_sl_hits" | "promos" {
  if (kind === "signal") return "new_signals";
  if (kind === "owner_broadcast") return "promos";
  return "tp_sl_hits";
}

export type TelegramTransport = {
  sendMessage(chatId: number, html: string, options?: DeliveryOptions): Promise<{ messageId: number }>;
  sendPhoto?(chatId: number, photo: Buffer, caption: string, filename: string, options?: DeliveryOptions): Promise<{ messageId: number }>;
  editMessage?(chatId: number, messageId: number, html: string): Promise<void>;
};

const MIN_SPACING_MS = 40;

/** No answer from Telegram: a channel post may already be live, so it must not be sent again. */
export function deliveryUncertain(error: unknown): boolean {
  return error instanceof HttpError;
}
function floodWait(error: unknown): boolean {
  return error instanceof GrammyError && error.error_code === 429;
}

export async function enqueueBroadcast(payload: BroadcastPayload, chatIds: number[]): Promise<string> {
  const unique = [...new Set(chatIds.filter((id) => Number.isFinite(id)))];
  const job = await sqlOne<{ id: string }>(
    "insert into broadcast_jobs (kind, payload, status) values ($1,$2::jsonb,'queued') returning id",
    [payload.kind, JSON.stringify(payload)],
  );
  if (!job) throw new Error("failed to queue broadcast");
  for (const chatId of unique) {
    await sql(
      `insert into broadcast_recipients (job_id, chat_id, status) values ($1,$2,'queued')
       on conflict (job_id, chat_id) do nothing`,
      [job.id, chatId],
    );
  }
  await emitDeskEvent({
    type: "broadcast.queued",
    entity: "broadcast_job",
    entityId: job.id,
    payload: { kind: payload.kind, publicId: payload.publicId, recipients: unique.length },
  });
  return job.id;
}

export async function subscribedMemberChatIds(): Promise<number[]> {
  const rows = await sql<{ telegram_user_id: string }>(
    `select a.telegram_user_id::text as telegram_user_id
     from memberships m
     join telegram_accounts a on a.user_id = m.user_id
     join users u on u.id = m.user_id
     where u.is_blocked = false
       and lower(m.status) in ('active', 'granted')
       and (m.expires_at is null or m.expires_at > now())`,
  );
  return rows.map((row) => Number(row.telegram_user_id)).filter((id) => Number.isFinite(id));
}

export async function drainBroadcastQueue(
  transport: TelegramTransport | null,
  options?: { maxRecipients?: number; spacingMs?: number },
): Promise<{ sent: number; failed: number; skipped: number }> {
  if (!transport) return { sent: 0, failed: 0, skipped: 0 };
  const initial = await loadSignalSettings();
  const holdNewSignals = initial.killSwitch || !initial.publicationEnabled;
  // Publication pause gates every signal delivery, including already queued results.
  const jobs = await sql<{ id: string; payload: BroadcastPayload }>(
    "select id, payload from broadcast_jobs where status in ('queued','running') and ($1::boolean = false or kind not in ('signal','signal_update','signal_result')) order by id asc limit 5",
    [holdNewSignals],
  );
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  const spacing = options?.spacingMs ?? MIN_SPACING_MS;
  const maxRecipients = options?.maxRecipients ?? 25;

  for (const job of jobs) {
    await sql("update broadcast_jobs set status = 'running', started_at = coalesce(started_at, now()) where id = $1", [job.id]);
    const recipients = await sql<{ id: string; chat_id: string; attempts: number }>(
      `select id, chat_id::text as chat_id, attempts from broadcast_recipients
       where job_id = $1 and status in ('queued','retry') order by id asc limit $2`,
      [job.id, maxRecipients],
    );
    for (const recipient of recipients) {
      const chatId = Number(recipient.chat_id);
      if (["signal","signal_update","signal_result"].includes(job.payload.kind)) {
        const current = await loadSignalSettings();
        if (current.killSwitch || !current.publicationEnabled) break;
      }
      try {
        const { telegramUserWants } = await import("@/notifications/store");
        if (chatId > 0 && !(await telegramUserWants(chatId, notificationKeyFor(job.payload.kind)))) {
          await sql("update broadcast_recipients set status = 'skipped', attempts = attempts + 1, last_error = $2 where id = $1", [
            recipient.id,
            "notification_opt_out",
          ]);
          skipped += 1;
          continue;
        }
        let messageId: number | null = null;
        const options: DeliveryOptions | undefined = chatId < 0 && job.payload.kind !== "owner_broadcast"
          ? {channelPost: job.payload.signalId === "0" ? "summary" : job.payload.kind} : undefined;
        if (job.payload.photoBase64 && transport.sendPhoto) {
          const photo = Buffer.from(job.payload.photoBase64, "base64");
          const result = await transport.sendPhoto(chatId, photo, job.payload.html, job.payload.photoName ?? "signal.png", options);
          messageId = result.messageId;
        } else {
          const result = await transport.sendMessage(chatId, job.payload.html, options);
          messageId = result.messageId;
        }
        await sql(
          "update broadcast_recipients set status = 'sent', attempts = attempts + 1, sent_at = now(), last_error = null where id = $1",
          [recipient.id],
        );
        if (messageId !== null && job.payload.signalId && job.payload.signalId !== "0") {
          await sql(
            `insert into telegram_messages (chat_id, message_id, signal_id, kind)
             values ($1,$2,$3,$4) on conflict (chat_id, message_id) do nothing`,
            [chatId, messageId, job.payload.signalId, job.payload.kind],
          );
        }
        sent += 1;
        await emitDeskEvent({
          type: "broadcast.sent",
          entity: "signal",
          entityId: job.payload.publicId,
          payload: { chatId, jobId: job.id },
        });
      } catch (error) {
        // Telegram asked us to slow down: leave this and the rest queued for the next tick.
        if (floodWait(error)) break;
        const uncertain = chatId < 0 && deliveryUncertain(error);
        const attempts = recipient.attempts + 1;
        const status = uncertain || attempts >= 5 ? "failed" : "retry";
        await sql(
          "update broadcast_recipients set status = $2, attempts = $3, last_error = $4 where id = $1",
          [recipient.id, status, attempts, `${uncertain ? "unconfirmed, not retried: " : ""}${error instanceof Error ? error.message : "error"}`],
        );
        failed += 1;
      }
      if (spacing > 0) await new Promise((resolve) => setTimeout(resolve, spacing));
    }
    const remaining = await sqlOne<{ n: string }>(
      "select count(*)::text as n from broadcast_recipients where job_id = $1 and status in ('queued','retry')",
      [job.id],
    );
    if (Number(remaining?.n ?? 0) === 0) {
      await sql("update broadcast_jobs set status = 'done', finished_at = now() where id = $1", [job.id]);
    } else {
      skipped += Number(remaining?.n ?? 0);
    }
  }
  return { sent, failed, skipped };
}
