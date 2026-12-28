import { Bot, InputFile } from "grammy";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { cachedBotToken } from "@/lib/telegram/token";

let boundBot: Bot | null = null;

export function bindTransportBot(bot: Bot): void {
  boundBot = bot;
}

export function botTransport(bot: Bot): TelegramTransport {
  return {
    async sendMessage(chatId, html) {
      const sent = await bot.api.sendMessage(chatId, html, { parse_mode: "HTML" });
      return { messageId: sent.message_id };
    },
    async sendPhoto(chatId, photo, caption, filename) {
      const sent = await bot.api.sendPhoto(chatId, new InputFile(photo, filename), { caption, parse_mode: "HTML" });
      return { messageId: sent.message_id };
    },
    async editMessage(chatId, messageId, html) {
      try {
        await bot.api.editMessageCaption(chatId, messageId, { caption: html, parse_mode: "HTML" });
      } catch {
        await bot.api.editMessageText(chatId, messageId, html, { parse_mode: "HTML" });
      }
    },
  };
}

export function optionalBotTransport(): TelegramTransport | null {
  const token = cachedBotToken();
  if (!token) return null;
  return botTransport(boundBot ?? new Bot(token));
}
