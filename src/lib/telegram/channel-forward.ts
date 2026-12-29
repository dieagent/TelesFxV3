import { GrammyError, type Bot } from "grammy";
import type { RichBlock } from "@/copy/blocks";
import { sqlOne } from "@/lib/db";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { refreshOwnerIds } from "@/lib/owner-ids";
import { safeErrorMessage } from "@/lib/telegram/redact";

/**
 * Telegram drops custom emoji from messages a bot posts straight into a channel: the owner's
 * Premium only covers private chats, groups and supergroups. A message that already carries
 * them keeps them when it is forwarded, so in "forward" mode the post is first sent to the
 * owner's private chat, forwarded to the channel, and the private copy is deleted.
 * Costs: the channel post shows "Forwarded from <bot>" and cannot be edited later.
 */
export type ChannelEmojiMode = "direct" | "forward";

export async function channelEmojiMode(): Promise<ChannelEmojiMode> {
  const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'channel_emoji_mode'").catch(() => null);
  return row?.value === "forward" ? "forward" : "direct";
}

/** Custom emoji in Telegram's own answer, never in our outgoing payload. */
export function countCustomEmoji(value: unknown): number {
  if (Array.isArray(value)) return value.reduce<number>((sum, item) => sum + countCustomEmoji(item), 0);
  if (!value || typeof value !== "object") return 0;
  const record = value as Record<string, unknown>;
  const self = record.type === "custom_emoji" && record.custom_emoji_id ? 1 : 0;
  return Object.values(record).reduce<number>((sum, item) => sum + countCustomEmoji(item), self);
}

async function relayChatId(): Promise<number | null> {
  const owner = [...(await refreshOwnerIds())].find((id) => Number.isSafeInteger(id) && id > 0);
  return owner ?? null;
}

/**
 * Returns the channel message id, or null when nothing reached the channel and the caller
 * should post directly. Throws when the forward itself is uncertain (a timeout), because a
 * second attempt could post twice.
 */
export async function forwardToChannel(
  bot: Bot,
  channelId: number,
  blocks: RichBlock[],
  onSent?: (sent: unknown) => void,
): Promise<number | null> {
  const relay = await relayChatId();
  if (!relay) return null;
  let copyId: number;
  try {
    const copy = await bot.api.sendRichMessage(relay, { blocks: blocks as never }, { disable_notification: true });
    copyId = copy.message_id;
    if (countCustomEmoji(copy) === 0) {
      await removeCopy(bot, relay, copyId);
      await enqueueOwnerLog("errors", "Channel post: Telegram kept no premium emoji in the private copy, so the forward was skipped.");
      return null;
    }
  } catch (error) {
    await enqueueOwnerLog("errors", `Channel post: private copy failed, forward skipped. ${safeErrorMessage(error)}`);
    return null;
  }
  try {
    const sent = await bot.api.forwardMessage(channelId, relay, copyId);
    onSent?.(sent);
    if (countCustomEmoji(sent) === 0) {
      await enqueueOwnerLog("errors", `Channel post ${sent.message_id}: the forward came back without premium emoji.`);
    }
    return sent.message_id;
  } catch (error) {
    if (!(error instanceof GrammyError)) throw error;
    await enqueueOwnerLog("errors", `Channel post: forward refused. ${safeErrorMessage(error)}`);
    return null;
  } finally {
    await removeCopy(bot, relay, copyId);
  }
}

async function removeCopy(bot: Bot, chatId: number, messageId: number): Promise<void> {
  await bot.api.deleteMessage(chatId, messageId).catch(() => undefined);
}
