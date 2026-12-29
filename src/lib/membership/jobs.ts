import { emitEvent } from "@/lib/events";
import { sql, sqlOne } from "@/lib/db";
import { releaseHeldCommissions } from "@/lib/membership/ledger";
import type { TelegramApi } from "@/lib/membership/telegram";
import { removeVipAccess } from "@/lib/membership/vip";
import { formatDeskTime } from "@/lib/time/display";
import { renderRich } from "@/copy/renderRich";
import type { CopyButton } from "@/lib/copy/types";

async function reminderDays(): Promise<number[]> {
  const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'vip_reminder_days'");
  if (Array.isArray(row?.value)) {
    const days = row.value.map((item) => Number(item)).filter((item) => Number.isFinite(item) && item > 0);
    if (days.length) return [...new Set(days)].sort((a, b) => b - a);
  }
  return [3, 1];
}

async function richOrText(
  api: TelegramApi,
  chatId: number,
  situation: string,
  values: Record<string, string>,
  buttons: CopyButton[][],
): Promise<void> {
  const rendered = await renderRich(situation, {
    chatId,
    values,
    buttons,
    fallbackHtml: `<h3>{e:vip} VIP</h3><p>Open the VIP hub to renew.</p>`,
  });
  if (api.sendRichMessage) {
    await api.sendRichMessage(chatId, { blocks: rendered.blocks, html: rendered.html });
    return;
  }
  await api.sendMessage(chatId, rendered.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

export async function expireMemberships(api: TelegramApi | null, now = new Date()): Promise<number> {
  const rows = await sql<{
    id: string;
    user_id: string;
    telegram_user_id: string | null;
    expires_at: string;
    status: string;
    expiry_notice_sent_at: string | null;
    channel_removed_at: string | null;
  }>(
    `select id::text, user_id::text, telegram_user_id::text, expires_at, status,
            expiry_notice_sent_at, channel_removed_at
     from memberships
     where expires_at is not null
       and expires_at <= $1
       and (
         status in ('active','granted')
         or (status = 'expired' and (expiry_notice_sent_at is null or channel_removed_at is null))
       )`,
    [now.toISOString()],
  );
  let processed = 0;
  for (const row of rows) {
    if (api && row.telegram_user_id && !row.expiry_notice_sent_at) {
      try {
        await richOrText(
          api,
          Number(row.telegram_user_id),
          "vip.expired",
          {
            expires_at: formatDeskTime(row.expires_at),
            ist_time: formatDeskTime(now),
          },
          [
            [{ text: "Renew VIP", callback_data: "vip:renew", style: "success" }],
            [
              { text: "Back", callback_data: "nav:back" },
              { text: "Home", callback_data: "nav:home" },
            ],
          ],
        );
        await sql("update memberships set expiry_notice_sent_at = now(), updated_at = now() where id = $1", [row.id]);
      } catch {
        // Keep expiry_notice_sent_at empty so the next tick can retry the DM.
      }
    }
    if (row.status === "active" || row.status === "granted") {
      await sql(
        `update memberships set status = 'expired', access_state = 'revoked', auto_renew = false, updated_at = now()
         where id = $1 and status in ('active','granted')`,
        [row.id],
      );
      await sql(
        `insert into membership_events (membership_id, user_id, event_type, detail)
         values ($1,$2,'expired',$3::jsonb)`,
        [row.id, row.user_id, JSON.stringify({ expiresAt: row.expires_at })],
      );
      await emitEvent({
        type: "membership.expired",
        actorTelegramId: row.telegram_user_id ? Number(row.telegram_user_id) : null,
        entity: "membership",
        entityId: row.id,
        payload: { userId: row.user_id, expiresAt: row.expires_at },
      });
      processed += 1;
    }
    if (api && row.telegram_user_id && !row.channel_removed_at) {
      try {
        await removeVipAccess({ api, telegramUserId: Number(row.telegram_user_id) });
        await sql("update memberships set channel_removed_at = now(), updated_at = now() where id = $1", [row.id]);
      } catch {
        // Channel removal can fail if the bot lacks rights; the next tick retries.
      }
    }
  }
  return processed;
}

export async function sendExpiryReminders(api: TelegramApi | null, now = new Date()): Promise<number> {
  if (!api) return 0;
  const windows = await reminderDays();
  let sent = 0;
  for (const days of windows) {
    const column = days >= 3 ? "reminder_3d_sent_at" : "reminder_1d_sent_at";
    const until = new Date(now.getTime() + days * 86_400_000);
    const after = days >= 3 ? new Date(now.getTime() + 1 * 86_400_000) : now;
    const rows = await sql<{
      id: string;
      telegram_user_id: string | null;
      expires_at: string;
    }>(
      `select id::text, telegram_user_id::text, expires_at
       from memberships
       where status in ('active','granted')
         and ${column} is null
         and expires_at is not null
         and expires_at > $1
         and expires_at <= $2`,
      [after.toISOString(), until.toISOString()],
    );
    for (const row of rows) {
      if (!row.telegram_user_id) continue;
      const { telegramUserWants } = await import("@/notifications/store");
      if (!(await telegramUserWants(Number(row.telegram_user_id), "vip_expiry"))) {
        await sql(`update memberships set ${column} = now(), reminder_sent_at = coalesce(reminder_sent_at, now()), updated_at = now() where id = $1`, [row.id]);
        continue;
      }
      try {
        await richOrText(
          api,
          Number(row.telegram_user_id),
          "vip.expiring",
          {
            expires_at: formatDeskTime(row.expires_at),
            days_left: String(days),
            ist_time: formatDeskTime(now),
          },
          [
            [{ text: "Renew VIP", callback_data: "vip:renew", style: "success" }],
            [
              { text: "Back", callback_data: "nav:back" },
              { text: "Home", callback_data: "nav:home" },
            ],
          ],
        );
        await sql(
          `update memberships set ${column} = now(), reminder_sent_at = coalesce(reminder_sent_at, now()), updated_at = now() where id = $1`,
          [row.id],
        );
        await emitEvent({
          type: "membership.reminder_sent",
          actorTelegramId: Number(row.telegram_user_id),
          entity: "membership",
          entityId: row.id,
          payload: { expiresAt: row.expires_at, reminderDays: days },
        });
        sent += 1;
      } catch {
        // Keep the reminder timestamp empty so the next tick can retry.
      }
    }
  }
  return sent;
}

export async function runMembershipJobs(api: TelegramApi | null): Promise<Record<string, number>> {
  const expired = await expireMemberships(api);
  const reminders = await sendExpiryReminders(api);
  const commissionsReleased = await releaseHeldCommissions();
  return { expired, reminders, commissionsReleased };
}
