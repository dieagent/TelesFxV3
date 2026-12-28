import { InputFile } from "grammy";
import { pickCopyVariant } from "@/lib/copy/variants";
import type { CopyButton, CopyLists, CopyValues } from "@/lib/copy/types";
import { resolveButtonIcons, resolveEmoji, resolveEmojiHtml } from "@/lib/emoji/resolve";
import { buttonsToBlocks, clampHeadingSizes, countBlocks, htmlToBlocks, maxTableColumns, resolveRichText, type RichBlock } from "@/copy/blocks";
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
  const filled = sanitizeRendered(fillRichTemplate(picked.body, data.values ?? {}, data.lists ?? {}));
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

  if (data.buttons?.length) {
    const iconKeys = data.buttons.flatMap((row) => row.map((button) => button.icon_key).filter((key): key is string => Boolean(key)));
    const icons = await resolveButtonIcons(iconKeys);
    blocks = [...blocks, ...buttonsToBlocks(data.buttons, icons)];
  }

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
    html: await resolveEmojiHtml(filled),
    blocks,
    media,
  };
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
