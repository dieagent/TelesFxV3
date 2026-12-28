import type { Bot, Context } from "grammy";
import { enqueueOwnerLog } from "@/lib/owner-log";

export type PaymentHooks = {
  preCheckout?: (ctx: Context) => Promise<void>;
  successfulPayment?: (ctx: Context) => Promise<void>;
  refundedPayment?: (ctx: Context) => Promise<void>;
  subscription?: (ctx: Context) => Promise<void>;
  purchasedPaidMedia?: (ctx: Context) => Promise<void>;
};

const registeredUpdates = new Set<string>();
let paymentHooks: PaymentHooks = {};

const FILTER_TO_UPDATE: Record<string, string> = {
  message: "message",
  edited_message: "edited_message",
  channel_post: "channel_post",
  edited_channel_post: "edited_channel_post",
  business_connection: "business_connection",
  business_message: "business_message",
  edited_business_message: "edited_business_message",
  deleted_business_messages: "deleted_business_messages",
  message_reaction: "message_reaction",
  message_reaction_count: "message_reaction_count",
  inline_query: "inline_query",
  chosen_inline_result: "chosen_inline_result",
  callback_query: "callback_query",
  shipping_query: "shipping_query",
  pre_checkout_query: "pre_checkout_query",
  purchased_paid_media: "purchased_paid_media",
  poll: "poll",
  poll_answer: "poll_answer",
  my_chat_member: "my_chat_member",
  chat_member: "chat_member",
  chat_join_request: "chat_join_request",
  chat_boost: "chat_boost",
  removed_chat_boost: "removed_chat_boost",
  subscription: "subscription",
};

export function resetRegisteredUpdates(): void {
  registeredUpdates.clear();
}

export function noteUpdateTypes(filter: string | readonly string[]): void {
  const filters = Array.isArray(filter) ? filter : [filter];
  for (const item of filters) {
    const head = item.split(":")[0] ?? item;
    const updateType = FILTER_TO_UPDATE[head];
    if (updateType) registeredUpdates.add(updateType);
  }
}

export function allowedUpdatesFromHandlers(): string[] {
  return [...registeredUpdates].sort();
}

export function trackBotHandlers(bot: Bot): void {
  const originalOn = bot.on.bind(bot);
  bot.on = ((filter: string | readonly string[], ...middleware: unknown[]) => {
    noteUpdateTypes(filter);
    return (originalOn as (...args: unknown[]) => unknown)(filter, ...middleware);
  }) as unknown as typeof bot.on;

  const originalCommand = bot.command.bind(bot);
  bot.command = ((command: string | readonly string[], ...middleware: unknown[]) => {
    noteUpdateTypes("message");
    return (originalCommand as (...args: unknown[]) => unknown)(command, ...middleware);
  }) as unknown as typeof bot.command;
}

export function registerPaymentHooks(hooks: PaymentHooks): void {
  paymentHooks = { ...paymentHooks, ...hooks };
}

export function registerPaymentEventHandlers(bot: Bot): void {
  bot.on("pre_checkout_query", async (ctx) => {
    if (paymentHooks.preCheckout) {
      await paymentHooks.preCheckout(ctx);
      return;
    }
    await ctx.answerPreCheckoutQuery(false, {
      error_message: "Payments are not enabled on this desk yet.",
    });
  });

  bot.on("message:successful_payment", async (ctx) => {
    if (paymentHooks.successfulPayment) {
      await paymentHooks.successfulPayment(ctx);
      return;
    }
    const payment = ctx.message.successful_payment;
    await enqueueOwnerLog(
      "payments",
      `Stars payment ${payment.telegram_payment_charge_id}: ${payment.total_amount} ${payment.currency}`,
    );
  });

  bot.on("message:refunded_payment", async (ctx) => {
    if (paymentHooks.refundedPayment) {
      await paymentHooks.refundedPayment(ctx);
      return;
    }
    const payment = ctx.message.refunded_payment;
    await enqueueOwnerLog("payments", `Refund ${payment.telegram_payment_charge_id}: ${payment.total_amount} ${payment.currency}`);
  });

  bot.on("subscription", async (ctx) => {
    if (paymentHooks.subscription) await paymentHooks.subscription(ctx);
  });

  bot.on("purchased_paid_media", async (ctx) => {
    if (paymentHooks.purchasedPaidMedia) await paymentHooks.purchasedPaidMedia(ctx);
  });
}
