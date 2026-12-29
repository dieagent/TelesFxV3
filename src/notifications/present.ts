import type { Bot, Context } from "grammy";
import { sql, sqlOne } from "@/lib/db";
import type { NotificationScreen } from "@/notifications/screens";
import { richBlocksWithKeyboard } from "@/lib/telegram/richKeyboard";
import { safeErrorMessage } from "@/lib/telegram/redact";

async function remember(chatId: number, telegramUserId: number, messageId: number): Promise<void> {
  await sql(
    `insert into panel_messages (chat_id, telegram_user_id, kind, message_id, updated_at)
     values ($1,$2,'notifications',$3, now())
     on conflict (chat_id, telegram_user_id, kind) do update set message_id = excluded.message_id, updated_at = now()`,
    [chatId, telegramUserId, messageId],
  );
}

async function previousId(chatId: number, telegramUserId: number): Promise<number | null> {
  const row = await sqlOne<{ message_id: string }>(
    "select message_id::text as message_id from panel_messages where chat_id = $1 and telegram_user_id = $2 and kind = 'notifications'",
    [chatId, telegramUserId],
  );
  return row ? Number(row.message_id) : null;
}

export async function presentNotificationScreen(
  bot: Bot,
  ctx: Context,
  screen: NotificationScreen,
): Promise<void> {
  const chatId = ctx.chat?.id;
  const telegramUserId = ctx.from?.id;
  if (!chatId || !telegramUserId) return;
  const currentId = ctx.callbackQuery?.message && "message_id" in ctx.callbackQuery.message
    ? ctx.callbackQuery.message.message_id
    : await previousId(chatId, telegramUserId);

  const blocks = await richBlocksWithKeyboard(screen.html, screen.keyboard);
  if (currentId) {
    try {
      await bot.api.editMessageText(chatId, currentId, { blocks: blocks as never });
      await remember(chatId, telegramUserId, currentId);
      return;
    } catch (error) {
      if (safeErrorMessage(error).toLowerCase().includes("not modified")) return;
    }
  }
  let sentId: number | null = null;
  try {
    const sent = await bot.api.sendRichMessage(chatId, { blocks: blocks as never });
    sentId = sent.message_id;
  } catch {
    sentId = null;
  }
  if (currentId && sentId && currentId !== sentId) {
    await bot.api.deleteMessage(chatId, currentId).catch(() => undefined);
  }
  if (sentId) await remember(chatId, telegramUserId, sentId);
}
