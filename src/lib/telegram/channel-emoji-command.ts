import type { Bot } from "grammy";
import { isOwnerAsync } from "@/lib/config";
import { setSetting } from "@/lib/signals/settings";
import { channelEmojiMode } from "@/lib/telegram/channel-forward";

export function registerChannelEmojiCommand(bot: Bot): void {
  bot.command("channelemoji", async (ctx) => {
    if (ctx.chat.type !== "private" || !await isOwnerAsync(ctx.from?.id)) return;
    const action = ctx.match.toString().trim().toLowerCase();
    if (action === "test") {
      await ctx.reply("Test posts in the channels are switched off, as you asked. Nothing was posted.");
      return;
    }
    if (action === "on" || action === "off") {
      await setSetting("channel_emoji_mode", action === "on" ? "forward" : "direct", ctx.from?.id);
      await ctx.reply(action === "on"
        ? "On. Channel posts keep premium emoji and show \"Forwarded from\"."
        : "Off. Channel posts go straight to the channel, without premium emoji.");
      return;
    }
    const mode = await channelEmojiMode();
    await ctx.reply(`Channel premium emoji: ${mode === "forward" ? "on" : "off"}.\n/channelemoji on or /channelemoji off changes it.`);
  });
}
