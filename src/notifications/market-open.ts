import { Bot } from "grammy";
import { resolveBotToken } from "@/lib/telegram/token";
import { sql, sqlOne } from "@/lib/db";
import { sessionLabel } from "@/lib/sessions";
import { loadNotificationCopy, notificationLabel } from "@/notifications/copy";
import { formatIst } from "@/notifications/time";
import { filterTelegramIds } from "@/notifications/store";

export async function maybeNotifyMarketOpen(now = new Date()): Promise<number> {
  const label = sessionLabel(now);
  const previous = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'last_session_label'");
  const last = typeof previous?.value === "string" ? previous.value : null;
  await sql(
    `insert into system_settings (key, value, updated_at) values ('last_session_label', $1::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [JSON.stringify(label)],
  );
  if (!last || last === label || label === "Off hours") return 0;

  const token = await resolveBotToken();
  if (!token) return 0;
  const rows = await sql<{ telegram_user_id: string }>(
    `select a.telegram_user_id::text as telegram_user_id
     from telegram_accounts a
     join users u on u.id = a.user_id
     where u.is_blocked = false`,
  );
  const ids = await filterTelegramIds(
    rows.map((row) => Number(row.telegram_user_id)).filter((id) => Number.isFinite(id)),
    "market_open",
  );
  const copy = await loadNotificationCopy();
  const html = `<h2>${label} is open</h2><p>${notificationLabel(copy, "market_open")} · ${formatIst(now)}</p>`;
  const bot = new Bot(token);
  let sent = 0;
  for (const chatId of ids) {
    try {
      await bot.api.sendRichMessage(chatId, { html }).catch(async () => {
        await bot.api.sendMessage(chatId, html, { parse_mode: "HTML" });
      });
      sent += 1;
    } catch {
      // A blocked or closed chat is skipped; the next session change can retry.
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  return sent;
}
