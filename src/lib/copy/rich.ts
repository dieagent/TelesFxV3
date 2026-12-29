import { plainButtonLabel, singleButtonLabel } from "@/lib/nav/button-label";
import { unicodeForKey } from "@/lib/emoji/dictionary";
import type { CopyButton } from "@/lib/copy/types";

const BLOCK_TAG = /<(h[1-6]|p|ul|ol|table|details|aside|hr|footer|figure|tg-button-row)\b/i;

export function looksLikeRichHtml(html: string): boolean {
  return BLOCK_TAG.test(html);
}

export function legacyHtmlToRich(html: string): string {
  if (looksLikeRichHtml(html)) return html;
  const blocks = html.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
  return blocks
    .map((block) => {
      const quote = block.match(/^<blockquote(?:\s+expandable)?>([\s\S]*)<\/blockquote>$/i);
      if (quote) {
        const expandable = /^<blockquote\s+expandable>/i.test(block) ? " expandable" : "";
        return `<blockquote${expandable}>${quote[1].replace(/\n/g, "<br>")}</blockquote>`;
      }
      if (block.startsWith("<pre>")) return block;
      return `<p>${block.replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
}

export function richButtonsHtml(buttons: CopyButton[][], icons: Record<string, string> = {}): string {
  return buttons
    .map((row) => {
      const cells = row.slice(0, 8).map((button) => buttonHtml(button, icons)).join("");
      return `<tg-button-row align="center">${cells}</tg-button-row>`;
    })
    .join("");
}

function buttonHtml(button: CopyButton, icons: Record<string, string>): string {
  const style = button.style === "primary" || button.style === "success" || button.style === "danger" || button.style === "link"
    ? ` style="${button.style}"`
    : "";
  const iconId = button.icon_key ? icons[button.icon_key] : "";
  const plain = plainButtonLabel(button.text);
  const icon = iconId && plain ? ` icon-custom-emoji-id="${escapeAttr(iconId)}"` : "";
  const unicode = button.icon_key ? unicodeForKey(button.icon_key) : undefined;
  const label = escapeAttr(icon ? plain : singleButtonLabel(button.text, unicode));
  if (button.url) return `<tg-button type="url" url="${escapeAttr(button.url)}"${style}${icon}>${label}</tg-button>`;
  if (button.copy_text) {
    const text = typeof button.copy_text === "string" ? button.copy_text : button.copy_text.text;
    return `<tg-button type="copy_text" text="${escapeAttr(text)}"${style}${icon}>${label}</tg-button>`;
  }
  if (button.disabled) return `<tg-button type="disabled"${style}${icon}>${label}</tg-button>`;
  return `<tg-button type="callback_data" data="${escapeAttr(button.callback_data ?? "nav:home")}"${style}${icon}>${label}</tg-button>`;
}

export function fallbackHtml(richHtml: string): string {
  return richHtml
    .replace(/<tg-button-row[\s\S]*?<\/tg-button-row>/g, "")
    .replace(/<\/?(h[1-6]|p|ul|ol|li|table|thead|tbody|tr|td|th|blockquote|details|summary|aside|footer|figure|figcaption)[^>]*>/g, "\n")
    .replace(/<hr\s*\/?>/g, "\n")
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/<tg-emoji[^>]*>([\s\S]*?)<\/tg-emoji>/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function stripCustomEmoji(html: string): string {
  return html
    .replace(/<tg-emoji[^>]*>([\s\S]*?)<\/tg-emoji>/g, "$1")
    .replace(/\sicon-custom-emoji-id="[^"]*"/g, "");
}

export function countRichBlocks(html: string): number {
  const tags = html.match(/<(h[1-6]|p|ul|ol|li|table|tr|blockquote|details|aside|hr|pre|footer|figure|tg-button-row)\b/gi);
  return tags?.length ?? 0;
}

export function maxTableColumns(html: string): number {
  let max = 0;
  for (const row of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const columns = row[1].match(/<t[hd]\b/gi)?.length ?? 0;
    if (columns > max) max = columns;
  }
  return max;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
