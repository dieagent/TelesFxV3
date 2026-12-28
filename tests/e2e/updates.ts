import { E2E_BOT } from "./telegram-mock";

export type TgUser = {
  id: number;
  first_name: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
};

export const USER: TgUser = { id: 700001, first_name: "Amina", username: "amina_e2e", language_code: "en" };
export const OWNER: TgUser = { id: 42, first_name: "Owner", username: "desk_owner", language_code: "en" };
export const PARTNER: TgUser = { id: 700002, first_name: "Partner", username: "partner_e2e", language_code: "en" };

let nextUpdateId = 1;
let nextMessageId = 1;
let nextCallbackId = 1;

export function resetUpdateIds(): void {
  // Keep climbing so a later boot cannot replay a completed telegram_updates id.
}

export function nextIds() {
  return {
    updateId: () => nextUpdateId++,
    messageId: () => nextMessageId++,
    callbackId: () => `cb-${nextCallbackId++}`,
  };
}

function privateChat(user: TgUser) {
  return { id: user.id, type: "private" as const, first_name: user.first_name, username: user.username };
}

export function textUpdate(input: {
  user: TgUser;
  text: string;
  chat?: Record<string, unknown>;
  messageId?: number;
  date?: number;
  entities?: unknown[];
  replyToMessageId?: number;
}): Record<string, unknown> {
  const chat = input.chat ?? privateChat(input.user);
  const messageId = input.messageId ?? nextMessageId++;
  const entities =
    input.entities ??
    (input.text.startsWith("/")
      ? [{ type: "bot_command", offset: 0, length: input.text.split(/\s/)[0]?.length ?? input.text.length }]
      : undefined);
  return {
    update_id: nextUpdateId++,
    message: {
      message_id: messageId,
      date: input.date ?? Math.floor(Date.now() / 1000),
      chat,
      from: { is_bot: false, ...input.user },
      text: input.text,
      entities,
    },
  };
}

export function photoUpdate(user: TgUser, caption?: string): Record<string, unknown> {
  return {
    update_id: nextUpdateId++,
    message: {
      message_id: nextMessageId++,
      date: Math.floor(Date.now() / 1000),
      chat: privateChat(user),
      from: { is_bot: false, ...user },
      photo: [{ file_id: "photo-e2e", file_unique_id: "photo-uniq", width: 640, height: 480 }],
      caption,
    },
  };
}

export function customEmojiUpdate(user: TgUser): Record<string, unknown> {
  const text = "🔥 gold";
  return {
    update_id: nextUpdateId++,
    message: {
      message_id: nextMessageId++,
      date: Math.floor(Date.now() / 1000),
      chat: privateChat(user),
      from: { is_bot: false, ...user },
      text,
      entities: [{ type: "custom_emoji", offset: 0, length: 2, custom_emoji_id: "5368324170671202286" }],
    },
  };
}

export function callbackUpdate(input: {
  user: TgUser;
  data: string;
  chat?: Record<string, unknown>;
  messageId?: number;
  date?: number;
  old?: boolean;
}): Record<string, unknown> {
  const chat = input.chat ?? privateChat(input.user);
  const date = input.old ? Math.floor(Date.now() / 1000) - 60 * 60 * 24 * 14 : (input.date ?? Math.floor(Date.now() / 1000));
  return {
    update_id: nextUpdateId++,
    callback_query: {
      id: `cb-${nextCallbackId++}`,
      from: { is_bot: false, ...input.user },
      chat_instance: `ci-${input.user.id}`,
      data: input.data,
      message: {
        message_id: input.messageId ?? nextMessageId++,
        date,
        chat,
        from: { id: E2E_BOT.id, is_bot: true, first_name: "Teles", username: E2E_BOT.username },
        text: "Previous desk screen",
      },
    },
  };
}

export function preCheckoutUpdate(input: {
  user: TgUser;
  payload: string;
  amount: number;
  currency?: string;
}): Record<string, unknown> {
  return {
    update_id: nextUpdateId++,
    pre_checkout_query: {
      id: `pc-${nextCallbackId++}`,
      from: { is_bot: false, ...input.user },
      currency: input.currency ?? "XTR",
      total_amount: input.amount,
      invoice_payload: input.payload,
    },
  };
}

export function successfulPaymentUpdate(input: {
  user: TgUser;
  payload: string;
  amount: number;
  chargeId: string;
}): Record<string, unknown> {
  return {
    update_id: nextUpdateId++,
    message: {
      message_id: nextMessageId++,
      date: Math.floor(Date.now() / 1000),
      chat: privateChat(input.user),
      from: { is_bot: false, ...input.user },
      successful_payment: {
        currency: "XTR",
        total_amount: input.amount,
        invoice_payload: input.payload,
        telegram_payment_charge_id: input.chargeId,
        provider_payment_charge_id: `prov-${input.chargeId}`,
        is_recurring: true,
        is_first_recurring: true,
        subscription_expiration_date: Math.floor(Date.now() / 1000) + 30 * 86400,
      },
    },
  };
}

export function groupTextUpdate(user: TgUser, text: string, chatId = -100200300): Record<string, unknown> {
  return textUpdate({
    user,
    text,
    chat: { id: chatId, type: "supergroup", title: "Owner log" },
  });
}

export function channelPostUpdate(text: string, chatId = -100400500): Record<string, unknown> {
  return {
    update_id: nextUpdateId++,
    channel_post: {
      message_id: nextMessageId++,
      date: Math.floor(Date.now() / 1000),
      chat: { id: chatId, type: "channel", title: "Signals" },
      text,
    },
  };
}

export function myChatMemberUpdate(input: {
  chat: Record<string, unknown>;
  status: string;
}): Record<string, unknown> {
  return {
    update_id: nextUpdateId++,
    my_chat_member: {
      chat: input.chat,
      from: { id: OWNER.id, is_bot: false, first_name: OWNER.first_name },
      date: Math.floor(Date.now() / 1000),
      old_chat_member: { user: { id: E2E_BOT.id, is_bot: true, first_name: "Teles" }, status: "left" },
      new_chat_member: { user: { id: E2E_BOT.id, is_bot: true, first_name: "Teles" }, status: input.status },
    },
  };
}
