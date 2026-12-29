import type { Bot } from "grammy";
import { buttonsToBlocks, htmlToBlocks, resolveRichText, type RichBlock } from "@/copy/blocks";
import { sanitizeCustomEmojiAlternatives, stripCustomEmojiBlocks } from "@/copy/renderRich";
import type { CopyButton } from "@/lib/copy/types";
import { resolveButtonIconDetails, resolveEmoji } from "@/lib/emoji/resolve";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { formatApprovalCard } from "@/lib/signals/format";
import type { SignalRow } from "@/lib/signals/store";
import { safeErrorMessage } from "@/lib/telegram/redact";

/**
 * The approval card uses headings, a table and {e:key} tokens. Those only exist in rich
 * messages: sendMessage with parse_mode HTML rejects the whole card, and the owner never
 * hears about the pending signal.
 */
export async function sendApprovalCard(
  bot: Bot,
  chatId: number,
  input: { signal: SignalRow; targets: Array<{ index: number; price: number }> },
): Promise<boolean> {
  const id = input.signal.public_id;
  const buttons: CopyButton[][] = [
    [
      { text: "Approve", callback_data: `sig:approve:${id}`, icon_key: "ok", style: "success" },
      { text: "Reject", callback_data: `sig:reject:${id}`, icon_key: "fail", style: "danger" },
    ],
    [{ text: "All pending signals", callback_data: "op:sig:pend", icon_key: "new_signal" }],
  ];
  const icons = await resolveButtonIconDetails(["ok", "fail", "new_signal"]).catch(() => ({}));
  const blocks = sanitizeCustomEmojiAlternatives((await resolveRichText(
    [...htmlToBlocks(formatApprovalCard(input)), ...buttonsToBlocks(buttons, icons)],
    async (key) => {
      const emoji = await resolveEmoji(key);
      return { customEmojiId: emoji.customEmojiId, unicode: emoji.unicode };
    },
  )) as RichBlock[]);
  try {
    await bot.api.sendRichMessage(chatId, { blocks: blocks as never });
    return true;
  } catch (error) {
    try {
      await bot.api.sendRichMessage(chatId, { blocks: stripCustomEmojiBlocks(blocks) as never });
      return true;
    } catch {
      await enqueueOwnerLog("errors", `Approval card for ${id} could not be delivered: ${safeErrorMessage(error)}`);
      return false;
    }
  }
}
