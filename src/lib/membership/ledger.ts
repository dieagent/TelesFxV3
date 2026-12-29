import { emitEvent } from "@/lib/events";
import { sql, sqlOne, withTransaction } from "@/lib/db";
import { asId } from "@/lib/membership/ids";
import {
  billingModeFor,
  commissionConfigured,
  loadCommercialSettings,
  loadPlanByCode,
  planConfigured,
  STARS_CURRENCY,
  STARS_SUBSCRIPTION_PERIOD_SECONDS,
  type CommercialSettings,
  type MembershipPlan,
} from "@/lib/membership/settings";
import { decodeInvoicePayload, encodeInvoicePayload, newNonce } from "@/lib/membership/payload";
import type { TelegramApi } from "@/lib/membership/telegram";

export type MembershipRow = {
  id: string;
  user_id: string;
  plan_id: string | null;
  status: string;
  started_at: string | null;
  expires_at: string | null;
  payment_id: string | null;
  telegram_user_id: string | null;
  telegram_payment_charge_id: string | null;
  invoice_payload: string | null;
  auto_renew: boolean;
  canceled_at: string | null;
  reminder_sent_at: string | null;
  access_state: string | null;
  source: string | null;
  billing_mode: string | null;
};

export type PaymentRow = {
  id: string;
  user_id: string;
  plan_id: string | null;
  provider: string;
  provider_payment_id: string;
  currency: string;
  amount: string;
  status: string;
  telegram_user_id: string | null;
  invoice_payload: string | null;
  is_recurring: boolean;
  is_first_recurring: boolean;
};

async function membershipEvent(membershipId: string | null, userId: string, eventType: string, detail: Record<string, unknown>) {
  await sql(
    `insert into membership_events (membership_id, user_id, event_type, detail)
     values ($1,$2,$3,$4::jsonb)`,
    [membershipId, userId, eventType, JSON.stringify(detail)],
  );
}

export async function currentMembership(userId: string): Promise<MembershipRow | null> {
  return sqlOne<MembershipRow>(
    `select id::text, user_id::text, plan_id::text, status, started_at, expires_at, payment_id::text,
            telegram_user_id::text, telegram_payment_charge_id, invoice_payload, auto_renew, canceled_at,
            reminder_sent_at, access_state, source, billing_mode
     from memberships where user_id = $1`,
    [userId],
  );
}

export function membershipIsActive(row: MembershipRow | null, now = new Date()): boolean {
  if (!row) return false;
  if (!["active", "granted"].includes(row.status)) return false;
  if (!row.expires_at) return true;
  return new Date(row.expires_at).getTime() > now.getTime();
}

export async function telegramIdForUser(userId: string): Promise<number | null> {
  const row = await sqlOne<{ telegram_user_id: string }>(
    "select telegram_user_id::text from telegram_accounts where user_id = $1",
    [userId],
  );
  return row ? Number(row.telegram_user_id) : null;
}

export async function userIdForTelegram(telegramUserId: number): Promise<string | null> {
  const row = await sqlOne<{ user_id: string }>(
    "select user_id::text from telegram_accounts where telegram_user_id = $1",
    [telegramUserId],
  );
  return row?.user_id ?? null;
}

async function ensureCommissionRule(settings: CommercialSettings): Promise<string | null> {
  if (!commissionConfigured(settings)) return null;
  if (settings.commission.id) return settings.commission.id;
  const inserted = await sqlOne<{ id: string }>(
    `insert into commission_rules (version, plan_code, kind, percent, fixed_amount, hold_days, is_active)
     values ($1,$2,$3,$4,$5,$6,true)
     on conflict (version, plan_code) do update set is_active = true
     returning id::text`,
    [
      settings.commission.version ?? 1,
      settings.plan.code,
      settings.commission.kind,
      settings.commission.percent,
      settings.commission.fixedAmount,
      settings.holdDays,
    ],
  );
  return inserted?.id ?? null;
}

function commissionAmount(settings: CommercialSettings, paymentAmount: number): number | null {
  if (settings.commission.kind === "percent" && settings.commission.percent !== null) {
    return Number(((paymentAmount * settings.commission.percent) / 100).toFixed(6));
  }
  if (settings.commission.kind === "fixed" && settings.commission.fixedAmount !== null) {
    return settings.commission.fixedAmount;
  }
  return null;
}

async function accrueCommission(paymentId: string, userId: string, amount: number, currency: string, isRenewal: boolean) {
  const settings = await loadCommercialSettings();
  if (!commissionConfigured(settings)) return null;
  if (isRenewal && !settings.commissionOnRenewals) return null;
  const attribution = await sqlOne<{ partner_id: string }>(
    "select partner_id::text from referral_attributions where referred_user_id = $1",
    [userId],
  );
  if (!attribution) return null;
  const ruleId = await ensureCommissionRule(settings);
  if (!ruleId) return null;
  const value = commissionAmount(settings, amount);
  if (value === null) return null;
  const holdDays = settings.holdDays;
  const initialStatus = holdDays === 0 ? "APPROVED" : "PENDING";
  const row = await sqlOne<{ id: string }>(
    `insert into commissions (partner_id, payment_id, rule_id, amount, currency, status)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (payment_id, partner_id) do nothing
     returning id::text`,
    [attribution.partner_id, paymentId, ruleId, value, currency, initialStatus],
  );
  if (!row) return null;
  await sql(
    `insert into commission_events (commission_id, from_status, to_status, note)
     values ($1,null,$2,$3)`,
    [row.id, initialStatus, `rule ${ruleId} payment ${paymentId}`],
  );
  await emitEvent({
    type: "commission.accrued",
    entity: "commission",
    entityId: row.id,
    payload: { paymentId, partnerId: attribution.partner_id, amount: value, currency, status: initialStatus, renewal: isRenewal },
  });
  if (holdDays === 0) await promotePayable(attribution.partner_id);
  return row.id;
}

export async function promotePayable(partnerId?: string): Promise<number> {
  const settings = await loadCommercialSettings();
  if (settings.minPayoutStars === null) return 0;
  const partners = partnerId
    ? [{ partner_id: partnerId }]
    : await sql<{ partner_id: string }>("select distinct partner_id::text from commissions where status in ('APPROVED','PAYABLE')");
  let promoted = 0;
  for (const partner of partners) {
    const sum = await sqlOne<{ total: string }>(
      `select coalesce(sum(amount),0)::text as total from commissions
       where partner_id = $1 and status in ('APPROVED','PAYABLE')`,
      [partner.partner_id],
    );
    if (Number(sum?.total ?? 0) < settings.minPayoutStars) continue;
    const rows = await sql<{ id: string }>(
      `update commissions set status = 'PAYABLE'
       where partner_id = $1 and status = 'APPROVED'
       returning id::text`,
      [partner.partner_id],
    );
    for (const row of rows) {
      await sql(
        `insert into commission_events (commission_id, from_status, to_status, note)
         values ($1,'APPROVED','PAYABLE','minimum payout reached')`,
        [row.id],
      );
      promoted += 1;
    }
  }
  return promoted;
}

export async function releaseHeldCommissions(now = new Date()): Promise<number> {
  const pending = await sql<{
    id: string;
    partner_id: string;
    created_at: string;
    hold_days: number | null;
  }>(
    `select c.id::text, c.partner_id::text, c.created_at, r.hold_days
     from commissions c
     join commission_rules r on r.id = c.rule_id
     where c.status = 'PENDING'`,
  );
  let released = 0;
  for (const row of pending) {
    const holdDays = row.hold_days ?? 0;
    const readyAt = new Date(row.created_at).getTime() + holdDays * 86_400_000;
    if (readyAt > now.getTime()) continue;
    await sql("update commissions set status = 'APPROVED' where id = $1 and status = 'PENDING'", [row.id]);
    await sql(
      `insert into commission_events (commission_id, from_status, to_status, note)
       values ($1,'PENDING','APPROVED','hold period elapsed')`,
      [row.id],
    );
    await emitEvent({
      type: "commission.approved",
      entity: "commission",
      entityId: row.id,
      payload: { partnerId: row.partner_id, holdDays },
    });
    released += 1;
    await promotePayable(row.partner_id);
  }
  return released;
}

async function reversePaymentCommissions(paymentId: string, reason: string) {
  const rows = await sql<{ id: string; status: string }>(
    `select id::text, status from commissions
     where payment_id = $1 and status <> 'REVERSED'`,
    [paymentId],
  );
  for (const row of rows) {
    await sql("update commissions set status = 'REVERSED' where id = $1", [row.id]);
    await sql(
      `insert into commission_events (commission_id, from_status, to_status, note)
       values ($1,$2,'REVERSED',$3)`,
      [row.id, row.status, reason],
    );
    await emitEvent({
      type: "commission.reversed",
      entity: "commission",
      entityId: row.id,
      payload: { paymentId, reason, from: row.status },
    });
  }
}

export async function buildInvoicePayload(userId: string, planCode: string): Promise<string> {
  return encodeInvoicePayload({ planCode, userId, nonce: newNonce() });
}

async function resolveCheckoutPlan(planCode: string): Promise<MembershipPlan | null> {
  const stored = await loadPlanByCode(planCode);
  if (stored?.isActive && stored.starsPrice !== null && stored.starsPrice > 0) return stored;
  const settings = await loadCommercialSettings();
  return settings.plans.find((plan) => plan.code === planCode && plan.starsPrice !== null) ?? null;
}

export async function validateCheckout(input: {
  telegramUserId: number;
  currency: string;
  totalAmount: number;
  payload: string;
  /** Telegram already took the money: a price or plan change since then must not void it. */
  settled?: boolean;
}): Promise<{ ok: true; plan: MembershipPlan } | { ok: false; error: string }> {
  if (input.currency !== STARS_CURRENCY) return { ok: false, error: "VIP checkout accepts Telegram Stars only." };
  const decoded = decodeInvoicePayload(input.payload);
  if (!decoded) return { ok: false, error: "This invoice payload is not recognised." };
  const plan = (await resolveCheckoutPlan(decoded.planCode)) ?? (input.settled ? await loadPlanByCode(decoded.planCode) : null);
  if (!plan || (plan.starsPrice === null && !input.settled)) {
    return { ok: false, error: "No subscription price is configured yet." };
  }
  if (!input.settled && input.totalAmount !== plan.starsPrice) {
    return { ok: false, error: "The invoice amount does not match the configured plan price." };
  }
  const account = await sqlOne<{ user_id: string; is_blocked: boolean }>(
    `select a.user_id::text, u.is_blocked
     from telegram_accounts a join users u on u.id = a.user_id
     where a.telegram_user_id = $1`,
    [input.telegramUserId],
  );
  if (!account || account.user_id !== decoded.userId) {
    return { ok: false, error: "This invoice does not belong to this account." };
  }
  if (account.is_blocked) return { ok: false, error: "This account cannot purchase membership." };
  return { ok: true, plan };
}

export async function sendVipInvoice(input: {
  api: TelegramApi;
  chatId: number;
  userId: string;
  planCode?: string;
}): Promise<{ mode: "invoice" | "link"; payload: string; link?: string; plan: MembershipPlan }> {
  const settings = await loadCommercialSettings();
  const plan = (input.planCode ? settings.plans.find((item) => item.code === input.planCode) : settings.plan) ?? settings.plan;
  if (!planConfigured(settings) || plan.starsPrice === null) {
    throw new Error("No subscription price is configured yet.");
  }
  const payload = await buildInvoicePayload(input.userId, plan.code);
  const title = plan.name.slice(0, 32);
  const description = `${plan.name} membership`.slice(0, 255);
  const prices = [{ label: title, amount: plan.starsPrice }];
  if (billingModeFor(plan) === "subscription") {
    const link = await input.api.createInvoiceLink({
      title,
      description,
      payload,
      currency: STARS_CURRENCY,
      prices,
      subscriptionPeriod: STARS_SUBSCRIPTION_PERIOD_SECONDS,
    });
    await emitEvent({
      type: "payment.invoice_link_created",
      entity: "user",
      entityId: input.userId,
      payload: { plan: plan.code, amount: plan.starsPrice, billingMode: "subscription" },
    });
    return { mode: "link", payload, link, plan };
  }
  await input.api.sendInvoice({
    chatId: input.chatId,
    title,
    description,
    payload,
    currency: STARS_CURRENCY,
    prices,
    startParameter: `vip_${plan.code}`,
  });
  await emitEvent({
    type: "payment.invoice_sent",
    entity: "user",
    entityId: input.userId,
    payload: { plan: plan.code, amount: plan.starsPrice, billingMode: "one_time" },
  });
  return { mode: "invoice", payload, plan };
}

function expiryFromPayment(input: {
  subscriptionExpirationDate?: number;
  durationDays: number | null;
  previousExpiresAt?: string | null;
}): Date | null {
  if (input.subscriptionExpirationDate) return new Date(input.subscriptionExpirationDate * 1000);
  if (input.durationDays === null) return null;
  const base =
    input.previousExpiresAt && new Date(input.previousExpiresAt).getTime() > Date.now()
      ? new Date(input.previousExpiresAt)
      : new Date();
  return new Date(base.getTime() + input.durationDays * 86_400_000);
}

export async function applySuccessfulPayment(input: {
  telegramUserId: number;
  currency: string;
  totalAmount: number;
  payload: string;
  chargeId: string;
  providerChargeId?: string;
  isRecurring?: boolean;
  isFirstRecurring?: boolean;
  subscriptionExpirationDate?: number;
  api?: TelegramApi | null;
}): Promise<{ paymentId: string; membershipId: string; duplicate: boolean }> {
  const check = await validateCheckout({
    telegramUserId: input.telegramUserId,
    currency: input.currency,
    totalAmount: input.totalAmount,
    payload: input.payload,
    settled: true,
  });
  if (!check.ok) throw new Error(check.error);
  const plan = check.plan;

  return withTransaction(async () => {
    const existing = await sqlOne<PaymentRow>(
      `select id::text, user_id::text, plan_id::text, provider, provider_payment_id, currency, amount::text, status,
              telegram_user_id::text, invoice_payload, is_recurring, is_first_recurring
       from payments where provider = 'telegram_stars' and provider_payment_id = $1`,
      [input.chargeId],
    );
    if (existing) {
      const membership = await currentMembership(existing.user_id);
      return { paymentId: existing.id, membershipId: membership?.id ?? "", duplicate: true };
    }

    const userId = (await userIdForTelegram(input.telegramUserId))!;
    const previous = await currentMembership(userId);
    const expiresAt = expiryFromPayment({
      subscriptionExpirationDate: input.subscriptionExpirationDate,
      durationDays: plan.durationDays,
      previousExpiresAt: previous?.expires_at,
    });
    const payment = await sqlOne<{ id: string }>(
      `insert into payments (
         user_id, plan_id, provider, provider_payment_id, currency, amount, status, verified_at,
         telegram_user_id, invoice_payload, is_recurring, is_first_recurring, subscription_expiration_date
       ) values ($1,$2,'telegram_stars',$3,$4,$5,'verified', now(), $6,$7,$8,$9,$10)
       returning id::text`,
      [
        userId,
        plan.id,
        input.chargeId,
        input.currency,
        input.totalAmount,
        input.telegramUserId,
        input.payload,
        Boolean(input.isRecurring),
        Boolean(input.isFirstRecurring),
        input.subscriptionExpirationDate ? new Date(input.subscriptionExpirationDate * 1000).toISOString() : null,
      ],
    );
    if (!payment) throw new Error("failed to store payment");
    await sql(
      `insert into payment_events (payment_id, event_type, payload) values ($1,'successful_payment',$2::jsonb)`,
      [
        payment.id,
        JSON.stringify({
          chargeId: input.chargeId,
          amount: input.totalAmount,
          recurring: Boolean(input.isRecurring),
          firstRecurring: Boolean(input.isFirstRecurring),
        }),
      ],
    );

    const membership = await sqlOne<{ id: string }>(
      `insert into memberships (
         user_id, plan_id, status, started_at, expires_at, payment_id, telegram_user_id,
         telegram_payment_charge_id, invoice_payload, auto_renew, access_state, source, billing_mode, updated_at
       ) values ($1,$2,'active', now(), $3, $4, $5, $6, $7, true, 'pending_invite', 'stars_payment', $8, now())
       on conflict (user_id) do update set
         plan_id = excluded.plan_id,
         status = 'active',
         started_at = coalesce(memberships.started_at, now()),
         expires_at = excluded.expires_at,
         payment_id = excluded.payment_id,
         telegram_user_id = excluded.telegram_user_id,
         telegram_payment_charge_id = coalesce(memberships.telegram_payment_charge_id, excluded.telegram_payment_charge_id),
         invoice_payload = excluded.invoice_payload,
         auto_renew = true,
         canceled_at = null,
         reminder_sent_at = null,
         reminder_3d_sent_at = null,
         reminder_1d_sent_at = null,
         expiry_notice_sent_at = null,
         channel_removed_at = null,
         access_state = 'pending_invite',
         source = 'stars_payment',
         billing_mode = excluded.billing_mode,
         updated_at = now()
       returning id::text`,
      [
        userId,
        plan.id,
        expiresAt ? expiresAt.toISOString() : null,
        payment.id,
        input.telegramUserId,
        input.chargeId,
        input.payload,
        billingModeFor(plan),
      ],
    );
    if (!membership) throw new Error("failed to store membership");
    await sql("update payments set membership_id = $2 where id = $1", [payment.id, membership.id]);
    await membershipEvent(membership.id, userId, input.isRecurring && !input.isFirstRecurring ? "renewed" : "activated", {
      paymentId: payment.id,
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
    });
    await emitEvent({
      type: input.isRecurring && !input.isFirstRecurring ? "payment.renewed" : "payment.verified",
      actorTelegramId: input.telegramUserId,
      entity: "payment",
      entityId: payment.id,
      payload: {
        amount: input.totalAmount,
        currency: input.currency,
        membershipId: membership.id,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
      },
    });
    await accrueCommission(
      payment.id,
      userId,
      input.totalAmount,
      input.currency,
      Boolean(input.isRecurring && !input.isFirstRecurring),
    );
    return { paymentId: payment.id, membershipId: membership.id, duplicate: false };
  });
}

export async function applyRefund(input: {
  chargeId: string;
  telegramUserId?: number;
  api?: TelegramApi | null;
  actorTelegramId?: number;
  callTelegram?: boolean;
}): Promise<{ refunded: boolean; paymentId: string | null }> {
  const payment = await sqlOne<PaymentRow>(
    `select id::text, user_id::text, plan_id::text, provider, provider_payment_id, currency, amount::text, status,
            telegram_user_id::text, invoice_payload, is_recurring, is_first_recurring
     from payments where provider = 'telegram_stars' and provider_payment_id = $1`,
    [input.chargeId],
  );
  if (!payment) return { refunded: false, paymentId: null };
  if (payment.status === "refunded") return { refunded: true, paymentId: payment.id };

  if (input.callTelegram && input.api) {
    const telegramUserId = input.telegramUserId ?? Number(payment.telegram_user_id);
    await input.api.refundStarPayment(telegramUserId, input.chargeId);
  }

  await withTransaction(async () => {
    await sql("update payments set status = 'refunded', refunded_at = now() where id = $1", [payment.id]);
    await sql(
      `insert into payment_events (payment_id, event_type, payload) values ($1,'refunded',$2::jsonb)`,
      [payment.id, JSON.stringify({ chargeId: input.chargeId })],
    );
    const membership = await currentMembership(payment.user_id);
    if (membership && asId(membership.payment_id) === payment.id) {
      await sql(
        `update memberships set status = 'refunded', access_state = 'revoked', auto_renew = false, updated_at = now()
         where id = $1`,
        [membership.id],
      );
      await membershipEvent(membership.id, payment.user_id, "refunded", { paymentId: payment.id });
    }
    await reversePaymentCommissions(payment.id, "payment refunded");
    await emitEvent({
      type: "payment.refunded",
      actorTelegramId: input.actorTelegramId ?? input.telegramUserId ?? null,
      entity: "payment",
      entityId: payment.id,
      payload: { chargeId: input.chargeId, userId: payment.user_id },
    });
  });
  const after = await currentMembership(payment.user_id);
  const refundedUser = Number(payment.telegram_user_id);
  if (input.api && after?.status === "refunded" && refundedUser) {
    // The refund stands even if the bot lacks the right to remove the member.
    const { removeVipAccess } = await import("@/lib/membership/vip");
    await removeVipAccess({ api: input.api, telegramUserId: refundedUser }).catch(() => undefined);
  }
  return { refunded: true, paymentId: payment.id };
}

export async function applySubscriptionUpdate(input: {
  telegramUserId: number;
  payload: string;
  state: "canceled" | "active" | "failed";
}): Promise<MembershipRow | null> {
  const userId = await userIdForTelegram(input.telegramUserId);
  if (!userId) return null;
  const membership = await currentMembership(userId);
  if (!membership) return null;
  if (membership.invoice_payload && membership.invoice_payload !== input.payload) {
    const decoded = decodeInvoicePayload(input.payload);
    if (!decoded || decoded.userId !== userId) return membership;
  }
  if (input.state === "canceled") {
    await sql(
      `update memberships set auto_renew = false, canceled_at = now(), updated_at = now() where id = $1`,
      [membership.id],
    );
    await membershipEvent(membership.id, userId, "subscription_canceled", { payload: input.payload });
    await emitEvent({
      type: "subscription.canceled",
      actorTelegramId: input.telegramUserId,
      entity: "membership",
      entityId: membership.id,
      payload: { payload: input.payload },
    });
  } else if (input.state === "active") {
    await sql(
      `update memberships set auto_renew = true, canceled_at = null, updated_at = now() where id = $1`,
      [membership.id],
    );
    await membershipEvent(membership.id, userId, "subscription_resumed", { payload: input.payload });
    await emitEvent({
      type: "subscription.active",
      actorTelegramId: input.telegramUserId,
      entity: "membership",
      entityId: membership.id,
      payload: { payload: input.payload },
    });
  } else {
    await sql(`update memberships set access_state = 'renewal_failed', updated_at = now() where id = $1`, [membership.id]);
    await membershipEvent(membership.id, userId, "subscription_failed", { payload: input.payload });
    await emitEvent({
      type: "subscription.failed",
      actorTelegramId: input.telegramUserId,
      entity: "membership",
      entityId: membership.id,
      payload: { payload: input.payload },
    });
  }
  return currentMembership(userId);
}

export async function setAutoRenew(input: {
  userId: string;
  telegramUserId: number;
  canceled: boolean;
  api: TelegramApi;
}): Promise<MembershipRow | null> {
  const membership = await currentMembership(input.userId);
  if (!membership?.telegram_payment_charge_id) return membership;
  await input.api.editUserStarSubscription(input.telegramUserId, membership.telegram_payment_charge_id, input.canceled);
  return applySubscriptionUpdate({
    telegramUserId: input.telegramUserId,
    payload: membership.invoice_payload ?? "",
    state: input.canceled ? "canceled" : "active",
  });
}

export async function grantVip(input: {
  userId: string;
  actorTelegramId: number;
  durationDays?: number | null;
}): Promise<MembershipRow> {
  const telegramUserId = await telegramIdForUser(input.userId);
  const settings = await loadCommercialSettings();
  const duration = input.durationDays ?? settings.plan.durationDays;
  const expiresAt = duration ? new Date(Date.now() + duration * 86_400_000).toISOString() : null;
  const membership = await sqlOne<{ id: string }>(
    `insert into memberships (
       user_id, plan_id, status, started_at, expires_at, telegram_user_id, auto_renew, access_state, source, billing_mode, updated_at
     ) values ($1,$2,'granted', now(), $3, $4, false, 'pending_invite', 'owner_grant', 'grant', now())
     on conflict (user_id) do update set
       status = 'granted',
       expires_at = excluded.expires_at,
       telegram_user_id = excluded.telegram_user_id,
       auto_renew = false,
       access_state = 'pending_invite',
       source = 'owner_grant',
       billing_mode = 'grant',
       reminder_sent_at = null,
         reminder_3d_sent_at = null,
         reminder_1d_sent_at = null,
         expiry_notice_sent_at = null,
         channel_removed_at = null,
       updated_at = now()
     returning id::text`,
    [input.userId, settings.plan.id, expiresAt, telegramUserId],
  );
  if (!membership) throw new Error("failed to grant VIP");
  await membershipEvent(membership.id, input.userId, "granted", { actor: input.actorTelegramId, expiresAt });
  await sql("insert into audit_logs (actor_telegram_id, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5::jsonb)", [
    input.actorTelegramId,
    "grant_vip",
    "membership",
    membership.id,
    JSON.stringify({ userId: input.userId, expiresAt }),
  ]);
  await emitEvent({
    type: "membership.granted",
    actorTelegramId: input.actorTelegramId,
    entity: "membership",
    entityId: membership.id,
    payload: { userId: input.userId, expiresAt },
  });
  const row = await currentMembership(input.userId);
  if (!row) throw new Error("granted membership missing");
  return row;
}

export async function revokeVip(input: { userId: string; actorTelegramId: number; api?: TelegramApi | null }): Promise<void> {
  const membership = await currentMembership(input.userId);
  if (!membership) return;
  await sql(
    `update memberships set status = 'revoked', access_state = 'revoked', auto_renew = false, updated_at = now() where id = $1`,
    [membership.id],
  );
  await membershipEvent(membership.id, input.userId, "revoked", { actor: input.actorTelegramId });
  await sql("insert into audit_logs (actor_telegram_id, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5::jsonb)", [
    input.actorTelegramId,
    "revoke_vip",
    "membership",
    membership.id,
    JSON.stringify({ userId: input.userId }),
  ]);
  await emitEvent({
    type: "membership.revoked",
    actorTelegramId: input.actorTelegramId,
    entity: "membership",
    entityId: membership.id,
    payload: { userId: input.userId },
  });
}
