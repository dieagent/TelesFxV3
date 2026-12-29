import { escapeHtml } from "@/lib/bot/format";
import { missingValueLine } from "@/copy/leaks";
import { defaultCopyTemplate, LIST_FRAGMENTS, loadCopyCatalog, LONG_TEXT_KEYS } from "@/lib/copy/catalog";
import type { CopyButton, CopyLists, CopyTemplate, CopyValues, RenderedCopy } from "@/lib/copy/types";

const PLACEHOLDER = /\{([a-z0-9_]+)\}/g;

export function trimOwnerText(value: string, limit = 900): string {
  const trimmed = value.trim();
  if (trimmed.length <= limit) return trimmed;
  return `${trimmed.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}

function safeUrl(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("tg://")) return trimmed;
  return "https://t.me";
}

function displayValue(name: string, raw: string | number | null | undefined, html: boolean): string {
  if (raw === null || raw === undefined || raw === "") return missingValueLine();
  let text = String(raw);
  if (/^(undefined|null|stale|—)$/i.test(text.trim())) return missingValueLine();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) {
    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) {
      text = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(date) + " IST";
    }
  }
  if (LONG_TEXT_KEYS.has(name)) text = trimOwnerText(text);
  if (name.endsWith("_url") || name === "referral_link") text = safeUrl(text);
  return html ? escapeHtml(text) : text;
}

export function fillTemplate(
  template: string,
  values: CopyValues,
  options: { html: boolean; lists?: CopyLists; resolveFragment?: (key: string) => CopyTemplate | null },
): string {
  return template.replace(PLACEHOLDER, (_match, name: string) => {
    const fragmentKey = LIST_FRAGMENTS[name];
    if (fragmentKey && options.lists?.[name]) {
      const fragment = options.resolveFragment?.(fragmentKey) ?? defaultCopyTemplate(fragmentKey);
      if (!fragment) return "";
      return options.lists[name]
        .map((row) => fillTemplate(fragment.body, row, { html: options.html, resolveFragment: options.resolveFragment }))
        .join("\n");
    }
    if (Object.prototype.hasOwnProperty.call(values, name) || values[name] !== undefined) {
      return displayValue(name, values[name], options.html);
    }
    return missingValueLine();
  });
}

function fillUnknown(node: unknown, values: CopyValues, lists: CopyLists, resolveFragment: (key: string) => CopyTemplate | null): unknown {
  if (typeof node === "string") {
    return fillTemplate(node, values, { html: false, lists, resolveFragment });
  }
  if (Array.isArray(node)) {
    return node.map((item) => fillUnknown(item, values, lists, resolveFragment));
  }
  if (node && typeof node === "object") {
    const record = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
      out[key] = fillUnknown(value, values, lists, resolveFragment);
    }
    return out;
  }
  return node;
}

function rowPlaceholders(row: unknown): string[] {
  const found = new Set<string>();
  const visit = (node: unknown) => {
    if (typeof node === "string") {
      for (const match of node.matchAll(PLACEHOLDER)) found.add(match[1]);
    } else if (Array.isArray(node)) {
      node.forEach(visit);
    } else if (node && typeof node === "object") {
      Object.values(node).forEach(visit);
    }
  };
  visit(row);
  return [...found];
}

function expandRichTables(node: unknown, lists: CopyLists): unknown {
  if (Array.isArray(node)) return node.map((item) => expandRichTables(item, lists));
  if (!node || typeof node !== "object") return node;
  const record = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    out[key] = expandRichTables(value, lists);
  }
  if (record.type === "table" && Array.isArray(out.cells)) {
    const cells = out.cells as unknown[];
    const expanded: unknown[] = [];
    for (const row of cells) {
      const names = rowPlaceholders(row);
      const listName = Object.keys(LIST_FRAGMENTS).find((listKey) => {
        const fragment = defaultCopyTemplate(LIST_FRAGMENTS[listKey]);
        return fragment?.placeholders?.some((placeholder) => names.includes(placeholder)) && lists[listKey];
      });
      if (listName && lists[listName]?.length) {
        for (const item of lists[listName]) {
          expanded.push(fillUnknown(row, item, {}, (key) => defaultCopyTemplate(key)));
        }
      } else {
        expanded.push(row);
      }
    }
    out.cells = expanded;
  }
  return out;
}

function fillButtons(buttons: CopyButton[][] | undefined, values: CopyValues): CopyButton[][] {
  if (!buttons?.length) return [];
  const limit = loadCopyCatalog().limits.callback_data_bytes;
  return buttons.map((row) =>
    row.map((button) => {
      const next: CopyButton = {
        ...button,
        text: fillTemplate(button.text, values, { html: false }),
      };
      if (button.callback_data) {
        const data = fillTemplate(button.callback_data, values, { html: false });
        next.callback_data = Buffer.byteLength(data, "utf8") <= limit ? data : data.slice(0, limit);
      }
      if (button.url) next.url = safeUrl(fillTemplate(button.url, values, { html: false }));
      if (button.copy_text) {
        const raw = typeof button.copy_text === "string" ? button.copy_text : button.copy_text.text;
        next.copy_text = { text: fillTemplate(raw, values, { html: false }).slice(0, 256) };
      }
      return next;
    }),
  );
}

export function renderCopyTemplate(
  template: CopyTemplate,
  values: CopyValues = {},
  lists: CopyLists = {},
  resolveFragment: (key: string) => CopyTemplate | null = defaultCopyTemplate,
): RenderedCopy {
  const html = template.parse_mode === "HTML";
  const text = fillTemplate(template.body, values, { html, lists, resolveFragment });
  const richSource = template.rich?.rich_message ?? null;
  const rich = richSource
    ? (fillUnknown(expandRichTables(richSource, lists), values, lists, resolveFragment) as Record<string, unknown>)
    : null;
  return {
    key: template.key,
    text,
    parseMode: template.parse_mode,
    buttons: fillButtons(template.buttons, values),
    rich,
    richHtml: text,
    fallbackHtml: text,
    type: template.type,
  };
}
