import { Bot, InputFile } from "grammy";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { cachedBotToken } from "@/lib/telegram/token";
import { htmlToBlocks } from "@/copy/blocks";

let boundBot: Bot | null = null;

export function bindTransportBot(bot: Bot): void {
  boundBot = bot;
}

export function botTransport(bot: Bot): TelegramTransport {
  return {
    async sendMessage(chatId, html) {
      try {
        const sent = await bot.api.sendRichMessage(chatId, { blocks: htmlToBlocks(html) as never });
        return { messageId: sent.message_id };
      } catch {
        const sent = await bot.api.sendRichMessage(chatId, { html });
        return { messageId: sent.message_id };
      }
    },
    async sendPhoto(chatId, photo, caption, filename) {
      try {
        const sent = await bot.api.sendRichMessage(chatId, {
          blocks: [
            { type: "photo", photo: { type: "photo", media: new InputFile(photo, filename) } },
            ...htmlToBlocks(caption),
          ] as never,
        });
        return { messageId: sent.message_id };
      } catch {
        const sent = await bot.api.sendRichMessage(chatId, {
          html: `<img src="tg://photo?id=card"/>${caption}`,
          media: [{ id: "card", media: { type: "photo", media: new InputFile(photo, filename) } }],
        });
        return { messageId: sent.message_id };
      }
    },
    async editMessage(chatId, messageId, html) {
      try {
        await bot.api.editMessageText(chatId, messageId, { blocks: htmlToBlocks(html) as never });
      } catch {
        await bot.api.editMessageText(chatId, messageId, { html });
      }
    },
  };
}

export function optionalBotTransport(): TelegramTransport | null {
  const token = cachedBotToken();
  if (!token) return null;
  return botTransport(boundBot ?? new Bot(token));
}
