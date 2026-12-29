import { InputFile, type Bot, type Context, type InlineKeyboard } from "grammy";
import { sql, sqlOne } from "@/lib/db";
import { richBlocksWithKeyboard } from "@/lib/telegram/richKeyboard";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { safeErrorMessage } from "@/lib/telegram/redact";

export type PanelScreen = {
  html: string;
  keyboard: InlineKeyboard;
  photo?: Buffer;
  photoName?: string;
  buttons: string[];
};

async function remember(chatId: number, telegramUserId: number, messageId: number): Promise<void> {
  await sql(
    `insert into panel_messages (chat_id, telegram_user_id, kind, message_id, updated_at)
     values ($1,$2,'owner_panel',$3, now())
     on conflict (chat_id, telegram_user_id, kind) do update set message_id = excluded.message_id, updated_at = now()`,
    [chatId, telegramUserId, messageId],
  );
}

async function previousId(chatId: number, telegramUserId: number): Promise<number | null> {
  const row = await sqlOne<{ message_id: string }>(
    "select message_id::text as message_id from panel_messages where chat_id = $1 and telegram_user_id = $2 and kind = 'owner_panel'",
    [chatId, telegramUserId],
  );
  return row ? Number(row.message_id) : null;
}

function captionOf(html: string): string {
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return text.length <= 1024 ? html.slice(0, 1024) : `${text.slice(0, 1000)}…`;
}

export async function presentPanelScreen(bot: Bot, ctx: Context, screen: PanelScreen): Promise<void> {
  const chatId = ctx.chat?.id;
  const telegramUserId = ctx.from?.id;
  if (!chatId || !telegramUserId) return;

  const callbackMessageId =
    ctx.callbackQuery?.message && "message_id" in ctx.callbackQuery.message
      ? ctx.callbackQuery.message.message_id
      : null;
  const storedId = await previousId(chatId, telegramUserId);
  const currentId = callbackMessageId ?? storedId;

  // Owner panel screens are rich messages with Buttons blocks inside the message.
  const blocks = await richBlocksWithKeyboard(screen.html, screen.keyboard, screen.photo ? { buffer: screen.photo, filename: screen.photoName ?? "panel.png" } : undefined);
  if (currentId) {
    try {
      await bot.api.editMessageText(chatId, currentId, { blocks: blocks as never });
      await remember(chatId, telegramUserId, currentId);
      return;
    } catch (error) {
      if (safeErrorMessage(error).toLowerCase().includes("not modified")) {
        await remember(chatId, telegramUserId, currentId);
        return;
      }
    }
  }
  let sentId: number | null = null;
  try {
    const sent = await bot.api.sendRichMessage(chatId, { blocks: blocks as never });
    sentId = sent.message_id;
  } catch (error) {
    await enqueueOwnerLog("errors", `Rich delivery problem (owner panel) in chat ${chatId}: ${safeErrorMessage(error)}`).catch(() => undefined);
  }
  if (currentId && sentId && currentId !== sentId) {
    await bot.api.deleteMessage(chatId, currentId).catch(() => undefined);
  }
  if (storedId && storedId !== currentId && storedId !== sentId) {
    await bot.api.deleteMessage(chatId, storedId).catch(() => undefined);
  }
  if (sentId) await remember(chatId, telegramUserId, sentId);
}

export function previewText(screen: PanelScreen): string {
  return `${screen.html}\n\n[${screen.buttons.join(" | ")}]`;
}
