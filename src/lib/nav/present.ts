import { InlineKeyboard, InputFile, type Bot, type Context } from "grammy";
import { renderRich, stripCustomEmojiBlocks } from "@/copy/renderRich";
import { situationForScreen } from "@/copy/situations";
import type { CopyButton } from "@/lib/copy/types";
import { sql, sqlOne } from "@/lib/db";
import type { DeskScreen } from "@/lib/nav/types";
import { safeErrorMessage } from "@/lib/telegram/redact";
import { threadParams } from "@/lib/telegram/thread";

type Prepared = {
  html: string;
  blocks: unknown[];
  buttons: CopyButton[][];
  photo?: DeskScreen["photo"];
};

function buildFallbackKeyboard(buttons: CopyButton[][]): InlineKeyboard | undefined {
  if (!buttons.length) return undefined;
  const kb = new InlineKeyboard();
  let hasAny = false;
  buttons.forEach((row, rowIndex) => {
    if (rowIndex > 0 && hasAny) kb.row();
    for (const btn of row) {
      if (btn.url) {
        kb.url(btn.text, btn.url);
        hasAny = true;
      } else if (btn.callback_data) {
        kb.text(btn.text, btn.callback_data);
        hasAny = true;
      } else if (btn.copy_text) {
        kb.copyText(btn.text, btn.copy_text);
        hasAny = true;
      }
    }
  });
  return hasAny ? kb : undefined;
}

function toPlainCaption(html: string): string {
  return html
    .replace(/<details>\s*<summary>(.*?)<\/summary>/gi, "\n<b>$1</b>\n")
    .replace(/<\/?(details|table|tbody|thead|tr)[^>]*>/gi, "\n")
    .replace(/<\/?(td|th)[^>]*>/gi, " ")
    .replace(/<\/?(h[1-6]|p|footer|ul|ol|li)[^>]*>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 980);
}

export async function presentDesk(bot: Bot, ctx: Context, screen: DeskScreen): Promise<void> {
  const chatId = ctx.chat?.id;
  if (!chatId) return;
  const prepared = await prepare(screen, chatId);
  const tapped = callbackMessage(ctx);
  const state = await loadState(chatId);
  const thread = threadParams(ctx);

  if (ctx.callbackQuery && tapped?.messageId) {
    const current = tapped.messageId === state?.last_bot_message_id;
    if (current) {
      const edited = await editInPlace(bot, chatId, tapped.messageId, prepared);
      if (edited) {
        await remember(chatId, tapped.messageId, screen.id, state?.history ?? []);
        return;
      }
    }
    const sentId = await sendScreen(bot, chatId, prepared, thread);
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
  const sentId = await sendScreen(bot, chatId, prepared, thread);
  if (sentId) await remember(chatId, sentId, screen.id, pushHistory(state?.history ?? [], state?.last_screen ?? null));
}

export async function presentChat(bot: Bot, chatId: number, screen: DeskScreen): Promise<number | null> {
  const prepared = await prepare(screen, chatId);
  const state = await loadState(chatId);
  if (state?.last_bot_message_id) await deleteQuiet(bot, chatId, state.last_bot_message_id);
  const sentId = await sendScreen(bot, chatId, prepared, {});
  if (sentId) await remember(chatId, sentId, screen.id, pushHistory(state?.history ?? [], state?.last_screen ?? null));
  return sentId;
}

/** Sends a smoke-test screen without deleting earlier preview messages. */
export async function presentPreviewChat(bot: Bot, chatId: number, screen: DeskScreen): Promise<number | null> {
  const prepared = await prepare(screen, chatId);
  return sendScreen(bot, chatId, prepared, {});
}

async function prepare(screen: DeskScreen, chatId: number): Promise<Prepared> {
  const rendered = await renderRich(screen.situation ?? situationForScreen(screen.id), {
    chatId,
    values: screen.values,
    lists: screen.lists,
    buttons: screen.buttons,
    photo: screen.photo,
    fallbackHtml: screen.html,
    highlight: screen.id === "home",
  });
  return { html: rendered.html, blocks: rendered.blocks, buttons: screen.buttons, photo: screen.photo };
}

async function sendScreen(
  bot: Bot,
  chatId: number,
  prepared: Prepared,
  thread: { message_thread_id?: number; direct_messages_topic_id?: number },
): Promise<number | null> {
  try {
    const message = await bot.api.sendRichMessage(chatId, { blocks: prepared.blocks as never }, thread);
    return message.message_id;
  } catch (error) {
    console.error("rich blocks send failed", safeErrorMessage(error));
    if (isCustomEmojiError(error)) {
      try {
        const message = await bot.api.sendRichMessage(chatId, { blocks: stripCustomEmojiBlocks(prepared.blocks as never) as never }, thread);
        return message.message_id;
      } catch (retryError) {
        console.error("rich blocks retry failed", safeErrorMessage(retryError));
      }
    }
  }
  const reply_markup = buildFallbackKeyboard(prepared.buttons);
  try {
    if (prepared.photo) {
      const message = await bot.api.sendPhoto(
        chatId,
        new InputFile(prepared.photo.buffer, prepared.photo.filename),
        { caption: toPlainCaption(prepared.html), parse_mode: "HTML", reply_markup, ...thread },
      );
      return message.message_id;
    }
    const message = await bot.api.sendRichMessage(chatId, { html: prepared.html }, { ...thread, ...(reply_markup ? { reply_markup } : {}) } as never);
    return message.message_id;
  } catch (error) {
    console.error("rich html send failed", safeErrorMessage(error));
    return null;
  }
}

async function editInPlace(
  bot: Bot,
  chatId: number,
  messageId: number,
  prepared: Prepared,
): Promise<boolean> {
  try {
    await bot.api.editMessageText(chatId, messageId, { blocks: prepared.blocks as never });
    return true;
  } catch (error) {
    const message = safeErrorMessage(error).toLowerCase();
    if (message.includes("not modified")) return true;
    console.error("edit rich blocks failed", safeErrorMessage(error));
    if (prepared.photo) return false;
    try {
      const reply_markup = buildFallbackKeyboard(prepared.buttons);
      await bot.api.editMessageText(chatId, messageId, { html: prepared.html }, reply_markup ? ({ reply_markup } as never) : undefined);
      return true;
    } catch (retryError) {
      console.error("edit rich html failed", safeErrorMessage(retryError));
      return false;
    }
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

