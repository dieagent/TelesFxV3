import { InlineKeyboard, InputFile, type Bot, type Context } from "grammy";
import { renderRich, stripCustomEmojiBlocks } from "@/copy/renderRich";
import { richButtonsHtml } from "@/lib/copy/rich";
import { resolveButtonIcons } from "@/lib/emoji/resolve";
import { loadButtonStyleConfig, styleButtons } from "@/lib/nav/buttons";
import { enqueueOwnerLog } from "@/lib/owner-log";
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

  if (ctx.chat?.type === "private") {
    await clearReplyKeyboard(bot, chatId, state?.reply_keyboard_cleared ?? false);
  }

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
  const buttons = styleButtons(screen.buttons, await loadButtonStyleConfig());
  const rendered = await renderRich(screen.situation ?? situationForScreen(screen.id), {
    chatId,
    values: screen.values,
    lists: screen.lists,
    buttons,
    photo: screen.photo,
    fallbackHtml: screen.html,
    highlight: screen.id === "home",
    appendHtml: screen.appendHtml,
  });
  return { html: rendered.html, blocks: rendered.blocks, buttons, photo: screen.photo };
}

async function logFallback(stage: string, chatId: number, error: unknown): Promise<void> {
  const message = safeErrorMessage(error);
  console.error(stage, message);
  await enqueueOwnerLog("errors", `Rich delivery problem (${stage}) in chat ${chatId}: ${message}`).catch(() => undefined);
}

async function richHtmlPayload(prepared: Prepared): Promise<Record<string, unknown>> {
  const iconKeys = prepared.buttons.flatMap((row) => row.map((button) => button.icon_key).filter((key): key is string => Boolean(key)));
  const icons = await resolveButtonIcons(iconKeys).catch(() => ({} as Record<string, string>));
  const buttonsHtml = richButtonsHtml(prepared.buttons, icons);
  if (prepared.photo) {
    return {
      html: `<img src="tg://photo?id=screen"/>${prepared.html}${buttonsHtml}`,
      media: [{ id: "screen", media: { type: "photo", media: new InputFile(prepared.photo.buffer, prepared.photo.filename) } }],
    };
  }
  return { html: `${prepared.html}${buttonsHtml}` };
}

/**
 * Every desk screen goes out as a rich message: Photo block (when there is a card or chart),
 * text blocks and Buttons blocks inside the message. No legacy reply_markup keyboard.
 */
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
    await logFallback("send blocks", chatId, error);
    if (isCustomEmojiError(error)) {
      try {
        const message = await bot.api.sendRichMessage(chatId, { blocks: stripCustomEmojiBlocks(prepared.blocks as never) as never }, thread);
        return message.message_id;
      } catch (retryError) {
        await logFallback("send blocks without custom emoji", chatId, retryError);
      }
    }
  }
  try {
    const message = await bot.api.sendRichMessage(chatId, (await richHtmlPayload(prepared)) as never, thread);
    return message.message_id;
  } catch (error) {
    await logFallback("send rich html", chatId, error);
  }
  // Last resort so the user is never left without a reply. Still rich, buttons inline in the html.
  try {
    const reply_markup = buildFallbackKeyboard(prepared.buttons);
    await logFallback("legacy fallback used", chatId, new Error("rich send failed twice"));
    if (prepared.photo) {
      const message = await bot.api.sendPhoto(
        chatId,
        new InputFile(prepared.photo.buffer, prepared.photo.filename),
        { caption: legacyCaption(prepared.html), reply_markup, ...thread },
      );
      return message.message_id;
    }
    const message = await bot.api.sendMessage(chatId, legacyCaption(prepared.html), { reply_markup, ...thread });
    return message.message_id;
  } catch (error) {
    await logFallback("legacy fallback", chatId, error);
    return null;
  }
}

function legacyCaption(html: string): string {
  return toPlainCaption(html).replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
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
    // A legacy photo message (old fallback) cannot be edited into rich content; it is replaced below.
    if (!message.includes("no text") && !message.includes("message can't be edited")) {
      await logFallback("edit blocks", chatId, error);
    }
    if (isCustomEmojiError(error)) {
      try {
        await bot.api.editMessageText(chatId, messageId, { blocks: stripCustomEmojiBlocks(prepared.blocks as never) as never });
        return true;
      } catch (retryError) {
        await logFallback("edit blocks without custom emoji", chatId, retryError);
      }
    }
  }
  try {
    await bot.api.editMessageText(chatId, messageId, (await richHtmlPayload(prepared)) as never);
    return true;
  } catch (error) {
    const message = safeErrorMessage(error).toLowerCase();
    if (message.includes("not modified")) return true;
    if (!message.includes("no text") && !message.includes("message can't be edited")) {
      await logFallback("edit rich html", chatId, error);
    }
    return false;
  }
}

function callbackMessage(ctx: Context): { messageId: number; hasPhoto: boolean } | null {
  const message = ctx.callbackQuery?.message;
  if (!message || !("message_id" in message)) return null;
  return { messageId: message.message_id, hasPhoto: "photo" in message && Array.isArray(message.photo) };
}

async function loadState(chatId: number) {
  return sqlOne<{ last_bot_message_id: number | null; last_screen: string | null; history: string[]; reply_keyboard_cleared: boolean; protected_message_ids: number[] | null }>(
    "select last_bot_message_id, last_screen, history, reply_keyboard_cleared, protected_message_ids from chat_nav_state where chat_id = $1",
    [chatId],
  ).catch(() => null);
}

export async function protectChatMessage(chatId: number, messageId: number): Promise<void> {
  await sql(
    `insert into chat_nav_state (chat_id, protected_message_ids, updated_at)
     values ($1, array[$2]::bigint[], now())
     on conflict (chat_id) do update set
       protected_message_ids = (
         select array(select distinct unnest(coalesce(chat_nav_state.protected_message_ids, '{}') || excluded.protected_message_ids))
       ),
       updated_at = now()`,
    [chatId, messageId],
  ).catch(() => undefined);
}

async function isProtected(chatId: number, messageId: number): Promise<boolean> {
  const state = await loadState(chatId);
  return Boolean(state?.protected_message_ids?.includes(messageId));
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
  if (await isProtected(chatId, messageId)) return;
  try {
    await bot.api.deleteMessage(chatId, messageId);
  } catch {
    // The message may already be gone, or Telegram may refuse the delete.
  }
}

export async function clearLegacyReplyKeyboard(bot: Bot, chatId: number): Promise<void> {
  const state = await loadState(chatId);
  await clearReplyKeyboard(bot, chatId, state?.reply_keyboard_cleared ?? false);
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

