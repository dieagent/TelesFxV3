import { InlineKeyboard, type Bot, type Context } from "grammy";
import { keyboardFromCopy } from "@/lib/copy/keyboard";
import { fallbackHtml, legacyHtmlToRich, richButtonsHtml, stripCustomEmoji } from "@/lib/copy/rich";
import { renderCopy } from "@/lib/copy/store";
import { fillTemplate } from "@/lib/copy/render";
import { pickCopyVariant } from "@/lib/copy/variants";
import type { CopyLists, CopyValues } from "@/lib/copy/types";
import { resolveButtonIcons, resolveEmojiHtml } from "@/lib/emoji/resolve";
import { sql, sqlOne } from "@/lib/db";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { safeErrorMessage } from "@/lib/telegram/redact";
import { threadParams, type ThreadParams } from "@/lib/telegram/thread";

const NAV_ROW = `<tg-button-row align="center"><tg-button type="callback_data" data="nav:back">Back</tg-button><tg-button type="callback_data" data="nav:home">Home</tg-button></tg-button-row>`;

function looksLikeHome(html: string): boolean {
  return html.includes('data="hub:sig"') || html.includes('data="hub:mkt"') || html.includes('data="hub:vip"');
}

function withDeskNav(html: string, keyboard: InlineKeyboard, home: boolean): { html: string; keyboard: InlineKeyboard } {
  const hasBack = html.includes('data="nav:back"') || keyboard.inline_keyboard.flat().some((button) => "callback_data" in button && button.callback_data === "nav:back");
  const hasHome = html.includes('data="nav:home"') || keyboard.inline_keyboard.flat().some((button) => "callback_data" in button && button.callback_data === "nav:home");
  if (home || looksLikeHome(html) || (hasBack && hasHome)) return { html, keyboard };
  const missing = [
    hasBack ? "" : `<tg-button type="callback_data" data="nav:back">Back</tg-button>`,
    hasHome ? "" : `<tg-button type="callback_data" data="nav:home">Home</tg-button>`,
  ].join("");
  const next = new InlineKeyboard();
  for (const row of keyboard.inline_keyboard) next.row(...row);
  const row: Array<{ text: string; callback_data: string }> = [];
  if (!hasBack) row.push({ text: "Back", callback_data: "nav:back" });
  if (!hasHome) row.push({ text: "Home", callback_data: "nav:home" });
  if (row.length) next.row(...row);
  return { html: `${html}<tg-button-row align="center">${missing}</tg-button-row>`, keyboard: next };
}

async function rememberDeskMessage(chatId: number, messageId: number): Promise<void> {
  await sql(
    `insert into chat_nav_state (chat_id, last_bot_message_id, updated_at)
     values ($1,$2, now())
     on conflict (chat_id) do update set last_bot_message_id = excluded.last_bot_message_id, updated_at = now()`,
    [chatId, messageId],
  ).catch(() => undefined);
}

async function deleteQuiet(bot: Bot, chatId: number, messageId: number): Promise<void> {
  await bot.api.deleteMessage(chatId, messageId).catch(() => undefined);
}

let customEmojiFallbackLogged = false;

export async function sendCopy(
  bot: Bot,
  ctx: Context,
  key: string,
  values: CopyValues = {},
  lists: CopyLists = {},
  locale = "en",
  extra?: InlineKeyboard,
): Promise<void> {
  const chatId = ctx.chat?.id;
  if (!chatId) return;
  const ephemeral =
    ctx.callbackQuery && ctx.chat?.type !== "private"
      ? { callback_query_id: ctx.callbackQuery.id }
      : undefined;
  const rendered = await renderPrepared(key, values, lists, locale, extra, String(chatId));
  const nav = withDeskNav(rendered.richHtml, rendered.keyboard ?? new InlineKeyboard(), key === "menu.main" || key === "menu.main_owner");
  const tapped = ctx.callbackQuery?.message && "message_id" in ctx.callbackQuery.message ? ctx.callbackQuery.message : null;
  const invoice = Boolean(tapped && "invoice" in tapped && tapped.invoice);
  if (ctx.callbackQuery && tapped && ctx.chat?.type === "private" && !invoice) {
    try {
      await bot.api.editMessageText(chatId, tapped.message_id, { html: nav.html });
      await rememberDeskMessage(chatId, tapped.message_id);
      return;
    } catch {
      // Send a fresh screen below and remove the stale one.
    }
  }
  const sentId = await deliverCopy(bot, chatId, nav.html, nav.keyboard, ephemeral, threadParams(ctx), key);
  if (ctx.chat?.type === "private" && sentId) {
    if (tapped && !invoice && tapped.message_id !== sentId) await deleteQuiet(bot, chatId, tapped.message_id);
    const state = await sqlOne<{ last_bot_message_id: number | null }>(
      "select last_bot_message_id from chat_nav_state where chat_id = $1",
      [chatId],
    ).catch(() => null);
    if (state?.last_bot_message_id && state.last_bot_message_id !== sentId && state.last_bot_message_id !== tapped?.message_id) {
      await deleteQuiet(bot, chatId, state.last_bot_message_id);
    }
    await rememberDeskMessage(chatId, sentId);
  }
}

export async function sendCopyToChat(
  bot: Bot,
  chatId: number,
  key: string,
  values: CopyValues = {},
  lists: CopyLists = {},
  locale = "en",
  extra?: InlineKeyboard,
  ephemeral?: { callback_query_id: string },
  thread: ThreadParams = {},
): Promise<void> {
  const rendered = await renderPrepared(key, values, lists, locale, extra, String(chatId));
  await deliverCopy(bot, chatId, rendered.richHtml, rendered.keyboard ?? new InlineKeyboard(), ephemeral, thread, key);
}

async function deliverCopy(
  bot: Bot,
  chatId: number,
  html: string,
  keyboard: InlineKeyboard,
  ephemeral: { callback_query_id: string } | undefined,
  thread: ThreadParams,
  key: string,
): Promise<number | null> {
  try {
    const sent = await bot.api.sendRichMessage(chatId, { html }, {
      ephemeral_message_parameters: ephemeral,
      ...thread,
    });
    return sent.message_id;
  } catch (error) {
    console.error("sendRichMessage failed", key, safeErrorMessage(error));
    if (isCustomEmojiError(error)) {
      await noteCustomEmojiFallback(error);
      try {
        const sent = await bot.api.sendRichMessage(chatId, { html: stripCustomEmoji(html) }, {
          ephemeral_message_parameters: ephemeral,
          ...thread,
        });
        return sent.message_id;
      } catch (retryError) {
        console.error("sendRichMessage retry failed", key, safeErrorMessage(retryError));
      }
    }
  }
  const sent = await bot.api.sendMessage(chatId, fallbackHtml(html), {
    parse_mode: "HTML",
    reply_markup: keyboard,
    ephemeral_message_parameters: ephemeral,
    ...thread,
  });
  return sent.message_id;
}

async function renderPrepared(
  key: string,
  values: CopyValues,
  lists: CopyLists,
  locale: string,
  extra?: InlineKeyboard,
  chatId = "global",
) {
  const base = await renderCopy(key, values, lists, locale);
  const picked = await pickCopyVariant(key, chatId, base.text);
  const rendered = picked.body === base.text ? base : { ...base, text: fillTemplate(picked.body, values, { html: true }) };
  const withEmoji = await resolveEmojiHtml(rendered.text);
  const richBody = legacyHtmlToRich(withEmoji);
  const iconKeys = rendered.buttons.flatMap((row) => row.map((button) => button.icon_key).filter((key): key is string => Boolean(key)));
  const icons = await resolveButtonIcons(iconKeys);
  const buttonsHtml = richBody.includes("<tg-button-row") ? "" : richButtonsHtml(rendered.buttons, icons);
  const richHtml = `${richBody}${buttonsHtml}`;
  const keyboard = extra ?? keyboardFromCopy(rendered.buttons, icons);
  return {
    richHtml,
    fallbackHtml: fallbackHtml(richHtml),
    keyboard,
  };
}

function isCustomEmojiError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return message.includes("emoji") || message.includes("entity") || message.includes("premium");
}

async function noteCustomEmojiFallback(error: unknown): Promise<void> {
  if (customEmojiFallbackLogged) return;
  customEmojiFallbackLogged = true;
  await enqueueOwnerLog("errors", `Custom emoji was rejected, so the desk fell back to plain unicode. ${safeErrorMessage(error)}`);
}

export async function copyCaption(
  key: string,
  values: CopyValues = {},
  lists: CopyLists = {},
  locale = "en",
): Promise<{ caption: string; keyboard: ReturnType<typeof keyboardFromCopy> }> {
  const rendered = await renderCopy(key, values, lists, locale);
  return { caption: rendered.text, keyboard: keyboardFromCopy(rendered.buttons) };
}
