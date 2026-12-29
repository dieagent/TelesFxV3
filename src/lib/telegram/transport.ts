import { Bot, InputFile } from "grammy";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { cachedBotToken } from "@/lib/telegram/token";
import { htmlToBlocks, resolveRichText, type RichBlock } from "@/copy/blocks";
import { replaceEmojiTokensWithUnicode, resolveEmoji, resolveEmojiHtml } from "@/lib/emoji/resolve";

let boundBot: Bot | null = null;

export function bindTransportBot(bot: Bot): void {
  boundBot = bot;
}

/** Turns `{e:key}` tokens into rich custom emoji nodes using the DB emoji pools. */
async function resolvedBlocks(html: string): Promise<RichBlock[]> {
  return (await resolveRichText(htmlToBlocks(html), async (key) => {
    const resolved = await resolveEmoji(key);
    return { customEmojiId: resolved.customEmojiId, unicode: resolved.unicode };
  })) as RichBlock[];
}

async function resolvedHtml(html: string): Promise<string> {
  return replaceEmojiTokensWithUnicode(await resolveEmojiHtml(html).catch(() => html));
}

export function botTransport(bot: Bot): TelegramTransport {
  return {
    async sendMessage(chatId, html) {
      try {
        const sent = await bot.api.sendRichMessage(chatId, { blocks: (await resolvedBlocks(html)) as never });
        return { messageId: sent.message_id };
      } catch {
        const sent = await bot.api.sendRichMessage(chatId, { html: await resolvedHtml(html) });
        return { messageId: sent.message_id };
      }
    },
    async sendPhoto(chatId, photo, caption, filename) {
      try {
        const sent = await bot.api.sendRichMessage(chatId, {
          blocks: [
            { type: "photo", photo: { type: "photo", media: new InputFile(photo, filename) } },
            ...(await resolvedBlocks(caption)),
          ] as never,
        });
        return { messageId: sent.message_id };
      } catch {
        const sent = await bot.api.sendRichMessage(chatId, {
          html: `<img src="tg://photo?id=card"/>${await resolvedHtml(caption)}`,
          media: [{ id: "card", media: { type: "photo", media: new InputFile(photo, filename) } }],
        });
        return { messageId: sent.message_id };
      }
    },
    async editMessage(chatId, messageId, html) {
      try {
        await bot.api.editMessageText(chatId, messageId, { blocks: (await resolvedBlocks(html)) as never });
      } catch {
        await bot.api.editMessageText(chatId, messageId, { html: await resolvedHtml(html) });
      }
    },
  };
}

export function optionalBotTransport(): TelegramTransport | null {
  const token = cachedBotToken();
  if (!token) return null;
  return botTransport(boundBot ?? new Bot(token));
}
