import { escapeHtml } from "@/lib/bot/format";
import type { CopyLists, CopyValues } from "@/lib/copy/types";
import { missingValueLine, scrubUserFacingText } from "@/copy/leaks";

const PLACEHOLDER = /\{([a-z0-9_]+)\}/g;
const HTML_PLACEHOLDER = /\{html:([a-z0-9_]+)\}/g;
const BANNED = /^(undefined|null|stale|—|-|n\/a|nan|not stored|not stored yet)$/i;

export function displayCopyValue(raw: string | number | null | undefined, html = true): string {
  if (raw === null || raw === undefined) return missingValueLine();
  const text = String(raw).trim();
  if (!text || BANNED.test(text)) return missingValueLine();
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
  const withHtml = template.replace(HTML_PLACEHOLDER, (_match, name: string) => {
    const raw = values[name];
    if (raw === null || raw === undefined) return missingValueLine();
    const text = String(raw).trim();
    return text || missingValueLine();
  });
  return withHtml.replace(PLACEHOLDER, (_match, name: string) => {
    if (name.startsWith("e:")) return `{${name}}`;
    if (lists[name]?.length) {
      if (name.endsWith("_rows")) {
        return lists[name]
          .map((row) => `<tr>${Object.values(row).map((value) => `<td>${displayCopyValue(value, true)}</td>`).join("")}</tr>`)
          .join("");
      }
      return lists[name]
        .map((row) => Object.values(row).map((value) => displayCopyValue(value, true)).join(" · "))
        .join("<br>");
    }
    if (Object.prototype.hasOwnProperty.call(values, name)) {
      return displayCopyValue(values[name], true);
    }
    return missingValueLine();
  });
}

export function sanitizeRendered(text: string): string {
  return scrubUserFacingText(text);
}
