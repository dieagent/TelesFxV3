import { plainButtonLabel, singleButtonLabel } from "@/lib/nav/button-label";
import type { CopyButton } from "@/lib/copy/types";

export type RichText =
  | string
  | RichText[]
  | { type: "bold" | "italic" | "underline" | "code" | "spoiler"; text: RichText }
  | { type: "custom_emoji"; custom_emoji_id: string; alternative_text: string }
  | { type: "url"; text: RichText; url: string };

export type RichBlock = Record<string, unknown>;

const VOID = new Set(["hr", "br", "img"]);

type Node =
  | { kind: "text"; value: string }
  | { kind: "el"; tag: string; attrs: Record<string, string>; children: Node[] };

export function htmlToBlocks(html: string): RichBlock[] {
  const nodes = parseFragment(html);
  const blocks = nodesToBlocks(nodes);
  return blocks.length ? blocks : [{ type: "paragraph", text: plainText(html) || "Desk update" }];
}

export type RichButtonIcon = { customEmojiId?: string; unicode: string };

export function buttonsToBlocks(rows: CopyButton[][], icons: Record<string, RichButtonIcon> = {}): RichBlock[] {
  return rows
    .filter((row) => row.length)
    .map((row) => ({
      type: "buttons",
      align: "center",
      buttons: row.slice(0, 8).map((button) => toRichButton(button, icons)),
    }));
}

export function countBlocks(blocks: RichBlock[]): number {
  let total = 0;
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    if (typeof record.type === "string") total += 1;
    for (const value of Object.values(record)) walk(value);
  };
  walk(blocks);
  return total;
}

export function maxTableColumns(blocks: RichBlock[]): number {
  let max = 0;
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    if (record.type === "table" && Array.isArray(record.cells)) {
      for (const row of record.cells as unknown[]) {
        if (Array.isArray(row) && row.length > max) max = row.length;
      }
    }
    for (const value of Object.values(record)) walk(value);
  };
  walk(blocks);
  return max;
}

export function clampHeadingSizes(blocks: RichBlock[], minSize: number): RichBlock[] {
  return blocks.map((block) => {
    const next = { ...block };
    if (next.type === "heading" && typeof next.size === "number" && next.size < minSize) {
      next.size = minSize;
    }
    if (Array.isArray(next.blocks)) next.blocks = clampHeadingSizes(next.blocks as RichBlock[], minSize);
    if (Array.isArray(next.items)) {
      next.items = (next.items as Array<{ blocks?: RichBlock[] }>).map((item) => ({
        ...item,
        blocks: item.blocks ? clampHeadingSizes(item.blocks, minSize) : item.blocks,
      }));
    }
    return next;
  });
}

export async function resolveRichText(
  value: unknown,
  resolve: (key: string) => Promise<{ customEmojiId: string | null; unicode: string }>,
): Promise<unknown> {
  if (typeof value === "string") return replaceEmojiTokens(value, resolve);
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value) out.push(await resolveRichText(item, resolve));
    return out;
  }
  if (isOpaqueMedia(value)) return value;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(record)) {
      out[key] = await resolveRichText(item, resolve);
    }
    return out;
  }
  return value;
}

/**
 * Uploaded files (grammY InputFile) and raw bytes must pass through untouched. Rebuilding them as
 * plain objects drops the attach:// serialization, and Telegram then rejects the photo block
 * ("Field \"media\" must be of type String"), which pushed photo screens onto the legacy path.
 */
export function isOpaqueMedia(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) return true;
  const record = value as Record<string, unknown>;
  return "fileData" in record && "consumed" in record;
}

async function replaceEmojiTokens(
  text: string,
  resolve: (key: string) => Promise<{ customEmojiId: string | null; unicode: string }>,
): Promise<RichText> {
  const keys = [...text.matchAll(/\{e:([a-z0-9_]+)\}/g)];
  if (!keys.length) return text;
  const parts: RichText[] = [];
  let cursor = 0;
  for (const match of keys) {
    const index = match.index ?? 0;
    if (index > cursor) parts.push(text.slice(cursor, index));
    const resolved = await resolve(match[1]);
    if (resolved.customEmojiId) {
      parts.push({ type: "custom_emoji", custom_emoji_id: resolved.customEmojiId, alternative_text: resolved.unicode });
    } else {
      parts.push(resolved.unicode);
    }
    cursor = index + match[0].length;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.length === 1 ? parts[0] : parts;
}

function toRichButton(button: CopyButton, icons: Record<string, RichButtonIcon>): Record<string, unknown> {
  const icon = button.icon_key ? icons[button.icon_key] : undefined;
  // alternative_text must be the emoji the custom emoji stands for; a bullet is rejected by Telegram.
  const label = icon ? plainButtonLabel(button.text) : button.text;
  const text: RichText = icon?.customEmojiId && icon.unicode
    ? [{ type: "custom_emoji", custom_emoji_id: icon.customEmojiId, alternative_text: icon.unicode }, ...(label ? [" " + label] : [])]
    : icon?.unicode ? singleButtonLabel(button.text, icon.unicode) : button.text;
  const base: Record<string, unknown> = { text };
  if (button.style) base.style = button.style;
  if (button.url) return { ...base, url: button.url };
  if (button.copy_text) {
    const copy = typeof button.copy_text === "string" ? button.copy_text : button.copy_text.text;
    return { ...base, copy_text: { text: copy.slice(0, 256) } };
  }
  if (button.disabled) return { ...base, disabled: {} };
  return { ...base, callback_data: (button.callback_data ?? "nav:home").slice(0, 64) };
}

function parseFragment(html: string): Node[] {
  const root: Node[] = [];
  const stack: Array<{ tag: string; children: Node[] }> = [{ tag: "root", children: root }];
  const token = /<!--[\s\S]*?-->|<\/?([a-z0-9-]+)([^>]*)\/?>|[^<]+/gi;
  let match: RegExpExecArray | null;
  while ((match = token.exec(html))) {
    const raw = match[0];
    if (raw.startsWith("<!--")) continue;
    if (raw.startsWith("</")) {
      const tag = match[1].toLowerCase();
      while (stack.length > 1 && stack[stack.length - 1].tag !== tag) stack.pop();
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (raw.startsWith("<")) {
      const tag = match[1].toLowerCase();
      const attrs = parseAttrs(match[2] ?? "");
      const node: Node = { kind: "el", tag, attrs, children: [] };
      stack[stack.length - 1].children.push(node);
      const selfClosing = raw.endsWith("/>") || VOID.has(tag);
      if (!selfClosing) stack.push({ tag, children: node.children });
      continue;
    }
    stack[stack.length - 1].children.push({ kind: "text", value: decode(raw) });
  }
  return root;
}

function parseAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of source.matchAll(/([a-z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/gi)) {
    attrs[match[1].toLowerCase()] = decode(match[2] ?? match[3] ?? match[4] ?? "true");
  }
  return attrs;
}

function nodesToBlocks(nodes: Node[]): RichBlock[] {
  const blocks: RichBlock[] = [];
  let inline: Node[] = [];
  const flush = () => {
    const text = compactRich(inlineToRich(inline));
    if (text !== "") blocks.push({ type: "paragraph", text });
    inline = [];
  };
  for (const node of nodes) {
    if (node.kind === "text") {
      if (node.value.trim()) inline.push(node);
      continue;
    }
    if (isBlockTag(node.tag)) {
      flush();
      const block = elementToBlock(node);
      if (block) blocks.push(...(Array.isArray(block) ? block : [block]));
      continue;
    }
    inline.push(node);
  }
  flush();
  return blocks;
}

function isBlockTag(tag: string): boolean {
  return /^(h[1-6]|p|ul|ol|table|details|blockquote|aside|hr|footer|pre|figure|tg-button-row|img|div)$/.test(tag);
}

function elementToBlock(node: Extract<Node, { kind: "el" }>): RichBlock | RichBlock[] | null {
  if (/^h[1-6]$/.test(node.tag)) {
    return { type: "heading", text: compactRich(inlineToRich(node.children)), size: Number(node.tag.slice(1)) };
  }
  if (node.tag === "p" || node.tag === "div") {
    const nested = node.children.some((child) => child.kind === "el" && isBlockTag(child.tag));
    if (nested) return nodesToBlocks(node.children);
    const text = compactRich(inlineToRich(node.children));
    return text === "" ? null : { type: "paragraph", text };
  }
  if (node.tag === "footer") return { type: "footer", text: compactRich(inlineToRich(node.children)) };
  if (node.tag === "hr") return { type: "divider" };
  if (node.tag === "pre") return { type: "pre", text: plainFrom(node.children) };
  if (node.tag === "aside") {
    const cite = node.children.find((child) => child.kind === "el" && child.tag === "cite") as Extract<Node, { kind: "el" }> | undefined;
    const body = node.children.filter((child) => child !== cite);
    const block: RichBlock = { type: "pullquote", text: compactRich(inlineToRich(body)) };
    if (cite) block.credit = compactRich(inlineToRich(cite.children));
    return block;
  }
  if (node.tag === "blockquote") {
    const expandable = node.attrs.expandable === "true" || "expandable" in node.attrs;
    const inner = nodesToBlocks(node.children);
    const blocks = inner.length ? inner : [{ type: "paragraph", text: compactRich(inlineToRich(node.children)) }];
    return { type: expandable ? "expandable_blockquote" : "blockquote", blocks };
  }
  if (node.tag === "ul" || node.tag === "ol") {
    const items = node.children
      .filter((child): child is Extract<Node, { kind: "el" }> => child.kind === "el" && child.tag === "li")
      .map((item, index) => {
        const nested = nodesToBlocks(item.children);
        return {
          blocks: nested.length ? nested : [{ type: "paragraph", text: compactRich(inlineToRich(item.children)) }],
          ...(node.tag === "ol" ? { value: index + 1, type: "1" } : {}),
        };
      });
    return { type: "list", items };
  }
  if (node.tag === "table") {
    return {
      type: "table",
      is_bordered: true,
      is_compact: true,
      is_striped: "striped" in node.attrs,
      cells: collectRows(node),
    };
  }
  if (node.tag === "details") {
    const summaryNode = node.children.find((child) => child.kind === "el" && child.tag === "summary") as Extract<Node, { kind: "el" }> | undefined;
    const rest = node.children.filter((child) => child !== summaryNode);
    return {
      type: "details",
      summary: summaryNode ? compactRich(inlineToRich(summaryNode.children)) : "Details",
      blocks: nodesToBlocks(rest),
      ...("open" in node.attrs ? { is_open: true } : {}),
    };
  }
  if (node.tag === "tg-button-row") {
    const buttons = node.children
      .filter((child): child is Extract<Node, { kind: "el" }> => child.kind === "el" && child.tag === "tg-button")
      .slice(0, 8)
      .map((button) => htmlButton(button));
    return buttons.length ? { type: "buttons", align: node.attrs.align || "center", buttons } : null;
  }
  if (node.tag === "img" || node.tag === "figure") {
    return { type: "paragraph", text: node.attrs.alt || "Chart" };
  }
  return nodesToBlocks(node.children);
}

function collectRows(table: Extract<Node, { kind: "el" }>): unknown[] {
  const rows: unknown[] = [];
  const visit = (node: Node) => {
    if (node.kind !== "el") return;
    if (node.tag === "tr") {
      const childCells = node.children.filter((child): child is Extract<Node, { kind: "el" }> => child.kind === "el" && (child.tag === "td" || child.tag === "th"));
      const labels = childCells.map(cell=>plainFrom(cell.children).replace(/\{e:[a-z0-9_]+\}/g, "").trim().toLowerCase());
      if (childCells.length === 2 && childCells.every(cell=>cell.tag === "th") && labels[0] === "field" && labels[1] === "value") return;
      const cells = node.children
        .filter((child): child is Extract<Node, { kind: "el" }> => child.kind === "el" && (child.tag === "td" || child.tag === "th"))
        .map((cell) => ({
          text: compactRich(inlineToRich(cell.children)),
          align: cell.attrs.align || "left",
          valign: "middle",
          ...(cell.tag === "th" ? { is_header: true } : {}),
        }));
      if (cells.length) rows.push(cells);
      return;
    }
    node.children.forEach(visit);
  };
  table.children.forEach(visit);
  return rows;
}

function htmlButton(node: Extract<Node, { kind: "el" }>): Record<string, unknown> {
  const text = plainFrom(node.children) || "Open";
  const button: Record<string, unknown> = { text };
  if (node.attrs.style) button.style = node.attrs.style;
  const type = node.attrs.type || "callback_data";
  if (type === "url") button.url = node.attrs.url;
  else if (type === "copy_text") button.copy_text = { text: node.attrs.text || text };
  else if (type === "disabled") button.disabled = {};
  else button.callback_data = node.attrs.data || "nav:home";
  return button;
}

function inlineToRich(nodes: Node[]): RichText {
  const parts: RichText[] = [];
  for (const node of nodes) {
    if (node.kind === "text") {
      if (node.value) parts.push(node.value);
      continue;
    }
    if (node.tag === "br") {
      parts.push("\n");
      continue;
    }
    if (node.tag === "b" || node.tag === "strong") {
      parts.push({ type: "bold", text: compactRich(inlineToRich(node.children)) });
      continue;
    }
    if (node.tag === "i" || node.tag === "em") {
      parts.push({ type: "italic", text: compactRich(inlineToRich(node.children)) });
      continue;
    }
    if (node.tag === "u") {
      parts.push({ type: "underline", text: compactRich(inlineToRich(node.children)) });
      continue;
    }
    if (node.tag === "code") {
      parts.push({ type: "code", text: compactRich(inlineToRich(node.children)) });
      continue;
    }
    if (node.tag === "tg-spoiler" || node.attrs.class === "tg-spoiler") {
      parts.push({ type: "spoiler", text: compactRich(inlineToRich(node.children)) });
      continue;
    }
    if (node.tag === "tg-emoji") {
      parts.push({
        type: "custom_emoji",
        custom_emoji_id: node.attrs["emoji-id"] || "",
        alternative_text: plainFrom(node.children) || "•",
      });
      continue;
    }
    if (node.tag === "a" && node.attrs.href) {
      parts.push({ type: "url", text: compactRich(inlineToRich(node.children)), url: node.attrs.href });
      continue;
    }
    parts.push(inlineToRich(node.children));
  }
  return compactRich(parts);
}

function compactRich(value: RichText): RichText | "" {
  if (typeof value === "string") return value.trim() ? value : "";
  if (Array.isArray(value)) {
    const next = value.map((item) => compactRich(item)).filter((item) => item !== "");
    if (!next.length) return "";
    return next.length === 1 ? next[0] : next;
  }
  return value;
}

function plainFrom(nodes: Node[]): string {
  return nodes
    .map((node) => (node.kind === "text" ? node.value : plainFrom(node.children)))
    .join("")
    .trim();
}

function plainText(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function decode(value: string): string {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}
