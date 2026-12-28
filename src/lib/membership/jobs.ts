import { emitEvent } from "@/lib/events";
import { sql } from "@/lib/db";
import { releaseHeldCommissions } from "@/lib/membership/ledger";
import { loadCommercialSettings } from "@/lib/membership/settings";
import type { TelegramApi } from "@/lib/membership/telegram";
import { removeVipAccess } from "@/lib/membership/vip";

export async function expireMemberships(api: TelegramApi | null, now = new Date()): Promise<number> {
  const rows = await sql<{
    id: string;
    user_id: string;
    telegram_user_id: string | null;
    expires_at: string;
    status: string;
  }>(
    `select id::text, user_id::text, telegram_user_id::text, expires_at, status
     from memberships
     where status in ('active','granted')
       and expires_at is not null
       and expires_at <= $1`,
    [now.toISOString()],
  );
  for (const row of rows) {
    await sql(
      `update memberships set status = 'expired', access_state = 'revoked', auto_renew = false, updated_at = now()
       where id = $1`,
      [row.id],
    );
    await sql(
      `insert into membership_events (membership_id, user_id, event_type, detail)
       values ($1,$2,'expired',$3::jsonb)`,
      [row.id, row.user_id, JSON.stringify({ expiresAt: row.expires_at })],
    );
    if (api && row.telegram_user_id) {
      try {
        await removeVipAccess({ api, telegramUserId: Number(row.telegram_user_id) });
        await api.sendMessage(
          Number(row.telegram_user_id),
          "Your VIP membership has expired. Channel access was removed. Open Membership to renew.",
        );
      } catch {
        // Channel removal can fail if the bot lacks rights; the membership row is still expired.
      }
    }
    await emitEvent({
      type: "membership.expired",
      actorTelegramId: row.telegram_user_id ? Number(row.telegram_user_id) : null,
      entity: "membership",
      entityId: row.id,
      payload: { userId: row.user_id, expiresAt: row.expires_at },
    });
  }
  return rows.length;
}

export async function sendExpiryReminders(api: TelegramApi | null, now = new Date()): Promise<number> {
  const settings = await loadCommercialSettings();
  if (settings.reminderDays === null || !api) return 0;
  const until = new Date(now.getTime() + settings.reminderDays * 86_400_000);
  const rows = await sql<{
    id: string;
    telegram_user_id: string | null;
    expires_at: string;
  }>(
    `select id::text, telegram_user_id::text, expires_at
     from memberships
     where status in ('active','granted')
       and reminder_sent_at is null
       and expires_at is not null
       and expires_at > $1
       and expires_at <= $2`,
    [now.toISOString(), until.toISOString()],
  );
  let sent = 0;
  for (const row of rows) {
    if (!row.telegram_user_id) continue;
    const { telegramUserWants } = await import("@/notifications/store");
    const { formatIst } = await import("@/notifications/time");
    if (!(await telegramUserWants(Number(row.telegram_user_id), "vip_expiry"))) {
      await sql("update memberships set reminder_sent_at = now(), updated_at = now() where id = $1", [row.id]);
      continue;
    }
    try {
      await api.sendMessage(
        Number(row.telegram_user_id),
        `Your VIP membership expires at ${formatIst(row.expires_at)}. Open Membership to renew or cancel auto-renew.`,
      );
      await sql("update memberships set reminder_sent_at = now(), updated_at = now() where id = $1", [row.id]);
      await emitEvent({
        type: "membership.reminder_sent",
        actorTelegramId: Number(row.telegram_user_id),
        entity: "membership",
        entityId: row.id,
        payload: { expiresAt: row.expires_at, reminderDays: settings.reminderDays },
      });
      sent += 1;
    } catch {
      // Keep reminder_sent_at empty so the next tick can retry.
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
