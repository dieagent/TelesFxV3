export type TelegramCall = {
  method: string;
  payload: Record<string, unknown>;
  at: number;
};

export type RecordedScreen = {
  chatId: number | null;
  messageId: number | null;
  method: string;
  text: string;
  caption: string;
  html: string;
  buttons: Array<{ text: string; callback_data?: string; url?: string }>;
  keyboardRows: Array<Array<{ text: string; callback_data?: string; url?: string }>>;
  hasPhoto: boolean;
  parseMode: string | null;
};

const BOT_ID = 999001;
const BOT_USERNAME = "telesfxbot";

let nextMessageId = 1000;
let nextFileId = 1;
let nextTopicId = 10;
const calls: TelegramCall[] = [];
const messages = new Map<string, RecordedScreen>();

function cloneValue(value: unknown): unknown {
  if (value && typeof value === "object" && "filename" in (value as object) && !Array.isArray(value)) {
    return { inputFile: true, filename: (value as { filename?: string }).filename ?? "file" };
  }
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(value)) {
    return { buffer: true, bytes: value.byteLength };
  }
  if (Array.isArray(value)) return value.map((item) => cloneValue(item));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) out[key] = cloneValue(item);
    return out;
  }
  return value;
}

function clonePayload(payload: unknown): Record<string, unknown> {
  const cloned = cloneValue(payload);
  return cloned && typeof cloned === "object" && !Array.isArray(cloned) ? cloned as Record<string, unknown> : {};
}

function chatKey(chatId: unknown, messageId: unknown): string {
  return `${String(chatId)}:${String(messageId)}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function richHtml(rich: unknown): string {
  const record = asRecord(rich);
  if (!record) return "";
  if (typeof record.html === "string") return record.html;
  if (typeof record.markdown === "string") return record.markdown;
  if (Array.isArray(record.blocks)) return blocksText(record.blocks);
  try {
    return JSON.stringify(record);
  } catch {
    return "";
  }
}

function blocksText(blocks: unknown[]): string {
  const parts: string[] = [];
  const walk = (node: unknown) => {
    if (typeof node === "string") {
      parts.push(node);
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const record = asRecord(node);
    if (!record) return;
    if (typeof record.text === "string") parts.push(record.text);
    for (const value of Object.values(record)) {
      if (value !== record.text) walk(value);
    }
  };
  blocks.forEach(walk);
  return parts.join(" ");
}

function extractButtons(markup: unknown): {
  buttons: RecordedScreen["buttons"];
  keyboardRows: RecordedScreen["keyboardRows"];
} {
  const record = asRecord(markup);
  const rows = Array.isArray(record?.inline_keyboard) ? (record!.inline_keyboard as unknown[]) : [];
  const keyboardRows: RecordedScreen["keyboardRows"] = [];
  const buttons: RecordedScreen["buttons"] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const nextRow: RecordedScreen["buttons"] = [];
    for (const button of row) {
      const item = asRecord(button);
      if (!item) continue;
      const parsed = {
        text: String(item.text ?? ""),
        callback_data: typeof item.callback_data === "string" ? item.callback_data : undefined,
        url: typeof item.url === "string" ? item.url : undefined,
      };
      nextRow.push(parsed);
      buttons.push(parsed);
    }
    keyboardRows.push(nextRow);
  }
  return { buttons, keyboardRows };
}

function richButtonText(text: unknown): string {
  if (typeof text === "string") return text;
  if (Array.isArray(text)) return text.map((part) => richButtonText(part)).join("");
  if (text && typeof text === "object" && "text" in text) return richButtonText((text as { text: unknown }).text);
  return "";
}

function buttonsFromRich(rich: unknown): RecordedScreen["buttons"] {
  const record = asRecord(rich);
  const blocks = Array.isArray(record?.blocks) ? record!.blocks as unknown[] : [];
  const buttons: RecordedScreen["buttons"] = [];
  for (const block of blocks) {
    const item = asRecord(block);
    if (!item || item.type !== "buttons" || !Array.isArray(item.buttons)) continue;
    for (const button of item.buttons) {
      const row = asRecord(button);
      if (!row) continue;
      buttons.push({
        text: richButtonText(row.text),
        callback_data: typeof row.callback_data === "string" ? row.callback_data : typeof row.data === "string" ? row.data : undefined,
        url: typeof row.url === "string" ? row.url : undefined,
      });
    }
  }
  return buttons;
}

function richHasPhotoBlock(rich: unknown): boolean {
  const record = asRecord(rich);
  if (!record) return false;
  if (record.photo || (Array.isArray(record.media) && record.media.length)) return true;
  return Array.isArray(record.blocks) && record.blocks.some((block) => asRecord(block)?.type === "photo");
}

function textFromPayload(method: string, payload: Record<string, unknown>): { text: string; caption: string; html: string } {
  const rich = payload.rich_message;
  const html = richHtml(rich);
  const text = typeof payload.text === "string" ? payload.text : html;
  const caption = typeof payload.caption === "string" ? payload.caption : "";
  if (method === "editMessageCaption" && typeof payload.caption === "string") {
    return { text: payload.caption, caption: payload.caption, html: payload.caption };
  }
  if (method === "editMessageText" && typeof payload.text === "string") {
    return { text: payload.text, caption: "", html: payload.text };
  }
  if ((method === "editMessageText" || method === "sendRichMessage") && html) {
    return { text: html, caption: html, html };
  }
  return { text, caption, html: html || text || caption };
}

function fakeMessage(method: string, payload: Record<string, unknown>): Record<string, unknown> {
  const chatId = Number(payload.chat_id ?? 0);
  const messageId = nextMessageId;
  nextMessageId += 1;
  const extracted = textFromPayload(method, payload);
  const extractedButtons = extractButtons(payload.reply_markup);
  const richButtons = buttonsFromRich(payload.rich_message);
  const buttons = extractedButtons.buttons.length ? extractedButtons.buttons : richButtons;
  const keyboardRows = extractedButtons.keyboardRows.length ? extractedButtons.keyboardRows : richButtons.map((button) => [button]);
  const hasPhoto = method === "sendPhoto" || Boolean(payload.photo) || richHasPhotoBlock(payload.rich_message);
  const screen: RecordedScreen = {
    chatId: Number.isFinite(chatId) ? chatId : null,
    messageId,
    method,
    text: extracted.text,
    caption: extracted.caption,
    html: extracted.html,
    buttons,
    keyboardRows,
    hasPhoto,
    parseMode: typeof payload.parse_mode === "string" ? payload.parse_mode : null,
  };
  messages.set(chatKey(chatId, messageId), screen);
  const message: Record<string, unknown> = {
    message_id: messageId,
    date: Math.floor(Date.now() / 1000),
    chat: { id: chatId, type: chatId < 0 ? "supergroup" : "private" },
    from: { id: BOT_ID, is_bot: true, first_name: "Teles", username: BOT_USERNAME },
  };
  if (screen.hasPhoto) {
    message.photo = [{ file_id: `file-${nextFileId++}`, file_unique_id: `uniq-${messageId}`, width: 800, height: 450 }];
    if (extracted.caption) message.caption = extracted.caption;
  } else if (extracted.text) {
    message.text = extracted.text;
  }
  if (payload.reply_markup) message.reply_markup = payload.reply_markup;
  return message;
}

function mockResult(method: string, payload: Record<string, unknown>): unknown {
  switch (method) {
    case "getMe":
      return {
        id: BOT_ID,
        is_bot: true,
        first_name: "Teles Fx",
        username: BOT_USERNAME,
        can_join_groups: true,
        can_read_all_group_messages: false,
        supports_inline_queries: false,
      };
    case "sendMessage":
    case "sendPhoto":
    case "sendRichMessage":
    case "sendInvoice":
    case "sendRichMessageDraft":
      return fakeMessage(method, payload);
    case "sendRichMessageEphemeralForCallback":
      return fakeMessage("sendMessage", { ...payload, chat_id: payload.chat_id ?? 0 });
    case "editMessageText":
    case "editMessageCaption":
    case "editMessageReplyMarkup":
    case "editMessageMedia": {
      const key = chatKey(payload.chat_id, payload.message_id);
      const existing = messages.get(key);
      const extracted = textFromPayload(method, payload);
      const extractedButtons = extractButtons(payload.reply_markup);
      const richButtons = buttonsFromRich(payload.rich_message);
      const buttons = extractedButtons.buttons.length ? extractedButtons.buttons : richButtons;
      const keyboardRows = extractedButtons.keyboardRows.length ? extractedButtons.keyboardRows : richButtons.map((button) => [button]);
      if (existing) {
        existing.text = extracted.text || existing.text;
        existing.caption = extracted.caption || existing.caption;
        existing.html = extracted.html || existing.html;
        if (richHasPhotoBlock(payload.rich_message) || payload.media) existing.hasPhoto = true;
        if (buttons.length) {
          existing.buttons = buttons;
          existing.keyboardRows = keyboardRows;
        }
        existing.method = method;
      }
      return fakeMessage(method, { ...payload, chat_id: payload.chat_id });
    }
    case "deleteMessage":
    case "answerCallbackQuery":
    case "answerPreCheckoutQuery":
    case "answerChatJoinRequestQuery":
      return true;
    case "createInvoiceLink":
      return `https://t.me/invoice/e2e-${nextFileId++}`;
    case "createChatInviteLink":
    case "createChatSubscriptionInviteLink":
      return {
        invite_link: `https://t.me/+e2eInvite${nextFileId++}`,
        creator: { id: BOT_ID, is_bot: true, first_name: "Teles" },
        creates_join_request: true,
        is_primary: false,
        is_revoked: false,
      };
    case "createForumTopic":
      return {
        message_thread_id: nextTopicId++,
        name: String(payload.name ?? "topic"),
        icon_color: 7322096,
      };
    case "getChat":
      return {
        id: Number(payload.chat_id),
        type: Number(payload.chat_id) < 0 ? (String(payload.chat_id) === "-100400500" || String(payload.chat_id) === "-100111222" ? "channel" : "supergroup") : "private",
        title: "E2E chat",
        is_forum: true,
      };
    case "getChatMember":
      return {
        status: "administrator",
        can_invite_users: true,
        can_restrict_members: true,
        can_post_messages: true,
        user: { id: Number(payload.user_id), is_bot: true, first_name: "Teles" },
      };
    case "getChatMemberCount":
      return 4;
    case "getCustomEmojiStickers": {
      const ids = Array.isArray(payload.custom_emoji_ids) ? payload.custom_emoji_ids : [];
      return ids.map((id) => ({
        custom_emoji_id: String(id),
        emoji: "🔥",
        set_name: "TelesDeskE2E",
        type: "custom_emoji",
        is_animated: false,
        is_video: false,
      }));
    }
    case "getStickerSet":
      return {
        name: String(payload.name ?? "TelesDeskE2E"),
        title: "Teles Desk E2E",
        sticker_type: "custom_emoji",
        stickers: [
          {
            custom_emoji_id: "5368324170671202286",
            emoji: "🔥",
            type: "custom_emoji",
            is_animated: false,
            is_video: false,
          },
        ],
      };
    case "approveChatJoinRequest":
    case "declineChatJoinRequest":
    case "banChatMember":
    case "unbanChatMember":
    case "refundStarPayment":
    case "editUserStarSubscription":
    case "setWebhook":
    case "deleteWebhook":
      return true;
    default:
      return true;
  }
}

export function telegramCalls(): TelegramCall[] {
  return calls;
}

export function resetTelegramMock(): void {
  calls.length = 0;
  messages.clear();
}

export function recordedScreens(): RecordedScreen[] {
  return [...messages.values()];
}

export function installTelegramMock(bot: import("grammy").Bot): void {
  bot.api.config.use(async (_prev, method, payload) => {
    const cloned = clonePayload(payload);
    calls.push({ method, payload: cloned, at: Date.now() });
    if (method === "setWebhook") {
      throw new Error("e2e harness refused setWebhook");
    }
    return { ok: true, result: mockResult(method, cloned) } as never;
  });
}

export const E2E_BOT = { id: BOT_ID, username: BOT_USERNAME };
