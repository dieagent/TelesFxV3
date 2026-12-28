import { Bot, InlineKeyboard } from "grammy";
import { env, isOwnerAsync } from "@/lib/config";
import { sqlOne } from "@/lib/db";
import { escapeHtml } from "@/lib/bot/format";
import { referralCodeFor, referralDeepLink } from "@/lib/referrals";
import { upsertTelegramUser } from "@/lib/users";
import {
  applyRefund,
  applySubscriptionUpdate,
  applySuccessfulPayment,
  currentMembership,
  grantVip,
  membershipIsActive,
  revokeVip,
  sendVipInvoice,
  setAutoRenew,
  validateCheckout,
} from "@/lib/membership/ledger";
import { runMembershipJobs } from "@/lib/membership/jobs";
import { decidePayout, listOpenPayouts, requestPayout } from "@/lib/membership/payouts";
import { commissionReport, membershipOverview, referralDashboard, revenueReport, searchMembers } from "@/lib/membership/reports";
import { billingModeFor, label, loadCommercialSettings, planConfigured } from "@/lib/membership/settings";
import { grammyTelegram } from "@/lib/membership/telegram";
import { handleChatMemberUpdate, handleJoinRequest, issueVipInvite, latestInviteForUser } from "@/lib/membership/vip";

async function userFromCtx(ctx: { from?: { id: number; username?: string; first_name?: string; last_name?: string; language_code?: string; is_premium?: boolean } }) {
  if (!ctx.from) throw new Error("missing telegram user");
  return upsertTelegramUser({
    telegramUserId: ctx.from.id,
    username: ctx.from.username,
    firstName: ctx.from.first_name,
    lastName: ctx.from.last_name,
    languageCode: ctx.from.language_code,
    isPremium: ctx.from.is_premium,
  });
}

async function sendRichOrHtml(bot: Bot, chatId: number, html: string, keyboard?: InlineKeyboard) {
  try {
    await bot.api.sendRichMessage(chatId, { html }, keyboard ? { reply_markup: keyboard } : undefined);
  } catch {
    await bot.api.sendMessage(chatId, html, { parse_mode: "HTML", reply_markup: keyboard });
  }
}

async function ephemeral(bot: Bot, ctx: { callbackQuery: { id: string }; chat?: { id: number } }, html: string, keyboard?: InlineKeyboard) {
  try {
    await bot.api.sendRichMessageEphemeralForCallback(ctx.callbackQuery.id, { html }, keyboard ? { reply_markup: keyboard } : undefined);
  } catch {
    if (ctx.chat?.id) await sendRichOrHtml(bot, ctx.chat.id, html, keyboard);
  }
}

function membershipKeyboard(settings: Awaited<ReturnType<typeof loadCommercialSettings>>, active: boolean, autoRenew: boolean, billingMode: string) {
  const keyboard = new InlineKeyboard();
  if (planConfigured(settings)) {
    for (const plan of settings.plans) {
      const mode = billingModeFor(plan);
      keyboard
        .text(
          `${mode === "subscription" ? label(settings, "subscribe") : label(settings, "pay")}: ${plan.name}`.slice(0, 64),
          `mem:pay:${plan.code}`,
        )
        .success()
        .row();
    }
  }
  if (active) {
    keyboard.text(label(settings, "vipInvite"), "mem:invite").row();
    if (billingMode === "subscription") {
      keyboard.text(autoRenew ? label(settings, "cancelRenewal") : label(settings, "resumeRenewal"), autoRenew ? "mem:cancel" : "mem:resume").row();
    }
  }
  keyboard.text(label(settings, "back"), "menu:home");
  return keyboard;
}

function referralKeyboard(settings: Awaited<ReturnType<typeof loadCommercialSettings>>) {
  return new InlineKeyboard()
    .text(label(settings, "requestPayout"), "ref:payout")
    .row()
    .text(label(settings, "back"), "menu:home");
}

function ownerFinanceKeyboard(settings: Awaited<ReturnType<typeof loadCommercialSettings>>) {
  return new InlineKeyboard()
    .text(label(settings, "ownerMembers"), "own:members")
    .text(label(settings, "ownerRevenue"), "own:revenue").row()
    .text(label(settings, "ownerCommissions"), "own:commissions")
    .text(label(settings, "ownerPayouts"), "own:payouts").row()
    .text("Owner desk", "menu:owner");
}

function isMembershipCallback(data: string): boolean {
  return (
    data === "menu:membership" ||
    data === "menu:referrals" ||
    data === "owner:members" ||
    data.startsWith("mem:") ||
    data.startsWith("mem:pay:") ||
    data.startsWith("ref:") ||
    data.startsWith("own:")
  );
}

export function registerMembershipHandlers(bot: Bot) {
  const api = () => grammyTelegram(bot.api);

  bot.on("pre_checkout_query", async (ctx) => {
    const query = ctx.preCheckoutQuery;
    try {
      const result = await validateCheckout({
        telegramUserId: query.from.id,
        currency: query.currency,
        totalAmount: query.total_amount,
        payload: query.invoice_payload,
      });
      await ctx.answerPreCheckoutQuery(result.ok, result.ok ? undefined : { error_message: result.error });
    } catch {
      await ctx.answerPreCheckoutQuery(false, { error_message: "Checkout could not be validated. Try again." });
    }
  });

  bot.on("message:successful_payment", async (ctx) => {
    const payment = ctx.message.successful_payment;
    if (!payment || !ctx.from) return;
    const user = await userFromCtx(ctx);
    const result = await applySuccessfulPayment({
      telegramUserId: ctx.from.id,
      currency: payment.currency,
      totalAmount: payment.total_amount,
      payload: payment.invoice_payload,
      chargeId: payment.telegram_payment_charge_id,
      providerChargeId: payment.provider_payment_charge_id,
      isRecurring: payment.is_recurring,
      isFirstRecurring: payment.is_first_recurring,
      subscriptionExpirationDate: payment.subscription_expiration_date,
      api: api(),
    });
    const invite = await issueVipInvite({ api: api(), userId: user.id });
    const lines = [
      "<h2>Payment verified</h2>",
      `<p>Membership is active. Payment id <code>${escapeHtml(result.paymentId)}</code>.</p>`,
    ];
    if (invite.link) lines.push(`<p>VIP invite: ${escapeHtml(invite.link)}</p>`);
    else if (invite.reason) lines.push(`<p>VIP invite pending: ${escapeHtml(invite.reason)}</p>`);
    await sendRichOrHtml(bot, ctx.chat.id, lines.join(""));
  });

  bot.on("message:refunded_payment", async (ctx) => {
    const refund = ctx.message.refunded_payment;
    if (!refund) return;
    await applyRefund({ chargeId: refund.telegram_payment_charge_id, telegramUserId: ctx.from?.id, api: api() });
    if (ctx.chat?.id) {
      await sendRichOrHtml(bot, ctx.chat.id, "<p>Refund recorded. VIP access from that payment is closed.</p>");
    }
  });

  bot.on("subscription", async (ctx) => {
    const update = ctx.subscription;
    if (!update) return;
    await applySubscriptionUpdate({
      telegramUserId: update.user.id,
      payload: update.invoice_payload,
      state: update.state,
    });
    const text =
      update.state === "canceled"
        ? "Auto-renew is cancelled. Access continues until the current period ends."
        : update.state === "active"
          ? "Auto-renew is active again."
          : "The latest subscription renewal failed. Access stays until the stored expiry, then VIP is removed.";
    try {
      await bot.api.sendMessage(update.user.id, text);
    } catch {
      // User may not have an open private chat.
    }
  });

  bot.on("chat_join_request", async (ctx) => {
    const request = ctx.chatJoinRequest;
    await handleJoinRequest({
      api: api(),
      chatId: request.chat.id,
      telegramUserId: request.from.id,
      inviteLink: request.invite_link?.invite_link,
    });
  });

  bot.on("chat_member", async (ctx) => {
    const update = ctx.chatMember;
    await handleChatMemberUpdate({
      chatId: update.chat.id,
      telegramUserId: update.new_chat_member.user.id,
      oldStatus: update.old_chat_member.status,
      newStatus: update.new_chat_member.status,
      inviteLink: update.invite_link?.invite_link,
    });
  });

  bot.command("paysupport", async (ctx) => {
    await ctx.reply("Payment support: send /support details or use Support in the desk. Telegram support cannot refund Stars purchases made in this bot. The owner can issue a refundStarPayment when a refund is approved.");
  });

  bot.command("terms", async (ctx) => {
    const terms = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'terms_text'");
    const text = typeof terms?.value === "string" ? terms.value : "Terms are not configured yet. Ask the owner before purchasing.";
    await ctx.reply(text);
  });

  bot.command("members", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id) || !ctx.from) return;
    const query = ctx.message?.text?.replace(/^\/members(?:@\w+)?\s*/, "") ?? "";
    const rows = await searchMembers(query);
    const text = rows.length
      ? rows.map((row) => `${row.telegram_user_id} · @${row.username ?? "none"} · ${row.first_name ?? ""} · ${row.status ?? "none"} · ${row.expires_at ?? "n/a"}`).join("\n")
      : "No matching stored members.";
    await ctx.reply(text, {
      reply_markup: new InlineKeyboard().text("Owner desk", "menu:owner"),
    });
  });

  bot.command("grantvip", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id) || !ctx.from) return;
    const telegramUserId = Number(ctx.message?.text?.split(/\s+/)[1]);
    if (!Number.isFinite(telegramUserId)) {
      await ctx.reply("Use /grantvip TELEGRAM_USER_ID");
      return;
    }
    const account = await sqlOne<{ user_id: string }>("select user_id::text from telegram_accounts where telegram_user_id = $1", [telegramUserId]);
    if (!account) {
      await ctx.reply("That Telegram user is not stored yet.");
      return;
    }
    await grantVip({ userId: account.user_id, actorTelegramId: ctx.from.id });
    const invite = await issueVipInvite({ api: api(), userId: account.user_id });
    await ctx.reply(invite.link ? `VIP granted. Invite: ${invite.link}` : `VIP granted. Invite pending: ${invite.reason ?? "unavailable"}`);
  });

  bot.command("revokevip", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id) || !ctx.from) return;
    const telegramUserId = Number(ctx.message?.text?.split(/\s+/)[1]);
    if (!Number.isFinite(telegramUserId)) {
      await ctx.reply("Use /revokevip TELEGRAM_USER_ID");
      return;
    }
    const account = await sqlOne<{ user_id: string }>("select user_id::text from telegram_accounts where telegram_user_id = $1", [telegramUserId]);
    if (!account) {
      await ctx.reply("That Telegram user is not stored yet.");
      return;
    }
    await revokeVip({ userId: account.user_id, actorTelegramId: ctx.from.id, api: api() });
    try {
      const { removeVipAccess } = await import("@/lib/membership/vip");
      await removeVipAccess({ api: api(), telegramUserId });
    } catch {
      // Membership is revoked even if channel removal fails.
    }
    await ctx.reply("VIP revoked.");
  });

  bot.command("refund", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id) || !ctx.from) return;
    const chargeId = ctx.message?.text?.split(/\s+/)[1];
    if (!chargeId) {
      await ctx.reply("Use /refund TELEGRAM_PAYMENT_CHARGE_ID");
      return;
    }
    const result = await applyRefund({ chargeId, api: api(), actorTelegramId: ctx.from.id, callTelegram: true });
    await ctx.reply(result.refunded ? `Refund recorded for payment ${result.paymentId}.` : "No stored payment matches that charge id.");
  });

  bot.on("callback_query:data", async (ctx, next) => {
    const data = ctx.callbackQuery.data;
    if (!isMembershipCallback(data)) return next();
    const user = await userFromCtx(ctx);
    const settings = await loadCommercialSettings();
    await ctx.answerCallbackQuery();
    const chatId = ctx.chat?.id;
    if (!chatId || !ctx.from) return;

    if (data === "menu:membership") {
      const membership = await currentMembership(user.id);
      const active = membershipIsActive(membership);
      const priceLine = planConfigured(settings)
        ? settings.plans
            .map((plan) => `${plan.name}: ${plan.starsPrice} Stars${plan.durationDays ? ` / ${plan.durationDays} days` : ""}`)
            .join("\n")
        : "No subscription price is configured yet.";
      const html = [
        `<h2>${escapeHtml(label(settings, "membership"))}</h2>`,
        `<p>Status: <b>${escapeHtml(membership?.status ?? "none")}</b></p>`,
        `<p>Expiry: <code>${escapeHtml(membership?.expires_at ?? "n/a")}</code></p>`,
        `<p>Auto-renew: ${membership?.auto_renew ? "on" : "off"}</p>`,
        `<p>${escapeHtml(priceLine)}</p>`,
        "<p>Trading P/L is separate from subscription revenue.</p>",
      ].join("");
      await sendRichOrHtml(bot, chatId, html, membershipKeyboard(settings, active, Boolean(membership?.auto_renew), settings.billingMode));
      return;
    }

    if (data === "mem:pay" || data.startsWith("mem:pay:")) {
      if (!planConfigured(settings)) {
        await ephemeral(bot, ctx, "<p>No subscription price is configured yet.</p>");
        return;
      }
      const planCode = data.startsWith("mem:pay:") ? data.slice("mem:pay:".length) : settings.plan.code;
      try {
        const invoice = await sendVipInvoice({ api: api(), chatId, userId: user.id, planCode });
        if (invoice.mode === "link" && invoice.link) {
          await sendRichOrHtml(
            bot,
            chatId,
            `<h2>${escapeHtml(invoice.plan.name)}</h2><p>${invoice.plan.starsPrice} Stars every 30 days.</p><p><a href="${escapeHtml(invoice.link)}">${escapeHtml(label(settings, "invoiceLink"))}</a></p>`,
            new InlineKeyboard().url(label(settings, "invoiceLink"), invoice.link).row().text(label(settings, "back"), "menu:membership"),
          );
        } else {
          await ephemeral(bot, ctx, "<p>Invoice sent. Complete payment in Telegram Stars.</p>");
        }
      } catch (error) {
        await ephemeral(bot, ctx, `<p>${escapeHtml(error instanceof Error ? error.message : "Invoice unavailable")}</p>`);
      }
      return;
    }

    if (data === "mem:invite") {
      const invite = await issueVipInvite({ api: api(), userId: user.id });
      const existing = invite.link ?? (await latestInviteForUser(user.id));
      await ephemeral(
        bot,
        ctx,
        existing ? `<p>VIP invite: ${escapeHtml(existing)}</p>` : `<p>${escapeHtml(invite.reason ?? "Invite unavailable")}</p>`,
      );
      return;
    }

    if (data === "mem:cancel" || data === "mem:resume") {
      try {
        await setAutoRenew({
          userId: user.id,
          telegramUserId: ctx.from.id,
          canceled: data === "mem:cancel",
          api: api(),
        });
        await ephemeral(bot, ctx, data === "mem:cancel" ? "<p>Auto-renew cancelled. Access continues until expiry.</p>" : "<p>Auto-renew resumed.</p>");
      } catch (error) {
        await ephemeral(bot, ctx, `<p>${escapeHtml(error instanceof Error ? error.message : "Subscription update failed")}</p>`);
      }
      return;
    }

    if (data === "menu:referrals") {
      const dash = await referralDashboard(user.id);
      const code = dash.code ?? referralCodeFor(ctx.from.id);
      const link = referralDeepLink(env("TELEGRAM_BOT_USERNAME"), code);
      const commissionLines = Object.keys(dash.balances).length
        ? Object.entries(dash.balances).map(([status, total]) => `${status}: ${total} XTR`)
        : ["No commission rows stored."];
      const html = [
        `<h2>${escapeHtml(label(settings, "referrals"))}</h2>`,
        `<p>Code: <code>${escapeHtml(code)}</code></p>`,
        `<p>Link: ${escapeHtml(link)}</p>`,
        `<p>Verified joins: <b>${escapeHtml(dash.joins)}</b></p>`,
        `<p>Paid conversions: <b>${escapeHtml(dash.paidConversions)}</b></p>`,
        `<p>${commissionLines.map(escapeHtml).join("<br>")}</p>`,
        settings.commission.kind
          ? `<p>Rule: ${escapeHtml(settings.commission.kind)} ${escapeHtml(String(settings.commission.percent ?? settings.commission.fixedAmount ?? ""))}</p>`
          : "<p>Commission is shown only after a rule is configured.</p>",
      ].join("");
      await sendRichOrHtml(bot, chatId, html, referralKeyboard(settings));
      return;
    }

    if (data === "ref:payout") {
      const result = await requestPayout({ userId: user.id, telegramUserId: ctx.from.id });
      await ephemeral(bot, ctx, result.ok ? `<p>Payout ${escapeHtml(result.payoutId)} requested for ${escapeHtml(result.amount)} Stars.</p>` : `<p>${escapeHtml(result.error)}</p>`);
      return;
    }

    if (data === "owner:members" || data.startsWith("own:")) {
      if (!await isOwnerAsync(ctx.from.id)) {
        await ctx.reply("Owner desk is restricted.");
        return;
      }
      if (data === "owner:members" || data === "own:members") {
        const overview = await membershipOverview();
        const rows = await searchMembers("");
        const html = [
          "<h2>Members</h2>",
          `<p>Users ${overview.users} · active ${overview.activeMemberships} · expired ${overview.expiredMemberships} · attributed ${overview.attributedJoins}</p>`,
          `<pre>${escapeHtml(rows.map((row) => `${row.telegram_user_id} @${row.username ?? "-"} ${row.status ?? "none"}`).join("\n") || "No stored members.")}</pre>`,
          "<p>Search with /members username_or_id. Grant with /grantvip ID. Revoke with /revokevip ID.</p>",
        ].join("");
        await sendRichOrHtml(bot, chatId, html, ownerFinanceKeyboard(settings));
        return;
      }
      if (data === "own:revenue") {
        const report = await revenueReport();
        const verified = report.verified.length
          ? report.verified.map((row) => `${row.currency}: ${row.total} from ${row.n} verified payments`).join("\n")
          : "No verified subscription payments stored.";
        const refunds = report.refunds.length
          ? report.refunds.map((row) => `${row.currency}: ${row.total} from ${row.n} refunds`).join("\n")
          : "No refunds stored.";
        await sendRichOrHtml(
          bot,
          chatId,
          `<h2>Subscription revenue</h2><pre>${escapeHtml(verified)}</pre><pre>${escapeHtml(refunds)}</pre><p>Trading P/L is not included.</p>`,
          ownerFinanceKeyboard(settings),
        );
        return;
      }
      if (data === "own:commissions") {
        const rows = await commissionReport();
        const text = rows.length
          ? rows.map((row) => `${row.status} ${row.currency}: ${row.total} (${row.n})`).join("\n")
          : "No commission rows stored.";
        await sendRichOrHtml(bot, chatId, `<h2>Commissions</h2><pre>${escapeHtml(text)}</pre>`, ownerFinanceKeyboard(settings));
        return;
      }
      if (data === "own:payouts") {
        const rows = await listOpenPayouts();
        const keyboard = ownerFinanceKeyboard(settings);
        for (const row of rows) {
          keyboard.row().text(`Approve ${row.id}`, `own:payok:${row.id}`).text(`Reject ${row.id}`, `own:payno:${row.id}`);
          if (row.status === "approved") keyboard.text(`Mark paid ${row.id}`, `own:paypaid:${row.id}`);
        }
        const text = rows.length
          ? rows.map((row) => `#${row.id} ${row.code ?? row.partner_id} ${row.amount} ${row.currency} ${row.status}`).join("\n")
          : "No open payout requests.";
        await sendRichOrHtml(bot, chatId, `<h2>Payouts</h2><pre>${escapeHtml(text)}</pre>`, keyboard);
        return;
      }
      if (data.startsWith("own:payok:") || data.startsWith("own:payno:") || data.startsWith("own:paypaid:")) {
        const payoutId = data.split(":")[2];
        const decision = data.startsWith("own:payok:") ? "approved" : data.startsWith("own:payno:") ? "rejected" : "paid";
        const result = await decidePayout({ payoutId, actorTelegramId: ctx.from.id, decision });
        await ephemeral(bot, ctx, result.ok ? `<p>Payout ${escapeHtml(payoutId)} ${decision}.</p>` : `<p>${escapeHtml(result.error)}</p>`);
      }
    }
  });
}

export { runMembershipJobs };
