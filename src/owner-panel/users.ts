import { sql, sqlOne } from "@/lib/db";
import { grantVip, revokeVip } from "@/lib/membership/ledger";
import { loadCommercialSettings } from "@/lib/membership/settings";
import { searchMembers } from "@/lib/membership/reports";

export async function findUsers(query: string) {
  return searchMembers(query, 8);
}

export async function loadUserCard(telegramUserId: number) {
  return sqlOne<{
    user_id: string;
    telegram_user_id: string;
    username: string | null;
    first_name: string | null;
    is_blocked: boolean;
    status: string | null;
    expires_at: string | null;
  }>(
    `select u.id::text as user_id, a.telegram_user_id::text, a.username, a.first_name, u.is_blocked, m.status, m.expires_at
     from telegram_accounts a
     join users u on u.id = a.user_id
     left join memberships m on m.user_id = u.id
     where a.telegram_user_id = $1`,
    [telegramUserId],
  );
}

export async function grantUserVip(telegramUserId: number, actorTelegramId: number) {
  const card = await loadUserCard(telegramUserId);
  if (!card) return { ok: false, message: "missing" };
  await grantVip({ userId: card.user_id, actorTelegramId });
  try {
    const { getBotAsync } = await import("@/lib/bot/bot");
    const { grammyTelegram } = await import("@/lib/membership/telegram");
    const { issueVipInvite } = await import("@/lib/membership/vip");
    const bot = await getBotAsync();
    const invite = await issueVipInvite({ api: grammyTelegram(bot.api), userId: card.user_id });
    if (invite.link) {
      const { sendRichDesk } = await import("@/copy/sendRich");
      await sendRichDesk(bot, telegramUserId, {
        situation: "payment.success",
        chatId: telegramUserId,
        values: { payment_id: "grant", invite_link: invite.link },
        buttons: [
          [{ text: "Open VIP invite", url: invite.link }],
          [
            { text: "Back", callback_data: "nav:back" },
            { text: "Home", callback_data: "nav:home" },
          ],
        ],
      });
    }
  } catch {
    // Membership is granted even if the invite DM cannot be delivered yet.
  }
  return { ok: true, message: "granted" };
}

export async function extendUserVip(telegramUserId: number, actorTelegramId: number, days?: number) {
  const card = await loadUserCard(telegramUserId);
  if (!card) return { ok: false, message: "missing" };
  const settings = await loadCommercialSettings();
  const duration = days ?? settings.plan.durationDays ?? 30;
  const current = card.expires_at && new Date(card.expires_at).getTime() > Date.now()
    ? new Date(card.expires_at)
    : new Date();
  const expiresAt = new Date(current.getTime() + duration * 86_400_000).toISOString();
  await sql(
    `insert into memberships (user_id, status, started_at, expires_at, telegram_user_id, auto_renew, access_state, source, billing_mode, updated_at)
     values ($1,'granted', now(), $2, $3, false, 'pending_invite', 'owner_extend', 'grant', now())
     on conflict (user_id) do update set
       status = 'granted',
       expires_at = excluded.expires_at,
       auto_renew = false,
       access_state = 'pending_invite',
       source = 'owner_extend',
       reminder_sent_at = null,
       updated_at = now()`,
    [card.user_id, expiresAt, telegramUserId],
  );
  await sql("insert into audit_logs (actor_telegram_id, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5::jsonb)", [
    actorTelegramId,
    "extend_vip",
    "user",
    card.user_id,
    JSON.stringify({ telegramUserId, expiresAt, duration }),
  ]);
  return { ok: true, message: expiresAt };
}

export async function revokeUserVip(telegramUserId: number, actorTelegramId: number) {
  const card = await loadUserCard(telegramUserId);
  if (!card) return { ok: false, message: "missing" };
  await revokeVip({ userId: card.user_id, actorTelegramId });
  return { ok: true, message: "revoked" };
}

export async function setUserBanned(telegramUserId: number, banned: boolean, actorTelegramId: number) {
  const card = await loadUserCard(telegramUserId);
  if (!card) return { ok: false, message: "missing" };
  await sql("update users set is_blocked = $2, updated_at = now() where id = $1", [card.user_id, banned]);
  await sql("insert into audit_logs (actor_telegram_id, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5::jsonb)", [
    actorTelegramId,
    banned ? "ban_user" : "unban_user",
    "user",
    card.user_id,
    JSON.stringify({ telegramUserId, banned }),
  ]);
  return { ok: true, message: banned ? "banned" : "unbanned" };
}
