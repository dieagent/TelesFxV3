import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Bot } from "grammy";
import { sql, sqlOne } from "@/lib/db";
import { emitEvent, listEvents } from "@/lib/events";
import { parseStartPayload, referralCodeFor } from "@/lib/referrals";
import { attributeReferral, upsertTelegramUser } from "@/lib/users";
import { decodeInvoicePayload, encodeInvoicePayload } from "@/lib/membership/payload";
import { loadCommercialSettings, planConfigured } from "@/lib/membership/settings";
import {
  applyRefund,
  applySubscriptionUpdate,
  applySuccessfulPayment,
  currentMembership,
  grantVip,
  membershipIsActive,
  revokeVip,
  sendVipInvoice,
  validateCheckout,
} from "@/lib/membership/ledger";
import { createMockTelegram } from "@/lib/membership/telegram";
import { handleJoinRequest, issueVipInvite } from "@/lib/membership/vip";
import { expireMemberships, runMembershipJobs, sendExpiryReminders } from "@/lib/membership/jobs";
import { decidePayout, requestPayout } from "@/lib/membership/payouts";
import { commissionReport, referralDashboard, revenueReport, searchMembers } from "@/lib/membership/reports";
import { registerMembershipHandlers } from "@/lib/bot/membership";

let seq = 1000;
function nextTelegramId() {
  seq += 1;
  return seq;
}

async function makeUser(telegramUserId = nextTelegramId(), firstName = "Member") {
  const user = await upsertTelegramUser({ telegramUserId, firstName, username: `u${telegramUserId}` });
  return { user, telegramUserId };
}

async function restoreStoredTestDefaults() {
  await sql("update subscription_plans set stars_price = 1, is_active = true where code in ('vip_30d','one_off')");
  await sql("update subscription_plans set duration_days = 30 where code = 'vip_30d'");
  await sql("update commission_rules set percent = 10, hold_days = 0, is_active = true where plan_code = 'vip_30d'");
  await sql(
    `insert into system_settings (key, value, updated_at) values
      ('min_payout_stars', '1'::jsonb, now()),
      ('commission_hold_days', '0'::jsonb, now()),
      ('commission_percent', '10'::jsonb, now()),
      ('expiry_reminder_days', '3'::jsonb, now()),
      ('ui_labels', $1::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [JSON.stringify({ membership: "Membership", pay: "Pay with Stars" })],
  );
}

async function clearCommercialSettings() {
  await sql("delete from system_settings where key in ('pricing','ui_labels','expiry_reminder_days','commercial','membership_pricing')");
  await sql("update subscription_plans set is_active = false, stars_price = null");
  await sql("update commission_rules set is_active = false");
  await sql("update system_settings set value = 'null'::jsonb where key in ('min_payout_stars','commission_percent','commission_hold_days')");
}

async function activePlanCode() {
  const settings = await loadCommercialSettings();
  return settings.plan.code;
}

beforeEach(async () => {
  process.env.VIP_CHANNEL_ID = "-100111";
  process.env.TELEGRAM_BOT_USERNAME = "telesfxbot";
  process.env.OWNER_TELEGRAM_IDS = "42";
  await restoreStoredTestDefaults();
});

afterEach(async () => {
  await restoreStoredTestDefaults();
});

describe("commercial settings", () => {
  it("hides checkout when no price is stored", async () => {
    await clearCommercialSettings();
    const settings = await loadCommercialSettings();
    expect(planConfigured(settings)).toBe(false);
    expect(settings.plan.starsPrice).toBeNull();
    expect(settings.commission.kind).toBeNull();
  });

  it("reads owner-editable pricing from system_settings without inventing a live price", async () => {
    const settings = await loadCommercialSettings();
    expect(settings.plan.code).toBe("vip_30d");
    expect(settings.plan.starsPrice).toBe(1);
    expect(settings.plan.durationDays).toBe(30);
    expect(settings.commission.percent).toBe(10);
    expect(settings.holdDays).toBe(0);
    expect(settings.minPayoutStars).toBe(1);
    expect(settings.labels.membership).toBe("Membership");
  });
});

describe("referrals", () => {
  it("parses only issued-style ref_ payloads", () => {
    expect(parseStartPayload("/start ref_uabc")).toEqual({ kind: "referral", code: "uabc" });
    expect(parseStartPayload("/start")).toEqual({ kind: "plain" });
    expect(parseStartPayload("/start vip_checkout")).toEqual({ kind: "screen", screen: "vip_checkout" });
  });

  it("attributes first touch and ignores self-referral, unknown codes, and repeats", async () => {
    const partner = await makeUser();
    const referred = await makeUser();
    const code = referralCodeFor(partner.telegramUserId);
    expect(await attributeReferral(referred.user.id, code, referred.telegramUserId)).toBe("attributed");
    expect(await attributeReferral(referred.user.id, code, referred.telegramUserId)).toBe("ignored");
    expect(await attributeReferral(partner.user.id, code, partner.telegramUserId)).toBe("ignored");
    expect(await attributeReferral(referred.user.id, "missing", referred.telegramUserId)).toBe("unknown");
    const events = await listEvents(10, "referral.");
    expect(events.some((event) => event.event_type === "referral.attributed")).toBe(true);
  });
});

describe("stars payments and membership", () => {
  it("creates a 30-day subscription invoice link from configured settings", async () => {
    const buyer = await makeUser();
    const api = createMockTelegram();
    const invoice = await sendVipInvoice({ api, chatId: buyer.telegramUserId, userId: buyer.user.id, planCode: await activePlanCode() });
    expect(invoice.mode).toBe("link");
    expect(invoice.link).toContain("https://t.me/invoice/");
    expect(api.calls[0]?.method).toBe("createInvoiceLink");
    expect(api.calls[0]?.args).toMatchObject({ currency: "XTR", subscriptionPeriod: 2_592_000 });
    const decoded = decodeInvoicePayload(invoice.payload);
    expect(decoded?.userId).toBe(String(buyer.user.id));
  });

  it("rejects pre-checkout when the amount does not match the stored price", async () => {
    const buyer = await makeUser();
    const payload = encodeInvoicePayload({ planCode: await activePlanCode(), userId: String(buyer.user.id), nonce: "abcd1234" });
    const bad = await validateCheckout({
      telegramUserId: buyer.telegramUserId,
      currency: "XTR",
      totalAmount: 9,
      payload,
    });
    expect(bad.ok).toBe(false);
    const good = await validateCheckout({
      telegramUserId: buyer.telegramUserId,
      currency: "XTR",
      totalAmount: 1,
      payload,
    });
    expect(good.ok).toBe(true);
  });

  it("activates membership once per charge id and accrues commission from the referral", async () => {
    const partner = await makeUser();
    const buyer = await makeUser();
    await attributeReferral(buyer.user.id, referralCodeFor(partner.telegramUserId), buyer.telegramUserId);
    const payload = encodeInvoicePayload({ planCode: await activePlanCode(), userId: String(buyer.user.id), nonce: "paynonce1" });
    const first = await applySuccessfulPayment({
      telegramUserId: buyer.telegramUserId,
      currency: "XTR",
      totalAmount: 1,
      payload,
      chargeId: `charge-${buyer.telegramUserId}`,
      isRecurring: true,
      isFirstRecurring: true,
      subscriptionExpirationDate: Math.floor(Date.now() / 1000) + 2_592_000,
    });
    const second = await applySuccessfulPayment({
      telegramUserId: buyer.telegramUserId,
      currency: "XTR",
      totalAmount: 1,
      payload,
      chargeId: `charge-${buyer.telegramUserId}`,
    });
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    const membership = await currentMembership(buyer.user.id);
    expect(membershipIsActive(membership)).toBe(true);
    const dash = await referralDashboard(partner.user.id);
    expect(dash.joins).toBe("1");
    expect(dash.paidConversions).toBe("1");
    expect(Number(dash.balances.PAYABLE ?? dash.balances.APPROVED ?? 0)).toBeGreaterThan(0);
    const revenue = await revenueReport();
    expect(revenue.verified[0]?.total).toBeTruthy();
  });

  it("keeps a paid renewal valid after the owner changes the price", async () => {
    const buyer = await makeUser();
    const planCode = await activePlanCode();
    const payload = encodeInvoicePayload({ planCode, userId: String(buyer.user.id), nonce: "oldprice1" });
    await sql("update subscription_plans set stars_price = 5 where code = $1", [planCode]);
    const paid = { telegramUserId: buyer.telegramUserId, currency: "XTR", totalAmount: 1, payload };
    expect((await validateCheckout(paid)).ok).toBe(false);
    await applySuccessfulPayment({ ...paid, chargeId: `old-${buyer.telegramUserId}`, isRecurring: true });
    expect(membershipIsActive(await currentMembership(buyer.user.id))).toBe(true);
  });

  it("renews from a later recurring payment and records cancel or failed subscription updates", async () => {
    const buyer = await makeUser();
    const payload = encodeInvoicePayload({ planCode: await activePlanCode(), userId: String(buyer.user.id), nonce: "renew001" });
    await applySuccessfulPayment({
      telegramUserId: buyer.telegramUserId,
      currency: "XTR",
      totalAmount: 1,
      payload,
      chargeId: `first-${buyer.telegramUserId}`,
      isRecurring: true,
      isFirstRecurring: true,
      subscriptionExpirationDate: Math.floor(Date.now() / 1000) + 1000,
    });
    await applySuccessfulPayment({
      telegramUserId: buyer.telegramUserId,
      currency: "XTR",
      totalAmount: 1,
      payload,
      chargeId: `renew-${buyer.telegramUserId}`,
      isRecurring: true,
      subscriptionExpirationDate: Math.floor(Date.now() / 1000) + 2_592_000,
    });
    const renewed = await currentMembership(buyer.user.id);
    expect(new Date(renewed!.expires_at!).getTime()).toBeGreaterThan(Date.now() + 86_400_000);
    await applySubscriptionUpdate({ telegramUserId: buyer.telegramUserId, payload, state: "canceled" });
    expect((await currentMembership(buyer.user.id))?.auto_renew).toBe(false);
    await applySubscriptionUpdate({ telegramUserId: buyer.telegramUserId, payload, state: "failed" });
    expect((await currentMembership(buyer.user.id))?.access_state).toBe("renewal_failed");
    await applySubscriptionUpdate({ telegramUserId: buyer.telegramUserId, payload, state: "active" });
    expect((await currentMembership(buyer.user.id))?.auto_renew).toBe(true);
  });

  it("refunds a verified payment, reverses unpaid commission, and closes membership", async () => {
    const partner = await makeUser();
    const buyer = await makeUser();
    await attributeReferral(buyer.user.id, referralCodeFor(partner.telegramUserId), buyer.telegramUserId);
    const payload = encodeInvoicePayload({ planCode: await activePlanCode(), userId: String(buyer.user.id), nonce: "refund01" });
    const chargeId = `refund-${buyer.telegramUserId}`;
    await applySuccessfulPayment({
      telegramUserId: buyer.telegramUserId,
      currency: "XTR",
      totalAmount: 1,
      payload,
      chargeId,
    });
    const api = createMockTelegram();
    const refund = await applyRefund({ chargeId, telegramUserId: buyer.telegramUserId, api, callTelegram: true });
    expect(refund.refunded).toBe(true);
    expect(api.calls.some((call) => call.method === "refundStarPayment")).toBe(true);
    expect((await currentMembership(buyer.user.id))?.status).toBe("refunded");
    expect(api.calls.some((call) => call.method === "banChatMember")).toBe(true);
    const commissions = await commissionReport();
    expect(commissions.some((row) => row.status === "REVERSED")).toBe(true);
    const revenue = await revenueReport();
    expect(revenue.refunds.length).toBeGreaterThan(0);
  });
});

describe("vip channel access", () => {
  it("issues a single-use invite and auto-approves only active members", async () => {
    const buyer = await makeUser();
    await grantVip({ userId: buyer.user.id, actorTelegramId: 42 });
    const api = createMockTelegram();
    const invite = await issueVipInvite({ api, userId: buyer.user.id });
    expect(invite.link).toBeTruthy();
    expect(api.calls[0]?.method).toBe("createChatInviteLink");
    expect(api.calls[0]?.args).toMatchObject({ memberLimit: 1 });
    expect(await handleJoinRequest({ api, chatId: -100111, telegramUserId: buyer.telegramUserId, inviteLink: invite.link })).toBe("approved");
    const stranger = await makeUser();
    expect(await handleJoinRequest({ api, chatId: -100111, telegramUserId: stranger.telegramUserId })).toBe("declined");
  });

  it("expires membership, sends a reminder from stored reminder days, and removes channel access", async () => {
    const buyer = await makeUser();
    await grantVip({ userId: buyer.user.id, actorTelegramId: 42, durationDays: 2 });
    const api = createMockTelegram();
    const reminded = await sendExpiryReminders(api);
    expect(reminded).toBeGreaterThan(0);
    await sql("update memberships set expires_at = now() - interval '1 minute' where user_id = $1", [buyer.user.id]);
    const expired = await expireMemberships(api);
    expect(expired).toBeGreaterThan(0);
    expect((await currentMembership(buyer.user.id))?.status).toBe("expired");
    expect(api.calls.some((call) => call.method === "banChatMember")).toBe(true);
  });
});

describe("commissions and payouts", () => {
  it("skips commission when no rule is configured", async () => {
    await clearCommercialSettings();
    await sql("update subscription_plans set stars_price = 1, duration_days = 30, is_active = true where code = 'vip_30d'");
    await sql("update commission_rules set is_active = false");
    await sql("update system_settings set value = 'null'::jsonb where key = 'commission_percent'");
    const partner = await makeUser();
    const buyer = await makeUser();
    await attributeReferral(buyer.user.id, referralCodeFor(partner.telegramUserId), buyer.telegramUserId);
    const payload = encodeInvoicePayload({ planCode: await activePlanCode(), userId: String(buyer.user.id), nonce: "norule01" });
    await applySuccessfulPayment({
      telegramUserId: buyer.telegramUserId,
      currency: "XTR",
      totalAmount: 1,
      payload,
      chargeId: `norule-${buyer.telegramUserId}`,
    });
    const dash = await referralDashboard(partner.user.id);
    expect(dash.balances).toEqual({});
  });

  it("lets a partner request a payout and the owner mark it paid from stored rows", async () => {
    const partner = await makeUser();
    const buyer = await makeUser();
    await attributeReferral(buyer.user.id, referralCodeFor(partner.telegramUserId), buyer.telegramUserId);
    const payload = encodeInvoicePayload({ planCode: await activePlanCode(), userId: String(buyer.user.id), nonce: "payout01" });
    await applySuccessfulPayment({
      telegramUserId: buyer.telegramUserId,
      currency: "XTR",
      totalAmount: 1,
      payload,
      chargeId: `payout-${buyer.telegramUserId}`,
    });
    await runMembershipJobs(null);
    const belowMin = await requestPayout({ userId: partner.user.id, telegramUserId: partner.telegramUserId });
    expect(belowMin.ok).toBe(false);
    await sql("update commission_rules set percent = 100, hold_days = 0, is_active = true where plan_code = 'vip_30d'");
    const buyer2 = await makeUser();
    await attributeReferral(buyer2.user.id, referralCodeFor(partner.telegramUserId), buyer2.telegramUserId);
    const payload2 = encodeInvoicePayload({ planCode: await activePlanCode(), userId: String(buyer2.user.id), nonce: "payout02" });
    await applySuccessfulPayment({
      telegramUserId: buyer2.telegramUserId,
      currency: "XTR",
      totalAmount: 1,
      payload: payload2,
      chargeId: `payout2-${buyer2.telegramUserId}`,
    });
    await runMembershipJobs(null);
    const requested = await requestPayout({ userId: partner.user.id, telegramUserId: partner.telegramUserId });
    expect(requested.ok).toBe(true);
    if (!requested.ok) return;
    expect((await decidePayout({ payoutId: requested.payoutId, actorTelegramId: 42, decision: "approved" })).ok).toBe(true);
    expect((await decidePayout({ payoutId: requested.payoutId, actorTelegramId: 42, decision: "paid" })).ok).toBe(true);
    const paid = await sqlOne<{ n: string }>("select count(*)::text as n from commissions where status = 'PAID'");
    expect(Number(paid?.n ?? 0)).toBeGreaterThan(0);
  });
});

describe("owner admin and events", () => {
  it("searches stored members and grants or revokes VIP without inventing users", async () => {
    const buyer = await makeUser(555001, "Amina");
    const found = await searchMembers("Amina");
    expect(found.some((row) => row.telegram_user_id === "555001" || Number(row.telegram_user_id) === 555001)).toBe(true);
    await grantVip({ userId: buyer.user.id, actorTelegramId: 42 });
    expect((await currentMembership(buyer.user.id))?.status).toBe("granted");
    await revokeVip({ userId: buyer.user.id, actorTelegramId: 42 });
    expect((await currentMembership(buyer.user.id))?.status).toBe("revoked");
    await emitEvent({ type: "payment.verified", entity: "payment", entityId: "1", payload: { amount: 1 } });
    const events = await listEvents(5, "payment.");
    expect(events.length).toBeGreaterThan(0);
  });
});

describe("telegram handlers with mocked API", () => {
  it("answers pre-checkout and records a successful Stars payment", async () => {
    const buyer = await makeUser();
    const payload = encodeInvoicePayload({ planCode: await activePlanCode(), userId: String(buyer.user.id), nonce: "hookpay1" });
    const calls: Array<{ method: string; payload: unknown }> = [];
    const bot = new Bot("000000000:TESTTOKENTESTTOKENTESTTOKENTEST", {
      botInfo: {
        id: 1,
        is_bot: true,
        first_name: "Teles",
        username: "telesfxbot",
        can_join_groups: true,
        can_read_all_group_messages: false,
        supports_guest_queries: false,
        supports_inline_queries: false,
        needs_inline_query_location: false,
        can_connect_to_business: false,
        has_main_web_app: false,
        has_topics_enabled: false,
        allows_users_to_create_topics: false,
        has_topic_sidebar: false,
        can_manage_bots: false,
        supports_join_request_queries: false,
      },
    });
    bot.api.config.use((async (_prev: unknown, method: string, payload: unknown) => {
      calls.push({ method, payload });
      if (method === "createChatInviteLink") {
        return { ok: true, result: { invite_link: "https://t.me/+mock", creator: { id: 1, is_bot: true, first_name: "Teles" }, creates_join_request: true, is_primary: false, is_revoked: false } };
      }
      if (method === "sendRichMessage" || method === "sendMessage") {
        return { ok: true, result: { message_id: calls.length, date: 1, chat: { id: buyer.telegramUserId, type: "private", first_name: "Member" } } };
      }
      return { ok: true, result: true };
    }) as never);
    registerMembershipHandlers(bot);

    await bot.handleUpdate({
      update_id: 1,
      pre_checkout_query: {
        id: "pcq1",
        from: { id: buyer.telegramUserId, is_bot: false, first_name: "Member" },
        currency: "XTR",
        total_amount: 1,
        invoice_payload: payload,
      },
    });
    expect(calls.some((call) => call.method === "answerPreCheckoutQuery")).toBe(true);

    await bot.handleUpdate({
      update_id: 2,
      message: {
        message_id: 10,
        date: 1,
        chat: { id: buyer.telegramUserId, type: "private", first_name: "Member" },
        from: { id: buyer.telegramUserId, is_bot: false, first_name: "Member" },
        successful_payment: {
          currency: "XTR",
          total_amount: 1,
          invoice_payload: payload,
          telegram_payment_charge_id: `hook-${buyer.telegramUserId}`,
          provider_payment_charge_id: "prov",
        },
      },
    });
    const membership = await currentMembership(buyer.user.id);
    expect(membershipIsActive(membership)).toBe(true);
    expect(calls.some((call) => call.method === "createChatInviteLink")).toBe(true);
  });
});
