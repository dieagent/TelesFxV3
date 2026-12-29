import type { InlineKeyboard } from "grammy";
import type { CopyButton } from "@/lib/copy/types";
import { buttonsToBlocks, htmlToBlocks, resolveRichText, type RichBlock } from "@/copy/blocks";
import { sanitizeCustomEmojiAlternatives } from "@/copy/renderRich";
import { scrubUserFacingText } from "@/copy/leaks";
import { resolveButtonIconDetails, resolveEmoji } from "@/lib/emoji/resolve";
import { loadButtonStyleConfig, styleButtons } from "@/lib/nav/buttons";

export function keyboardRows(keyboard: InlineKeyboard | undefined): CopyButton[][] {
  if (!keyboard) return [];
  return keyboard.inline_keyboard.map((row) => row.map((button) => {
    // A leading {e:key} in an editable label selects that button's emoji.
    const token = /^\{e:([a-z0-9_]+)\}\s*/.exec(button.text);
    const parsed: CopyButton = {
      text: token ? button.text.slice(token[0].length) : button.text,
      callback_data: "callback_data" in button ? button.callback_data : undefined,
      url: "url" in button ? button.url : undefined,
      copy_text: "copy_text" in button ? (button.copy_text as { text: string }) : undefined,
      style: (button as { style?: CopyButton["style"] }).style,
    };
    if (token) parsed.icon_key = token[1];
    return parsed;
  })).filter((row) => row.length);
}

/** Rich blocks for an html body plus an inline keyboard rendered as in-message Buttons blocks. */
export async function richBlocksWithKeyboard(html: string, keyboard: InlineKeyboard | undefined, photo?: { buffer: Buffer; filename: string }): Promise<RichBlock[]> {
  const rows = styleButtons(keyboardRows(keyboard), await loadButtonStyleConfig());
  const keys = rows.flatMap((row) => row.map((button) => button.icon_key).filter((key): key is string => Boolean(key)));
  const icons = await resolveButtonIconDetails(keys).catch(() => ({}));
  const blocks: RichBlock[] = [];
  if (photo) {
    const { InputFile } = await import("grammy");
    blocks.push({ type: "photo", photo: { type: "photo", media: new InputFile(photo.buffer, photo.filename) } });
  }
  blocks.push(...(htmlToBlocks(scrubUserFacingText(html)) as RichBlock[]), ...buttonsToBlocks(rows, icons));
  const resolved = (await resolveRichText(blocks, async (key) => {
    const emoji = await resolveEmoji(key);
    return { customEmojiId: emoji.customEmojiId, unicode: emoji.unicode };
  })) as RichBlock[];
  return sanitizeCustomEmojiAlternatives(resolved);
}
