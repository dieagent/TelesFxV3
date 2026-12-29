import type { Bot } from "grammy";
import { isOwnerAsync } from "@/lib/config";
import { storedChatId } from "@/lib/owner-ids";
import { setSetting } from "@/lib/signals/settings";
import { channelEmojiMode, countCustomEmoji, forwardToChannel } from "@/lib/telegram/channel-forward";
import { prepareChannelPost } from "@/lib/telegram/channel-ui";
import { safeErrorMessage } from "@/lib/telegram/redact";

const TEST_POST = "<h3>{e:new_signal} Channel test</h3><p>{e:ok} Checking how this channel shows emoji. This is not a signal.</p>";

/** Sends exactly one post, only when the owner asks for it, and reports what Telegram kept. */
async function sendTest(bot: Bot): Promise<string> {
  const channelId = Number((await storedChatId("signal_channel_id")) || process.env.SIGNAL_CHANNEL_ID || 0);
  if (!channelId) return "No signal channel is set.";
  let kept = 0;
  try {
    const { blocks } = await prepareChannelPost(TEST_POST, "signal");
    const id = await forwardToChannel(bot, channelId, blocks, (sent) => { kept = countCustomEmoji(sent); });
    if (id === null) return "The test did not reach the channel. The reason is in the owner log.";
    return kept
      ? `Test posted. Telegram kept ${kept} premium emoji. Check it in the channel, then send /channelemoji on to use this for every channel post.`
      : "Test posted, but Telegram returned no premium emoji.";
  } catch (error) {
    return `No clear answer from Telegram, so check the channel before testing again. ${safeErrorMessage(error)}`;
  }
}

export function registerChannelEmojiCommand(bot: Bot): void {
  bot.command("channelemoji", async (ctx) => {
    if (ctx.chat.type !== "private" || !await isOwnerAsync(ctx.from?.id)) return;
    const action = ctx.match.toString().trim().toLowerCase();
    if (action === "test") {
      await ctx.reply(await sendTest(bot));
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
    await ctx.reply(`Channel premium emoji: ${mode === "forward" ? "on" : "off"}.\n/channelemoji test posts one test in the channel.\n/channelemoji on or /channelemoji off changes it.`);
  });
}
