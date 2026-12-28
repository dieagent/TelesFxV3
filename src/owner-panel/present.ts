import { InputFile, type Bot, type Context, type InlineKeyboard } from "grammy";
import { sql, sqlOne } from "@/lib/db";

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

  if (screen.photo) {
    const sent = await bot.api.sendPhoto(chatId, new InputFile(screen.photo, screen.photoName ?? "panel.png"), {
      caption: captionOf(screen.html),
      parse_mode: "HTML",
      reply_markup: screen.keyboard,
    });
    if (currentId && currentId !== sent.message_id) {
      await bot.api.deleteMessage(chatId, currentId).catch(() => undefined);
    }
    if (storedId && storedId !== currentId && storedId !== sent.message_id) {
      await bot.api.deleteMessage(chatId, storedId).catch(() => undefined);
    }
    await remember(chatId, telegramUserId, sent.message_id);
    return;
  }

  if (currentId) {
    try {
      await bot.api.editMessageText(chatId, currentId, { html: screen.html }, { reply_markup: screen.keyboard });
      await remember(chatId, telegramUserId, currentId);
      return;
    } catch {
      try {
        await bot.api.editMessageText(chatId, currentId, screen.html, {
          parse_mode: "HTML",
          reply_markup: screen.keyboard,
        });
        await remember(chatId, telegramUserId, currentId);
        return;
      } catch {
        // Replace the old message below.
      }
    }
  }

  let sentId: number | null = null;
  try {
    const sent = await bot.api.sendRichMessage(chatId, { html: screen.html }, { reply_markup: screen.keyboard });
    sentId = sent.message_id;
  } catch {
    const sent = await bot.api.sendMessage(chatId, screen.html, {
      parse_mode: "HTML",
      reply_markup: screen.keyboard,
    });
    sentId = sent.message_id;
  }
  if (currentId && sentId && currentId !== sentId) {
    await bot.api.deleteMessage(chatId, currentId).catch(() => undefined);
  }
  if (sentId) await remember(chatId, telegramUserId, sentId);
}

export function previewText(screen: PanelScreen): string {
  return `${screen.html}\n\n[${screen.buttons.join(" | ")}]`;
}
