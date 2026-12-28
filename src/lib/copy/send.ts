import { InlineKeyboard, type Bot, type Context } from "grammy";
import { keyboardFromCopy } from "@/lib/copy/keyboard";
import { renderCopy } from "@/lib/copy/store";
import type { CopyLists, CopyValues } from "@/lib/copy/types";

export async function sendCopy(
  bot: Bot,
  ctx: Context,
  key: string,
  values: CopyValues = {},
  lists: CopyLists = {},
  locale = "en",
  extra?: InlineKeyboard,
): Promise<void> {
  const rendered = await renderCopy(key, values, lists, locale);
  const keyboard = extra ?? keyboardFromCopy(rendered.buttons);
  const chatId = ctx.chat?.id;
  if (!chatId) return;

  const ephemeral =
    ctx.callbackQuery && ctx.chat?.type !== "private"
      ? { callback_query_id: ctx.callbackQuery.id }
      : undefined;

  if (rendered.rich) {
    try {
      await bot.api.sendRichMessage(chatId, rendered.rich as never, {
        reply_markup: keyboard,
        ephemeral_message_parameters: ephemeral,
      });
      return;
    } catch {
      // Rich send failed. The HTML body below is the fallback.
    }
  }

  try {
    await bot.api.sendRichMessage(chatId, { html: rendered.text }, {
      reply_markup: keyboard,
      ephemeral_message_parameters: ephemeral,
    });
    return;
  } catch {
    await bot.api.sendMessage(chatId, rendered.text, {
      parse_mode: rendered.parseMode ?? undefined,
      reply_markup: keyboard,
      ephemeral_message_parameters: ephemeral,
    });
  }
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
