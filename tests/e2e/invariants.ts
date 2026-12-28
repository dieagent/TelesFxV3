import type { TelegramCall } from "./telegram-mock";

export type Bug = {
  id: string;
  title: string;
  area: "nav" | "handler" | "format" | "flow" | "safety";
  isolated: boolean;
  repro: string[];
  detail: string;
};

const ISO = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/;
const FORBIDDEN = [
  { token: "undefined", re: /\bundefined\b/ },
  { token: "null", re: /\bnull\b/ },
  { token: "NaN", re: /\bNaN\b/ },
  { token: "[object Object]", re: /\[object Object\]/ },
  { token: "stale", re: /\bstale\b/i },
];

const SEND_METHODS = new Set([
  "sendMessage",
  "sendPhoto",
  "sendRichMessage",
  "sendInvoice",
  "sendRichMessageEphemeralForCallback",
  "editMessageText",
  "editMessageCaption",
  "editMessageMedia",
]);

const NAV_EDIT_METHODS = new Set([
  "editMessageText",
  "editMessageCaption",
  "editMessageMedia",
  "editMessageReplyMarkup",
  "deleteMessage",
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function userFacingChunks(call: TelegramCall): string[] {
  const payload = call.payload;
  const chunks: string[] = [];
  if (typeof payload.text === "string") chunks.push(payload.text);
  if (typeof payload.caption === "string") chunks.push(payload.caption);
  const rich = asRecord(payload.rich_message);
  if (rich) {
    if (typeof rich.html === "string") chunks.push(rich.html);
    if (typeof rich.markdown === "string") chunks.push(rich.markdown);
    if (Array.isArray(rich.blocks)) chunks.push(flattenRich(rich.blocks));
  }
  const markup = asRecord(payload.reply_markup);
  const rows = Array.isArray(markup?.inline_keyboard) ? (markup!.inline_keyboard as unknown[]) : [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    for (const button of row) {
      const item = asRecord(button);
      if (item && typeof item.text === "string") chunks.push(item.text);
    }
  }
  return chunks;
}

export function htmlLooksValid(html: string): string | null {
  if (!html.includes("<")) return null;
  const voidTags = new Set(["br", "hr", "img"]);
  const stack: string[] = [];
  const tagRe = /<\/?([a-zA-Z0-9-]+)(?:\s[^>]*)?>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(html))) {
    const raw = match[0];
    const name = match[1].toLowerCase();
    if (raw.startsWith("</")) {
      const last = stack.pop();
      if (last !== name) return `unbalanced </${name}> (expected </${last ?? "none"}>)`;
    } else if (!raw.endsWith("/>") && !voidTags.has(name)) {
      stack.push(name);
    }
  }
  if (stack.length) return `unclosed <${stack[stack.length - 1]}>`;
  return null;
}

function flattenRich(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flattenRich).join(" ");
  if (!node || typeof node !== "object") return "";
  const record = node as Record<string, unknown>;
  if (typeof record.alternative_text === "string") return record.alternative_text;
  return Object.values(record).map(flattenRich).join(" ");
}

function buttonsFromBlocks(blocks: unknown): Array<{ text: string; callback_data?: string }> {
  const buttons: Array<{ text: string; callback_data?: string }> = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const record = asRecord(node);
    if (!record) return;
    if (record.type === "buttons" && Array.isArray(record.buttons)) {
      for (const button of record.buttons) {
        const item = asRecord(button);
        if (!item) continue;
        buttons.push({
          text: flattenRich(item.text),
          callback_data: typeof item.callback_data === "string" ? item.callback_data : undefined,
        });
      }
    }
    for (const value of Object.values(record)) walk(value);
  };
  walk(blocks);
  return buttons;
}

function buttonsOf(call: TelegramCall): Array<{ text: string; callback_data?: string }> {
  const markup = asRecord(call.payload.reply_markup);
  const rows = Array.isArray(markup?.inline_keyboard) ? (markup!.inline_keyboard as unknown[]) : [];
  const buttons: Array<{ text: string; callback_data?: string }> = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    for (const button of row) {
      const item = asRecord(button);
      if (!item) continue;
      buttons.push({
        text: String(item.text ?? ""),
        callback_data: typeof item.callback_data === "string" ? item.callback_data : undefined,
      });
    }
  }
  const rich = asRecord(call.payload.rich_message);
  const html = [rich?.html, call.payload.text, call.payload.caption].filter((part) => typeof part === "string").join("\n");
  for (const match of html.matchAll(/<tg-button(?!-row)\b([^>]*)>([\s\S]*?)<\/tg-button>/gi)) {
    const attrs = match[1] ?? "";
    const data = attrs.match(/\b(?:data|callback_data)="([^"]+)"/)?.[1];
    buttons.push({
      text: (match[2] ?? "").replace(/<[^>]+>/g, ""),
      callback_data: data,
    });
  }
  buttons.push(...buttonsFromBlocks(rich?.blocks));
  return buttons;
}

function isHomeScreen(text: string, buttons: Array<{ callback_data?: string }>): boolean {
  const data = buttons.map((button) => button.callback_data ?? "");
  const hasMainEntries = data.some((item) =>
    item === "mkt:live" || item === "menu:market" || item === "cht:menu" || item === "hub:mkt" || item === "hub:sig" || item === "hub:vip",
  );
  const looksHome = /main menu|welcome back|main desk|desk/i.test(text) || hasMainEntries;
  return looksHome && hasMainEntries;
}

function hasBack(buttons: Array<{ text: string; callback_data?: string }>): boolean {
  return buttons.some((button) => /back|⬅️/i.test(button.text) || button.callback_data === "nav:back" || button.callback_data === "menu:back");
}

function hasHome(buttons: Array<{ text: string; callback_data?: string }>): boolean {
  return buttons.some(
    (button) =>
      /home|menu|main desk/i.test(button.text) ||
      button.callback_data === "nav:home" ||
      button.callback_data === "menu:home",
  );
}

function richHasPhoto(call: TelegramCall): boolean {
  const rich = asRecord(call.payload.rich_message);
  if (!rich) return false;
  if (Array.isArray(rich.media) && rich.media.length) return true;
  if (Array.isArray(rich.blocks) && rich.blocks.some((block) => asRecord(block)?.type === "photo")) return true;
  return typeof rich.html === "string" && /<img\b/i.test(rich.html);
}

function photoCaption(call: TelegramCall): string {
  if (typeof call.payload.caption === "string" && call.payload.caption.trim()) return call.payload.caption.trim();
  const rich = asRecord(call.payload.rich_message);
  if (typeof rich?.html === "string") {
    return rich.html.replace(/<img\b[^>]*>/gi, "").replace(/<[^>]+>/g, " ").trim();
  }
  return "";
}

export function inspectCalls(input: {
  calls: TelegramCall[];
  updateKind: string;
  callbackQueryId?: string;
  privateChat: boolean;
  repro: string[];
}): Bug[] {
  const bugs: Bug[] = [];
  const { calls, repro } = input;

  if (input.callbackQueryId) {
    const answered = calls.some(
      (call) => call.method === "answerCallbackQuery" && String(call.payload.callback_query_id) === input.callbackQueryId,
    );
    if (!answered) {
      bugs.push({
        id: `callback-unanswered:${input.callbackQueryId}`,
        title: "callback_query was not answered",
        area: "handler",
        isolated: true,
        repro,
        detail: `No answerCallbackQuery for ${input.callbackQueryId} after ${input.updateKind}`,
      });
    }
  }

  if (input.privateChat) {
    for (const call of calls) {
      if (call.method === "createForumTopic") {
        const chatId = Number(call.payload.chat_id);
        if (chatId > 0) {
          bugs.push({
            id: "forum-topic-private",
            title: "createForumTopic was called in a private chat",
            area: "nav",
            isolated: false,
            repro,
            detail: `createForumTopic chat_id=${chatId} name=${String(call.payload.name ?? "")}`,
          });
        }
      }
    }
  }

  const sendPhotoIndexes = calls
    .map((call, index) => ({ call, index }))
    .filter((item) => item.call.method === "sendPhoto" || (item.call.method === "sendRichMessage" && richHasPhoto(item.call)));
  for (const item of sendPhotoIndexes) {
    const caption = photoCaption(item.call);
    const buttons = buttonsOf(item.call);
    const next = calls[item.index + 1];
    const standalone = !caption && buttons.length === 0;
    const followedByText =
      next &&
      (next.method === "sendMessage" || next.method === "sendRichMessage") &&
      String(next.payload.chat_id) === String(item.call.payload.chat_id);
    if (standalone || (!caption && followedByText)) {
      bugs.push({
        id: `split-photo:${item.index}:${String(item.call.payload.chat_id)}`,
        title: "Photo or card was sent without its text and buttons in one message",
        area: "nav",
        isolated: false,
        repro,
        detail: `sendPhoto caption=${JSON.stringify(caption)} buttons=${buttons.length} followedBy=${next?.method ?? "none"}`,
      });
    }
    if (caption.length > 1024) {
      bugs.push({
        id: `caption-limit:${item.index}`,
        title: "Caption exceeds 1024 characters",
        area: "format",
        isolated: true,
        repro,
        detail: `caption length ${caption.length}`,
      });
    }
  }

  for (const [index, call] of calls.entries()) {
    if (!SEND_METHODS.has(call.method) && call.method !== "editMessageReplyMarkup") continue;
    const chunks = userFacingChunks(call);
    const joined = chunks.join("\n");
    if (ISO.test(joined)) {
      bugs.push({
        id: `iso:${call.method}:${index}`,
        title: "User-facing text contains a raw ISO timestamp",
        area: "format",
        isolated: true,
        repro,
        detail: joined.match(ISO)?.[0] ?? "ISO timestamp",
      });
    }
    for (const rule of FORBIDDEN) {
      if (rule.re.test(joined)) {
        bugs.push({
          id: `forbidden:${rule.token}:${call.method}:${index}`,
          title: `User-facing text contains '${rule.token}'`,
          area: "format",
          isolated: true,
          repro,
          detail: joined.slice(0, 240),
        });
      }
    }
    if (joined.includes("—")) {
      bugs.push({
        id: `emdash:${call.method}:${index}`,
        title: "User-facing text contains an em-dash placeholder",
        area: "format",
        isolated: true,
        repro,
        detail: joined.slice(0, 240),
      });
    }
    for (const chunk of chunks) {
      const htmlError = htmlLooksValid(chunk);
      if (htmlError) {
        bugs.push({
          id: `html:${call.method}:${index}`,
          title: "Rich HTML is not valid",
          area: "format",
          isolated: true,
          repro,
          detail: `${htmlError}: ${chunk.slice(0, 200)}`,
        });
      }
    }
    if (typeof call.payload.text === "string" && call.payload.text.length > 4096) {
      bugs.push({
        id: `text-limit:${index}`,
        title: "Message text exceeds 4096 characters",
        area: "format",
        isolated: true,
        repro,
        detail: `text length ${call.payload.text.length}`,
      });
    }

    const buttons = buttonsOf(call);
    const seen = new Map<string, number>();
    for (const button of buttons) {
      if (!button.callback_data) continue;
      if (Buffer.byteLength(button.callback_data, "utf8") > 64) {
        bugs.push({
          id: `callback-bytes:${button.callback_data}`,
          title: "callback_data exceeds 64 bytes",
          area: "handler",
          isolated: true,
          repro,
          detail: button.callback_data,
        });
      }
      seen.set(button.callback_data, (seen.get(button.callback_data) ?? 0) + 1);
    }
    for (const [data, count] of seen) {
      if (count > 1) {
        bugs.push({
          id: `dup-button:${data}:${index}`,
          title: "Duplicate callback buttons on one screen",
          area: "nav",
          isolated: false,
          repro,
          detail: `${data} appeared ${count} times`,
        });
      }
    }

    if (buttons.length && SEND_METHODS.has(call.method)) {
      const text = chunks.join("\n");
      if (!isHomeScreen(text, buttons) && (!hasBack(buttons) || !hasHome(buttons))) {
        bugs.push({
          id: `nav-buttons:${call.method}:${index}:${buttons.map((button) => button.callback_data).join(",")}`,
          title: "Non-home screen is missing Back and Home buttons",
          area: "nav",
          isolated: false,
          repro,
          detail: `back=${hasBack(buttons)} home=${hasHome(buttons)} buttons=${buttons.map((button) => `${button.text}:${button.callback_data ?? ""}`).join(" | ")}`,
        });
      }
    }
  }

  return bugs;
}

export function inspectNavigation(input: {
  calls: TelegramCall[];
  fromCallback: boolean;
  repro: string[];
}): Bug[] {
  if (!input.fromCallback) return [];
  const outbound = input.calls.filter((call) => SEND_METHODS.has(call.method) || NAV_EDIT_METHODS.has(call.method));
  const sentNew = outbound.filter((call) => call.method.startsWith("send"));
  const edited = outbound.filter((call) => NAV_EDIT_METHODS.has(call.method));
  const deleted = input.calls.some((call) => call.method === "deleteMessage");
  if (sentNew.length && !edited.length && !deleted) {
    return [
      {
        id: `nav-pile:${sentNew.map((call) => call.method).join("+")}`,
        title: "Navigation sent a new message instead of editing or deleting the previous bot message",
        area: "nav",
        isolated: false,
        repro: input.repro,
        detail: `methods=${outbound.map((call) => call.method).join(", ")}`,
      },
    ];
  }
  return [];
}

export function dedupeBugs(bugs: Bug[]): Bug[] {
  const seen = new Set<string>();
  const out: Bug[] = [];
  for (const bug of bugs) {
    const key = `${bug.id}|${bug.detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(bug);
  }
  return out;
}
