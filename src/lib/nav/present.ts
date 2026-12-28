import { InputFile, type Bot, type Context } from "grammy";
import { keyboardFromCopy } from "@/lib/copy/keyboard";
import { fallbackHtml, legacyHtmlToRich, richButtonsHtml, stripCustomEmoji } from "@/lib/copy/rich";
import type { CopyButton } from "@/lib/copy/types";
import { sql, sqlOne } from "@/lib/db";
import { resolveButtonIcons, resolveEmojiHtml } from "@/lib/emoji/resolve";
import type { DeskScreen } from "@/lib/nav/types";
import { safeErrorMessage } from "@/lib/telegram/redact";
import { threadParams } from "@/lib/telegram/thread";

type Prepared = {
  richHtml: string;
  fallbackHtml: string;
  caption: string;
  buttons: CopyButton[][];
  keyboard: ReturnType<typeof keyboardFromCopy>;
};

export async function presentDesk(bot: Bot, ctx: Context, screen: DeskScreen): Promise<void> {
  const chatId = ctx.chat?.id;
  if (!chatId) return;
  const prepared = await prepare(screen);
  const tapped = callbackMessage(ctx);
  const state = await loadState(chatId);
  const thread = threadParams(ctx);

  if (ctx.callbackQuery && tapped?.messageId) {
    const current = tapped.messageId === state?.last_bot_message_id;
    if (current) {
      const edited = await editInPlace(bot, chatId, tapped.messageId, Boolean(tapped.hasPhoto), screen, prepared);
      if (edited) {
        await remember(chatId, tapped.messageId, screen.id, state?.history ?? []);
        return;
      }
    }
    const sentId = await sendScreen(bot, chatId, screen, prepared, thread);
    if (sentId) {
      await deleteQuiet(bot, chatId, tapped.messageId);
      if (state?.last_bot_message_id && state.last_bot_message_id !== tapped.messageId) {
        await deleteQuiet(bot, chatId, state.last_bot_message_id);
      }
      await remember(chatId, sentId, screen.id, pushHistory(state?.history ?? [], state?.last_screen ?? null));
    }
    return;
  }

  if (ctx.chat?.type === "private") {
    await clearReplyKeyboard(bot, chatId, state?.reply_keyboard_cleared ?? false);
    if (state?.last_bot_message_id) await deleteQuiet(bot, chatId, state.last_bot_message_id);
    if (ctx.message?.message_id) await deleteQuiet(bot, chatId, ctx.message.message_id);
  }
  const sentId = await sendScreen(bot, chatId, screen, prepared, thread);
  if (sentId) await remember(chatId, sentId, screen.id, pushHistory(state?.history ?? [], state?.last_screen ?? null));
}

export async function presentChat(bot: Bot, chatId: number, screen: DeskScreen): Promise<number | null> {
  const prepared = await prepare(screen);
  const state = await loadState(chatId);
  if (state?.last_bot_message_id) await deleteQuiet(bot, chatId, state.last_bot_message_id);
  const sentId = await sendScreen(bot, chatId, screen, prepared, {});
  if (sentId) await remember(chatId, sentId, screen.id, pushHistory(state?.history ?? [], state?.last_screen ?? null));
  return sentId;
}

/** Sends a smoke-test screen without deleting earlier preview messages. */
export async function presentPreviewChat(bot: Bot, chatId: number, screen: DeskScreen): Promise<number | null> {
  const prepared = await prepare(screen);
  return sendScreen(bot, chatId, screen, prepared, {});
}

async function prepare(screen: DeskScreen): Promise<Prepared> {
  const withEmoji = await resolveEmojiHtml(screen.html);
  const richBody = legacyHtmlToRich(withEmoji);
  const iconKeys = screen.buttons.flatMap((row) => row.map((button) => button.icon_key).filter((key): key is string => Boolean(key)));
  const icons = await resolveButtonIcons(iconKeys);
  const richHtml = `${richBody}${richBody.includes("<tg-button-row") ? "" : richButtonsHtml(screen.buttons, icons)}`;
  const fallback = fallbackHtml(richHtml);
  return {
    richHtml,
    fallbackHtml: fallback,
    caption: fallback.slice(0, 1000),
    buttons: screen.buttons,
    keyboard: keyboardFromCopy(screen.buttons, icons),
  };
}

async function sendScreen(
  bot: Bot,
  chatId: number,
  screen: DeskScreen,
  prepared: Prepared,
  thread: { message_thread_id?: number; direct_messages_topic_id?: number },
): Promise<number | null> {
  if (screen.photo) {
    try {
      const message = await bot.api.sendRichMessage(chatId, {
        html: `<img src="tg://photo?id=card"/>${prepared.richHtml}`,
        media: [{ id: "card", media: { type: "photo", media: new InputFile(screen.photo.buffer, screen.photo.filename) } }],
      }, thread);
      return message.message_id;
    } catch (error) {
      console.error("rich photo failed", screen.id, safeErrorMessage(error));
      try {
        const message = await bot.api.sendPhoto(chatId, new InputFile(screen.photo.buffer, screen.photo.filename), {
          caption: prepared.caption,
          parse_mode: "HTML",
          reply_markup: prepared.keyboard,
          ...thread,
        });
        return message.message_id;
      } catch (photoError) {
        console.error("sendPhoto failed", screen.id, safeErrorMessage(photoError));
      }
    }
  }
  try {
    const message = await bot.api.sendRichMessage(chatId, { html: prepared.richHtml }, thread);
    return message.message_id;
  } catch (error) {
    console.error("sendRichMessage failed", screen.id, safeErrorMessage(error));
    if (isCustomEmojiError(error)) {
      try {
        const message = await bot.api.sendRichMessage(chatId, { html: stripCustomEmoji(prepared.richHtml) }, thread);
        return message.message_id;
      } catch (retryError) {
        console.error("sendRichMessage retry failed", screen.id, safeErrorMessage(retryError));
      }
    }
  }
  const message = await bot.api.sendMessage(chatId, prepared.fallbackHtml, {
    parse_mode: "HTML",
    reply_markup: prepared.keyboard,
    ...thread,
  });
  return message.message_id;
}

async function editInPlace(
  bot: Bot,
  chatId: number,
  messageId: number,
  hasPhoto: boolean,
  screen: DeskScreen,
  prepared: Prepared,
): Promise<boolean> {
  try {
    if (screen.photo) {
      if (hasPhoto) {
        await bot.api.editMessageMedia(chatId, messageId, {
          type: "photo",
          media: new InputFile(screen.photo.buffer, screen.photo.filename),
          caption: prepared.caption,
          parse_mode: "HTML",
        }, { reply_markup: prepared.keyboard });
        return true;
      }
      await bot.api.editMessageText(chatId, messageId, {
        html: `<img src="tg://photo?id=card"/>${prepared.richHtml}`,
        media: [{ id: "card", media: { type: "photo", media: new InputFile(screen.photo.buffer, screen.photo.filename) } }],
      });
      return true;
    }
    if (hasPhoto) return false;
    await bot.api.editMessageText(chatId, messageId, { html: prepared.richHtml });
    return true;
  } catch (error) {
    const message = safeErrorMessage(error).toLowerCase();
    if (message.includes("not modified")) return true;
    console.error("edit in place failed", screen.id, safeErrorMessage(error));
    return false;
  }
}

function callbackMessage(ctx: Context): { messageId: number; hasPhoto: boolean } | null {
  const message = ctx.callbackQuery?.message;
  if (!message || !("message_id" in message)) return null;
  return { messageId: message.message_id, hasPhoto: "photo" in message && Array.isArray(message.photo) };
}

async function loadState(chatId: number) {
  return sqlOne<{ last_bot_message_id: number | null; last_screen: string | null; history: string[]; reply_keyboard_cleared: boolean }>(
    "select last_bot_message_id, last_screen, history, reply_keyboard_cleared from chat_nav_state where chat_id = $1",
    [chatId],
  ).catch(() => null);
}

async function remember(chatId: number, messageId: number, screen: string, history: string[]): Promise<void> {
  await sql(
    `insert into chat_nav_state (chat_id, last_bot_message_id, last_screen, history, updated_at)
     values ($1,$2,$3,$4, now())
     on conflict (chat_id) do update set last_bot_message_id = excluded.last_bot_message_id, last_screen = excluded.last_screen, history = excluded.history, updated_at = now()`,
    [chatId, messageId, screen, history],
  ).catch(() => undefined);
}

function pushHistory(history: string[], screen: string | null): string[] {
  if (!screen) return history.slice(-8);
  return [...history.filter((item) => item !== screen), screen].slice(-8);
}

export async function previousScreen(chatId: number): Promise<string | null> {
  const state = await loadState(chatId);
  return state?.history?.at(-1) ?? state?.last_screen ?? null;
}

async function deleteQuiet(bot: Bot, chatId: number, messageId: number): Promise<void> {
  try {
    await bot.api.deleteMessage(chatId, messageId);
  } catch {
    // The message may already be gone, or Telegram may refuse the delete.
  }
}

async function clearReplyKeyboard(bot: Bot, chatId: number, already: boolean): Promise<void> {
  if (already) return;
  try {
    const message = await bot.api.sendMessage(chatId, "Desk keyboard updated.", { reply_markup: { remove_keyboard: true } });
    await deleteQuiet(bot, chatId, message.message_id);
  } catch {
    // Ignore if the chat cannot receive the cleanup message.
  }
  await sql(
    `insert into chat_nav_state (chat_id, reply_keyboard_cleared, updated_at) values ($1, true, now())
     on conflict (chat_id) do update set reply_keyboard_cleared = true, updated_at = now()`,
    [chatId],
  ).catch(() => undefined);
}

function isCustomEmojiError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return message.includes("emoji") || message.includes("entity") || message.includes("premium");
}

export async function scheduleCleanup(chatId: number, messageId: number, seconds = 8): Promise<void> {
  await sql(
    "insert into chat_cleanup (chat_id, message_id, delete_after) values ($1,$2, now() + ($3 || ' seconds')::interval)",
    [chatId, messageId, String(seconds)],
  ).catch(() => undefined);
}

export async function flushCleanup(bot: Bot): Promise<number> {
  const rows = await sql<{ id: string; chat_id: string; message_id: string }>(
    "select id::text, chat_id::text, message_id::text from chat_cleanup where delete_after <= now() order by id limit 40",
  ).catch(() => []);
  let deleted = 0;
  for (const row of rows) {
    await deleteQuiet(bot, Number(row.chat_id), Number(row.message_id));
    await sql("delete from chat_cleanup where id = $1", [row.id]).catch(() => undefined);
    deleted += 1;
  }
  return deleted;
}
