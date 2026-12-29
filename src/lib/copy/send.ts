import { InlineKeyboard, type Bot, type Context } from "grammy";
import { keyboardFromCopy } from "@/lib/copy/keyboard";
import { renderCopy } from "@/lib/copy/store";
import type { CopyButton, CopyLists, CopyValues } from "@/lib/copy/types";
import { replaceEmojiTokensWithUnicode, resolveButtonIcons, resolveEmojiHtml } from "@/lib/emoji/resolve";
import { sql, sqlOne } from "@/lib/db";
import { threadParams, type ThreadParams } from "@/lib/telegram/thread";
import { editRichDesk, sendRichDesk } from "@/copy/sendRich";
import { renderRich } from "@/copy/renderRich";
import { loadButtonStyleConfig, styleButtons } from "@/lib/nav/buttons";

function looksLikeHome(buttons: CopyButton[][]): boolean {
  return buttons.flat().some((button) => button.callback_data === "hub:sig" || button.callback_data === "hub:mkt" || button.callback_data === "hub:vip");
}

function withDeskNav(buttons: CopyButton[][], home: boolean): CopyButton[][] {
  const flat = buttons.flat();
  const hasBack = flat.some((button) => button.callback_data === "nav:back" || /back/i.test(button.text));
  const hasHome = flat.some((button) => button.callback_data === "nav:home" || /home|menu|main desk/i.test(button.text));
  if (home || looksLikeHome(buttons) || (hasBack && hasHome)) return buttons;
  const row: CopyButton[] = [];
  if (!hasBack) row.push({ text: "Back", callback_data: "nav:back" });
  if (!hasHome) row.push({ text: "Home", callback_data: "nav:home" });
  return row.length ? [...buttons, row] : buttons;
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
  const row = await sqlOne<{ protected_message_ids: number[] | null }>(
    "select protected_message_ids from chat_nav_state where chat_id = $1",
    [chatId],
  ).catch(() => null);
  if (row?.protected_message_ids?.includes(messageId)) return;
  await bot.api.deleteMessage(chatId, messageId).catch(() => undefined);
}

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
  const prepared = await renderPrepared(key, values, lists, locale, extra, String(chatId));
  const sourceButtons = extra ? keyboardButtons(extra) : prepared.buttons;
  const buttons = withDeskNav(sourceButtons, key === "menu.main" || key === "menu.main_owner" || key.startsWith("onboarding."));
  const input = {
    situation: key,
    chatId,
    values,
    lists,
    buttons,
    fallbackHtml: prepared.fallbackHtml,
  };
  const tapped = ctx.callbackQuery?.message && "message_id" in ctx.callbackQuery.message ? ctx.callbackQuery.message : null;
  const invoice = Boolean(tapped && "invoice" in tapped && tapped.invoice);
  if (ctx.callbackQuery && tapped && ctx.chat?.type === "private" && !invoice) {
    const edited = await editRichDesk(bot, chatId, tapped.message_id, input);
    if (edited) {
      await rememberDeskMessage(chatId, tapped.message_id);
      return;
    }
  }
  const sentId = await sendRichDesk(bot, chatId, input, {
    ephemeral_message_parameters: ephemeral,
    ...threadParams(ctx),
  });
  if (ctx.chat?.type === "private" && sentId) {
    const receipt = key === "payment.success" || key === "vip.expired" || key === "vip.expiring";
    if (tapped && !invoice && tapped.message_id !== sentId) await deleteQuiet(bot, chatId, tapped.message_id);
    const state = await sqlOne<{ last_bot_message_id: number | null }>(
      "select last_bot_message_id from chat_nav_state where chat_id = $1",
      [chatId],
    ).catch(() => null);
    if (state?.last_bot_message_id && state.last_bot_message_id !== sentId && state.last_bot_message_id !== tapped?.message_id) {
      await deleteQuiet(bot, chatId, state.last_bot_message_id);
    }
    if (receipt) {
      const { protectChatMessage } = await import("@/lib/nav/present");
      await protectChatMessage(chatId, sentId);
    } else {
      await rememberDeskMessage(chatId, sentId);
    }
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
  const prepared = await renderPrepared(key, values, lists, locale, extra, String(chatId));
  await sendRichDesk(bot, chatId, {
    situation: key,
    chatId,
    values,
    lists,
    buttons: extra ? keyboardButtons(extra) : prepared.buttons,
    fallbackHtml: prepared.fallbackHtml,
  }, {
    ephemeral_message_parameters: ephemeral,
    ...thread,
  });
}

function keyboardButtons(keyboard: InlineKeyboard): CopyButton[][] {
  return keyboard.inline_keyboard.map((row) =>
    row.map((button) => ({
      text: button.text,
      callback_data: "callback_data" in button ? button.callback_data : undefined,
      url: "url" in button ? button.url : undefined,
    })),
  );
}

async function renderPrepared(
  key: string,
  values: CopyValues,
  lists: CopyLists,
  locale: string,
  extra?: InlineKeyboard,
  chatId = "global",
) {
  let fallbackHtml = `<h3>{e:gold} TELES FX V3</h3><p>Desk update.</p>`;
  let buttons: Awaited<ReturnType<typeof renderCopy>>["buttons"] = [];
  try {
    const base = await renderCopy(key, values, lists, locale);
    fallbackHtml = base.text;
    buttons = base.buttons;
  } catch {
    // Situation-only keys live in copy_variants and do not need a catalog row.
  }
  const rendered = await renderRich(key, { chatId, values, lists, buttons: extra ? undefined : buttons, fallbackHtml });
  const iconKeys = buttons.flatMap((row) => row.map((button) => button.icon_key).filter((item): item is string => Boolean(item)));
  const icons = await resolveButtonIcons(iconKeys);
  return {
    fallbackHtml: rendered.html,
    buttons: extra ? [] : buttons,
    keyboard: extra ?? keyboardFromCopy(buttons, icons),
  };
}

export async function copyCaption(
  key: string,
  values: CopyValues = {},
  lists: CopyLists = {},
  locale = "en",
): Promise<{ caption: string; keyboard: ReturnType<typeof keyboardFromCopy> }> {
  const rendered = await renderCopy(key, values, lists, locale);
  const caption = replaceEmojiTokensWithUnicode(await resolveEmojiHtml(rendered.text).catch(() => rendered.text));
  const buttons = styleButtons(rendered.buttons, await loadButtonStyleConfig());
  const icons = await resolveButtonIcons(buttons.flat().map(button => button.icon_key).filter((key): key is string => Boolean(key)));
  return { caption, keyboard: keyboardFromCopy(buttons, icons) };
}
