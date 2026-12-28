import { escapeHtml } from "@/lib/bot/format";
import type { CopyLists, CopyValues } from "@/lib/copy/types";

const PLACEHOLDER = /\{([a-z0-9_]+)\}/g;
const BANNED = /^(undefined|null|stale|—|-|n\/a|nan)$/i;

export function displayCopyValue(raw: string | number | null | undefined, html = true): string {
  if (raw === null || raw === undefined) return "not stored";
  const text = String(raw).trim();
  if (!text || BANNED.test(text)) return "not stored";
  if (/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) {
    const date = new Date(text);
    if (Number.isNaN(date.getTime())) return "time unavailable";
    return `${new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(date)} IST`;
  }
  return html ? escapeHtml(text) : text;
}

export function fillRichTemplate(template: string, values: CopyValues = {}, lists: CopyLists = {}): string {
  return template.replace(PLACEHOLDER, (_match, name: string) => {
    if (name.startsWith("e:")) return `{${name}}`;
    if (lists[name]?.length) {
      return lists[name]
        .map((row) => Object.values(row).map((value) => displayCopyValue(value, true)).join(" · "))
        .join("<br>");
    }
    if (Object.prototype.hasOwnProperty.call(values, name)) {
      return displayCopyValue(values[name], true);
    }
    return "not stored";
  });
}

export function sanitizeRendered(text: string): string {
  return text
    .replace(/\bundefined\b/gi, "not stored")
    .replace(/\bstale\b/gi, "delayed")
    .replace(/—/g, "not stored");
}
