import { InlineKeyboard, type Bot, type Context } from "grammy";
import { keyboardFromCopy } from "@/lib/copy/keyboard";
import { fallbackHtml, legacyHtmlToRich, richButtonsHtml, stripCustomEmoji } from "@/lib/copy/rich";
import { renderCopy } from "@/lib/copy/store";
import { fillTemplate } from "@/lib/copy/render";
import { pickCopyVariant } from "@/lib/copy/variants";
import type { CopyLists, CopyValues } from "@/lib/copy/types";
import { resolveButtonIcons, resolveEmojiHtml } from "@/lib/emoji/resolve";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { safeErrorMessage } from "@/lib/telegram/redact";
import { threadParams, type ThreadParams } from "@/lib/telegram/thread";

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
  const rendered = await renderPrepared(key, values, lists, locale, extra, String(chatId));
  try {
    await bot.api.sendRichMessage(chatId, { html: rendered.richHtml }, {
      ephemeral_message_parameters: ephemeral,
      ...thread,
    });
    return;
  } catch (error) {
    console.error("sendRichMessage failed", key, safeErrorMessage(error));
    if (isCustomEmojiError(error)) {
      await noteCustomEmojiFallback(error);
      try {
        await bot.api.sendRichMessage(chatId, { html: stripCustomEmoji(rendered.richHtml) }, {
          ephemeral_message_parameters: ephemeral,
          ...thread,
        });
        return;
      } catch (retryError) {
        console.error("sendRichMessage retry failed", key, safeErrorMessage(retryError));
      }
    }
  }

  await bot.api.sendMessage(chatId, rendered.fallbackHtml, {
    parse_mode: "HTML",
    reply_markup: rendered.keyboard,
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
