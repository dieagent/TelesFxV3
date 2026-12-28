import { InlineKeyboard, type Bot, type Context } from "grammy";
import { keyboardFromCopy } from "@/lib/copy/keyboard";
import { renderCopy } from "@/lib/copy/store";
import type { CopyLists, CopyValues } from "@/lib/copy/types";
import { resolveButtonIcons } from "@/lib/emoji/resolve";
import { threadParams, type ThreadParams } from "@/lib/telegram/thread";
import { sendRichDesk } from "@/copy/sendRich";
import { renderRich } from "@/copy/renderRich";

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
  await sendCopyToChat(bot, chatId, key, values, lists, locale, extra, ephemeral, threadParams(ctx));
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
    buttons: prepared.buttons,
    fallbackHtml: prepared.fallbackHtml,
  }, {
    ephemeral_message_parameters: ephemeral,
    ...thread,
  });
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
  return { caption: rendered.text, keyboard: keyboardFromCopy(rendered.buttons) };
}
