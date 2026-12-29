import { InputFile } from "grammy";
import { pickCopyVariant } from "@/lib/copy/variants";
import type { CopyButton, CopyLists, CopyValues } from "@/lib/copy/types";
import { replaceEmojiTokensWithUnicode, resolveButtonIconDetails, resolveEmoji, resolveEmojiHtml } from "@/lib/emoji/resolve";
import { buttonsToBlocks, clampHeadingSizes, countBlocks, htmlToBlocks, isOpaqueMedia, maxTableColumns, resolveRichText, type RichBlock } from "@/copy/blocks";
import { loadButtonStyleConfig, styleButtons } from "@/lib/nav/buttons";
import { fillRichTemplate, sanitizeRendered } from "@/copy/fill";
import { headingSizeFor, isHighlightSituation } from "@/copy/situations";

export type RenderRichInput = {
  situation: string;
  chatId?: string | number;
  values?: CopyValues;
  lists?: CopyLists;
  buttons?: CopyButton[][];
  photo?: { buffer: Buffer; filename: string };
  fallbackHtml?: string;
  highlight?: boolean;
  /** Rich html appended after the copy body (before buttons). */
  appendHtml?: string;
};

export type RenderedRich = {
  situation: string;
  variantId: string;
  html: string;
  blocks: RichBlock[];
  media?: Array<{ id: string; media: { type: "photo"; media: InputFile } }>;
};

export async function renderRich(situation: string, data: Omit<RenderRichInput, "situation"> = {}): Promise<RenderedRich> {
  const chatId = String(data.chatId ?? "global");
  const fallback = data.fallbackHtml ?? `<h3>{e:gold} TELES FX V3</h3><p>Desk update.</p>`;
  const picked = await pickCopyVariant(situation, chatId, fallback);
  const appended = data.appendHtml ? fillRichTemplate(data.appendHtml, data.values ?? {}, data.lists ?? {}) : "";
  const filled = sanitizeRendered(fillRichTemplate(picked.body, data.values ?? {}, data.lists ?? {}) + appended);
  let blocks = htmlToBlocks(filled);
  const highlight = data.highlight ?? isHighlightSituation(situation);
  blocks = clampHeadingSizes(blocks, highlight ? 1 : 3);
  if (highlight) {
    blocks = blocks.map((block, index) => (index === 0 && block.type === "heading" ? { ...block, size: headingSizeFor(situation, true) } : block));
  }
  blocks = (await resolveRichText(blocks, async (key) => {
    const resolved = await resolveEmoji(key);
    return { customEmojiId: resolved.customEmojiId, unicode: resolved.unicode };
  })) as RichBlock[];

  let media: RenderedRich["media"];
  if (data.photo) {
    blocks = [
      {
        type: "photo",
        photo: { type: "photo", media: new InputFile(data.photo.buffer, data.photo.filename) },
      },
      ...blocks,
    ];
  }

  // Resolve {e:key} tokens anywhere left (button labels, photo captions) so raw tokens never ship.
  const resolveToken = async (key: string) => {
    const resolved = await resolveEmoji(key);
    return { customEmojiId: resolved.customEmojiId, unicode: resolved.unicode };
  };

  if (data.buttons?.length) {
    const styled = styleButtons(data.buttons, await loadButtonStyleConfig());
    const iconKeys = styled.flatMap((row) => row.map((button) => button.icon_key).filter((key): key is string => Boolean(key)));
    const icons = await resolveButtonIconDetails(iconKeys);
    blocks = [...blocks, ...buttonsToBlocks(styled, icons)];
    // Button labels may carry {e:key} tokens too.
  }
  blocks = (await resolveRichText(blocks, resolveToken)) as RichBlock[];

  blocks = sanitizeCustomEmojiAlternatives(blocks);

  if (countBlocks(blocks) > 500) blocks = blocks.slice(0, 40);
  if (maxTableColumns(blocks) > 20) {
    blocks = blocks.map((block) => {
      if (block.type !== "table" || !Array.isArray(block.cells)) return block;
      return { ...block, cells: (block.cells as unknown[][]).map((row) => row.slice(0, 20)) };
    });
  }

  return {
    situation,
    variantId: picked.variantId,
    html: replaceEmojiTokensWithUnicode(await resolveEmojiHtml(filled).catch(() => filled)),
    blocks,
    media,
  };
}

/**
 * Telegram rejects the whole rich message (RICH_MESSAGE_EMOJI_INVALID) when a custom emoji
 * has an alternative_text that is not an emoji. Swap an invalid alternative for a valid
 * neutral emoji so the premium emoji itself still renders.
 */
const EMOJI_CHAR = /\p{Extended_Pictographic}|[\u2190-\u21FF\u2300-\u23FF\u2460-\u24FF\u25A0-\u27BF\u2B00-\u2BFF\u2934\u2935\u3030\u303D\u3297\u3299]|[0-9#*]\uFE0F?\u20E3/u;

export function isValidEmojiAlternative(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0 && EMOJI_CHAR.test(value);
}

export function sanitizeCustomEmojiAlternatives(blocks: RichBlock[]): RichBlock[] {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (isOpaqueMedia(node)) return node;
    if (node && typeof node === "object") {
      const record = node as Record<string, unknown>;
      if (record.type === "custom_emoji") {
        if (!record.custom_emoji_id) return isValidEmojiAlternative(record.alternative_text) ? record.alternative_text : "";
        if (!isValidEmojiAlternative(record.alternative_text)) return { ...record, alternative_text: "✨" };
        return record;
      }
      const out: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(record)) out[key] = walk(value);
      return out;
    }
    return node;
  };
  return walk(blocks) as RichBlock[];
}

export function stripCustomEmojiBlocks(blocks: RichBlock[]): RichBlock[] {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) {
      return node.flatMap((item) => {
        if (item && typeof item === "object" && (item as { type?: string }).type === "custom_emoji") {
          return [(item as { alternative_text?: string }).alternative_text ?? ""];
        }
        return [walk(item)];
      });
    }
    if (isOpaqueMedia(node)) return node;
    if (node && typeof node === "object") {
      const record = node as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(record)) out[key] = walk(value);
      return out;
    }
    return node;
  };
  return walk(blocks) as RichBlock[];
}
