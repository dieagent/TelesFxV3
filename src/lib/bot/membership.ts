import { Bot, InlineKeyboard } from "grammy";
import { env, isOwnerAsync } from "@/lib/config";
import { sqlOne } from "@/lib/db";
import { escapeHtml } from "@/lib/bot/format";
import { referralCodeFor, referralDeepLink } from "@/lib/referrals";
import { isInVipChannel } from "@/lib/membership/channel";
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
import { sendCopy } from "@/lib/copy/send";
import type { CopyButton } from "@/lib/copy/types";
import { buttonsToBlocks, htmlToBlocks, resolveRichText, type RichBlock } from "@/copy/blocks";
import { sanitizeCustomEmojiAlternatives, stripCustomEmojiBlocks } from "@/copy/renderRich";
import { scrubUserFacingText } from "@/copy/leaks";
import { resolveButtonIconDetails, resolveEmoji } from "@/lib/emoji/resolve";
import { loadButtonStyleConfig, styleButtons } from "@/lib/nav/buttons";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { safeErrorMessage } from "@/lib/telegram/redact";

async function userFromCtx(ctx: { api?: Pick<Bot["api"], "getChatMember">; from?: { id: number; username?: string; first_name?: string; last_name?: string; language_code?: string; is_premium?: boolean } }) {
  if (!ctx.from) throw new Error("missing telegram user");
  const telegramUserId = ctx.from.id;
  return upsertTelegramUser({
    telegramUserId: ctx.from.id,
    username: ctx.from.username,
    firstName: ctx.from.first_name,
    lastName: ctx.from.last_name,
    languageCode: ctx.from.language_code,
    isPremium: ctx.from.is_premium,
    inVipChannel: ctx.api ? () => isInVipChannel(ctx.api!, telegramUserId) : undefined,
  });
}

function keyboardToButtons(keyboard: InlineKeyboard): CopyButton[][] {
  return keyboard.inline_keyboard.map((row) => row.map((button) => ({
    text: button.text,
    callback_data: "callback_data" in button ? button.callback_data : undefined,
    url: "url" in button ? button.url : undefined,
    style: (button as { style?: CopyButton["style"] }).style,
  })));
}

/**
 * Membership screens are rich messages with their buttons inside the message
 * (Buttons blocks), styled and with premium emoji icons. No legacy reply_markup keyboard.
 */
async function sendRichOrHtml(bot: Bot, chatId: number, html: string, keyboard?: InlineKeyboard, thread: { message_thread_id?: number; direct_messages_topic_id?: number } = {}, replaceId?: number | null) {
  const markup = keyboard ?? new InlineKeyboard().text("Back", "nav:back").text("Home", "nav:home");
  const rows = keyboardToButtons(markup);
  const flat = rows.flat();
  if (!flat.some((button) => button.callback_data === "nav:home" || button.callback_data === "menu:home")) {
    if (!flat.some((button) => button.callback_data === "nav:back")) rows.push([{ text: "Back", callback_data: "nav:back" }, { text: "Home", callback_data: "nav:home" }]);
    else rows.push([{ text: "Home", callback_data: "nav:home" }]);
  }
  const styled = styleButtons(rows, await loadButtonStyleConfig());
  const iconKeys = styled.flatMap((row) => row.map((button) => button.icon_key).filter((key): key is string => Boolean(key)));
  const icons = await resolveButtonIconDetails(iconKeys).catch(() => ({}));
  const body = scrubUserFacingText(html.replace(/\s*\(TEST default\)/gi, ""));
  const blocks = [
    ...(htmlToBlocks(body) as RichBlock[]),
    ...buttonsToBlocks(styled, icons),
  ];
  const resolved = sanitizeCustomEmojiAlternatives((await resolveRichText(blocks, async (key) => {
    const emoji = await resolveEmoji(key);
    return { customEmojiId: emoji.customEmojiId, unicode: emoji.unicode };
  })) as RichBlock[]);
  let sentId: number | null = null;
  if (replaceId) {
    try {
      await bot.api.editMessageText(chatId, replaceId, { blocks: resolved as never });
      return;
    } catch (error) {
      if (safeErrorMessage(error).toLowerCase().includes("not modified")) return;
    }
  }
  try {
    const sent = await bot.api.sendRichMessage(chatId, { blocks: resolved as never }, thread);
    sentId = sent.message_id;
  } catch (error) {
    await enqueueOwnerLog("errors", "Rich delivery problem (membership blocks) in chat " + chatId + ": " + safeErrorMessage(error)).catch(() => undefined);
    try {
      const sent = await bot.api.sendRichMessage(chatId, { blocks: stripCustomEmojiBlocks(resolved) as never }, thread);
      sentId = sent.message_id;
    } catch (retryError) {
      await enqueueOwnerLog("errors", "Rich delivery problem (membership retry) in chat " + chatId + ": " + safeErrorMessage(retryError)).catch(() => undefined);
    }
  }
  if (replaceId && sentId && replaceId !== sentId) {
    await bot.api.deleteMessage(chatId, replaceId).catch(() => undefined);
  }
}

async function ephemeral(bot: Bot, ctx: { callbackQuery: { id: string }; chat?: { id: number } }, html: string, keyboard?: InlineKeyboard) {
  const markup = keyboard ?? new InlineKeyboard().text("Back", "nav:back").text("Home", "nav:home");
  const styled = styleButtons(keyboardToButtons(markup), await loadButtonStyleConfig());
  const icons = await resolveButtonIconDetails(styled.flatMap((row) => row.map((button) => button.icon_key ?? "").filter(Boolean))).catch(() => ({}));
  const blocks = [...(htmlToBlocks(scrubUserFacingText(html)) as RichBlock[]), ...buttonsToBlocks(styled, icons)];
  try {
    await bot.api.sendRichMessageEphemeralForCallback(ctx.callbackQuery.id, { blocks: blocks as never });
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
    .text("Back", "nav:back")
    .text("Home", "nav:home");
}

function ownerFinanceKeyboard(settings: Awaited<ReturnType<typeof loadCommercialSettings>>) {
  return new InlineKeyboard()
    .text(label(settings, "ownerMembers"), "own:members")
    .text(label(settings, "ownerRevenue"), "own:revenue").row()
    .text(label(settings, "ownerCommissions"), "own:commissions")
    .text(label(settings, "ownerPayouts"), "own:payouts").row()
    .text("Back", "nav:back")
    .text("Home", "nav:home");
}

function isMembershipCallback(data: string): boolean {
  return (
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
    const inviteLink = invite.link ?? "";
    const keyboard = inviteLink
      ? new InlineKeyboard().url("Open VIP invite", inviteLink).row().text("Back", "nav:back").text("Home", "nav:home")
      : new InlineKeyboard().text("VIP status", "vip:status").row().text("Back", "nav:back").text("Home", "nav:home");
    await sendCopy(bot, ctx, "payment.success", {
      payment_id: result.paymentId,
      invite_link: inviteLink || "Invite arrives here as soon as the VIP channel is confirmed.",
    }, {}, user.locale, keyboard);
  });

  bot.on("message:refunded_payment", async (ctx) => {
    const refund = ctx.message.refunded_payment;
    if (!refund) return;
    await applyRefund({ chargeId: refund.telegram_payment_charge_id, telegramUserId: ctx.from?.id, api: api() });
    if (ctx.chat?.id) {
      await sendCopy(bot, ctx, "payment.refund", {});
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
    if (ctx.chat?.id) await sendRichOrHtml(bot, ctx.chat.id, "<h3>{e:support} Payment support</h3><p>Send your payment question through Support in the desk. Telegram support cannot refund Stars purchases made in this bot. The owner can issue a refund when one is approved.</p>");
  });

  bot.command("terms", async (ctx) => {
    const terms = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'terms_text'");
    const text = typeof terms?.value === "string" ? terms.value : "Terms are not configured yet. Ask the owner before purchasing.";
    if (ctx.chat?.id) await sendRichOrHtml(bot, ctx.chat.id, `<h3>{e:shield} Terms</h3>${text.split(/\n{2,}/).map(section=>`<p>${escapeHtml(section).replace(/\n/g,"<br>")}</p>`).join("")}`);
  });

  bot.command("members", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id) || !ctx.from) return;
    const query = ctx.message?.text?.replace(/^\/members(?:@\w+)?\s*/, "") ?? "";
    const rows = await searchMembers(query);
    const text = rows.length
      ? rows.map((row) => `${row.telegram_user_id} · @${row.username ?? "none"} · ${row.first_name ?? ""} · ${row.status ?? "none"} · ${row.expires_at ?? "n/a"}`).join("\n")
      : "No matching stored members.";
    await ctx.reply(text, {
      reply_markup: new InlineKeyboard().text("Back", "nav:back").text("Home", "nav:home"),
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
      await ctx.reply("That Telegram user is not on the desk yet.");
      return;
    }
    await grantVip({ userId: account.user_id, actorTelegramId: ctx.from.id });
    const invite = await issueVipInvite({ api: api(), userId: account.user_id });
    if (invite.link) {
      try {
        await sendCopy(bot, { ...ctx, chat: { id: telegramUserId, type: "private" } } as typeof ctx, "payment.success", {
          payment_id: "grant",
          invite_link: invite.link,
        }, {}, "en", new InlineKeyboard().url("Open VIP invite", invite.link).row().text("Back", "nav:back").text("Home", "nav:home"));
      } catch {
        // The member may not have opened the bot yet.
      }
    }
    await sendRichOrHtml(
      bot,
      ctx.chat!.id,
      invite.link ? `<h3>{e:ok} VIP granted</h3><p>Invite sent to the member.</p>` : `<h3>{e:vip} VIP granted</h3><p>The invite will send after the VIP channel is confirmed.</p>`,
    );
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
      await ctx.reply("That Telegram user is not on the desk yet.");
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

    if (data === "menu:membership" || data === "vip:plans") {
      const membership = await currentMembership(user.id);
      const planRows = planConfigured(settings)
        ? settings.plans
            .map((plan) => `${plan.name}: ${plan.starsPrice} Stars${plan.durationDays ? ` / ${plan.durationDays} days` : ""}`)
            .join("\n")
        : "No subscription price is configured yet.";
      await sendCopy(bot, ctx, "vip.plans", {
        membership_status: membership?.status ?? "none",
        plan_rows: planRows,
        plan_name: settings.plans[0]?.name ?? "VIP",
        plan_days: settings.plans[0]?.durationDays ?? "",
        stars_price: settings.plans[0]?.starsPrice ?? "",
      }, {
        plan_rows: settings.plans.map((plan) => ({
          plan_name: plan.name,
          plan_days: plan.durationDays ?? "",
          stars_price: plan.starsPrice ?? "",
        })),
      }, user.locale);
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
        const tappedId = ctx.callbackQuery.message && "message_id" in ctx.callbackQuery.message ? ctx.callbackQuery.message.message_id : null;
        if (invoice.mode === "link" && invoice.link) {
          await sendRichOrHtml(
            bot,
            chatId,
            await vipCheckoutHtml(invoice.plan.name, invoice.plan.starsPrice, invoice.plan.durationDays ?? 30),
            new InlineKeyboard().url(label(settings, "pay") + " · " + invoice.plan.starsPrice + " Stars", invoice.link).success().row().text("Back", "nav:back").text("Home", "nav:home"),
            {},
            tappedId,
          );
        } else {
          await ephemeral(bot, ctx, "<p>Invoice sent. Complete payment in Telegram Stars.</p>");
          if (tappedId) await bot.api.deleteMessage(chatId, tappedId).catch(() => undefined);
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
      await sendCopy(bot, ctx, "referral.hub", {
        referral_count: dash.joins,
        qualified_count: dash.paidConversions,
        commission_on_hold: dash.balances.held ?? dash.balances.hold ?? "0",
        commission_available: dash.balances.available ?? dash.balances.released ?? "0",
        commission_paid: dash.balances.paid ?? "0",
        referral_link: link,
        commission_rule: settings.commission.kind
          ? `${settings.commission.kind} ${settings.commission.percent ?? settings.commission.fixedAmount ?? ""}`.trim()
          : "Commission is shown only after a rule is configured.",
      }, {}, user.locale);
      return;
    }

    if (data === "ref:payout") {
      const result = await requestPayout({ userId: user.id, telegramUserId: ctx.from.id });
      const tappedId = ctx.callbackQuery.message && "message_id" in ctx.callbackQuery.message ? ctx.callbackQuery.message.message_id : null;
      await sendRichOrHtml(
        bot,
        chatId,
        result.ok ? `<p>Payout ${escapeHtml(result.payoutId)} requested for ${escapeHtml(result.amount)} Stars.</p>` : `<p>${escapeHtml(result.error)}</p>`,
        new InlineKeyboard().text("Back", "nav:back").text("Home", "nav:home"),
        {},
        tappedId,
      );
      return;
    }

    if (data === "owner:members" || data.startsWith("own:")) {
      if (!await isOwnerAsync(ctx.from.id)) {
        await ctx.reply("Owner desk is restricted.", { reply_markup: new InlineKeyboard().text("Back", "nav:back").text("Home", "nav:home") });
        const tappedId = ctx.callbackQuery.message && "message_id" in ctx.callbackQuery.message ? ctx.callbackQuery.message.message_id : null;
        if (tappedId) await bot.api.deleteMessage(chatId, tappedId).catch(() => undefined);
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
        const tappedId = ctx.callbackQuery.message && "message_id" in ctx.callbackQuery.message ? ctx.callbackQuery.message.message_id : null;
        await sendRichOrHtml(bot, chatId, html, ownerFinanceKeyboard(settings), {}, tappedId);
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
        const tappedId = ctx.callbackQuery.message && "message_id" in ctx.callbackQuery.message ? ctx.callbackQuery.message.message_id : null;
        await sendRichOrHtml(
          bot,
          chatId,
          `<h2>Subscription revenue</h2><pre>${escapeHtml(verified)}</pre><pre>${escapeHtml(refunds)}</pre><p>Trading P/L is not included.</p>`,
          ownerFinanceKeyboard(settings),
          {},
          tappedId,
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
        return;
      }
      return next();
    }
  });
}

export { runMembershipJobs };

export function displayPlanName(name: string): string {
  return name.replace(/\s*\((?:TEST|test) default\)/g, "").trim() || "VIP";
}

async function vipCheckoutHtml(name: string, stars: number | null, days: number): Promise<string> {
  const plan = escapeHtml(displayPlanName(name));
  const price = stars ?? 0;
  return [
    `<h3>{e:vip} ${plan}</h3>`,
    `<table bordered compact><tr><th>Plan</th><td>${plan}</td></tr><tr><th>Price</th><td>{e:money} ${price} Stars</td></tr><tr><th>Length</th><td>{e:time} ${days} days, renews automatically</td></tr></table>`,
    `<blockquote>{e:premium} Tap the Stars button below to pay inside Telegram. VIP opens as soon as the payment is confirmed.</blockquote>`,
    `<details><summary>{e:info} How payment works</summary><p>Telegram handles the Stars payment. You can cancel auto-renew any time from VIP status. Payments are informational access to the desk, not a promise of profit.</p></details>`,
    `<footer>TELES FX V3 · VIP · times in IST</footer>`,
  ].join("");
}
