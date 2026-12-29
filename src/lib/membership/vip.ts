import { emitEvent } from "@/lib/events";
import { sql, sqlOne } from "@/lib/db";
import { currentMembership, membershipIsActive, telegramIdForUser, userIdForTelegram } from "@/lib/membership/ledger";
import { loadCommercialSettings, planConfigured, STARS_SUBSCRIPTION_PERIOD_SECONDS } from "@/lib/membership/settings";
import type { TelegramApi } from "@/lib/membership/telegram";

async function recordChannelEvent(input: {
  telegramUserId: number;
  chatId?: number | string | null;
  eventType: string;
  inviteLink?: string | null;
  evidence?: Record<string, unknown>;
}) {
  await sql(
    `insert into vip_channel_events (telegram_user_id, chat_id, event_type, invite_link, evidence)
     values ($1,$2,$3,$4,$5::jsonb)`,
    [
      input.telegramUserId,
      input.chatId === undefined || input.chatId === null || input.chatId === "" ? null : Number(input.chatId),
      input.eventType,
      input.inviteLink ?? null,
      JSON.stringify(input.evidence ?? {}),
    ],
  );
}

export async function issueVipInvite(input: {
  api: TelegramApi;
  userId: string;
}): Promise<{ link: string | null; reason?: string }> {
  const settings = await loadCommercialSettings();
  if (!settings.vipChannelId) return { link: null, reason: "VIP_CHANNEL_ID is not configured" };
  const membership = await currentMembership(input.userId);
  if (!membershipIsActive(membership)) return { link: null, reason: "membership is not active" };
  const telegramUserId = membership?.telegram_user_id
    ? Number(membership.telegram_user_id)
    : await telegramIdForUser(input.userId);

  const existing = await sqlOne<{ invite_link: string; expires_at: string | null }>(
    `select invite_link, expires_at from telegram_invite_links
     where user_id = $1 and revoked_at is null
     order by id desc limit 1`,
    [input.userId],
  );
  if (existing?.invite_link && (!existing.expires_at || new Date(existing.expires_at).getTime() > Date.now() + 60_000)) {
    return { link: existing.invite_link };
  }

  if (settings.vipAccessMode === "channel_subscription") {
    if (!planConfigured(settings) || settings.plan.starsPrice === null) {
      return { link: null, reason: "channel subscription price is not configured" };
    }
    const created = await input.api.createChatSubscriptionInviteLink({
      chatId: settings.vipChannelId,
      name: `vip-sub-${input.userId}`.slice(0, 32),
      subscriptionPeriod: STARS_SUBSCRIPTION_PERIOD_SECONDS,
      subscriptionPrice: settings.plan.starsPrice,
    });
    await sql(
      `insert into telegram_invite_links (invite_link, chat_id, user_id, telegram_user_id, kind)
       values ($1,$2,$3,$4,'channel_subscription')
       on conflict (invite_link) do nothing`,
      [created.invite_link, Number(settings.vipChannelId) || null, input.userId, telegramUserId],
    );
    await sql("update memberships set access_state = 'invite_issued', updated_at = now() where user_id = $1", [input.userId]);
    await emitEvent({
      type: "vip.invite_issued",
      actorTelegramId: telegramUserId,
      entity: "user",
      entityId: input.userId,
      payload: { kind: "channel_subscription", link: created.invite_link },
    });
    return { link: created.invite_link };
  }

  const hoursRow = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'vip_invite_hours'");
  const hours = typeof hoursRow?.value === "number" ? hoursRow.value : Number(hoursRow?.value ?? 24);
  const expireDate = Math.floor(Date.now() / 1000) + Math.max(1, Number.isFinite(hours) ? hours : 24) * 3_600;
  const accessMode = settings.vipAccessMode === "bot_invoice" ? "single_use" : "join_request";
  const created = await input.api.createChatInviteLink({
    chatId: settings.vipChannelId,
    name: `vip-${input.userId}`.slice(0, 32),
    expireDate,
    memberLimit: accessMode === "single_use" ? 1 : undefined,
    createsJoinRequest: accessMode !== "single_use",
  });
  await sql(
    `insert into telegram_invite_links (invite_link, chat_id, user_id, telegram_user_id, kind, expires_at)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (invite_link) do nothing`,
    [
      created.invite_link,
      Number(settings.vipChannelId) || null,
      input.userId,
      telegramUserId,
      accessMode === "single_use" ? "single_use" : "join_request",
      new Date(expireDate * 1000).toISOString(),
    ],
  );
  await sql("update memberships set access_state = 'invite_issued', updated_at = now() where user_id = $1", [input.userId]);
  await emitEvent({
    type: "vip.invite_issued",
    actorTelegramId: telegramUserId,
    entity: "user",
    entityId: input.userId,
    payload: { kind: accessMode === "single_use" ? "single_use" : "join_request", link: created.invite_link },
  });
  return { link: created.invite_link };
}

export async function handleJoinRequest(input: {
  api: TelegramApi;
  chatId: number | string;
  telegramUserId: number;
  inviteLink?: string | null;
}): Promise<"approved" | "declined"> {
  const settings = await loadCommercialSettings();
  if (settings.vipChannelId && String(input.chatId) !== String(settings.vipChannelId)) {
    return "declined";
  }
  const userId = await userIdForTelegram(input.telegramUserId);
  const membership = userId ? await currentMembership(userId) : null;
  const active = membershipIsActive(membership);
  await recordChannelEvent({
    telegramUserId: input.telegramUserId,
    chatId: input.chatId,
    eventType: "join_request",
    inviteLink: input.inviteLink,
    evidence: { active },
  });
  if (active) {
    await input.api.approveChatJoinRequest(input.chatId, input.telegramUserId);
    if (userId) {
      await sql("update memberships set access_state = 'in_channel', updated_at = now() where user_id = $1", [userId]);
    }
    await recordChannelEvent({
      telegramUserId: input.telegramUserId,
      chatId: input.chatId,
      eventType: "approved",
      inviteLink: input.inviteLink,
    });
    await emitEvent({
      type: "vip.join_approved",
      actorTelegramId: input.telegramUserId,
      entity: "user",
      entityId: userId,
      payload: { chatId: input.chatId },
    });
    return "approved";
  }
  await input.api.declineChatJoinRequest(input.chatId, input.telegramUserId);
  await recordChannelEvent({
    telegramUserId: input.telegramUserId,
    chatId: input.chatId,
    eventType: "declined",
    inviteLink: input.inviteLink,
  });
  await emitEvent({
    type: "vip.join_declined",
    actorTelegramId: input.telegramUserId,
    entity: "user",
    entityId: userId,
    payload: { chatId: input.chatId },
  });
  return "declined";
}

export async function handleChatMemberUpdate(input: {
  chatId: number | string;
  telegramUserId: number;
  oldStatus: string;
  newStatus: string;
  inviteLink?: string | null;
}): Promise<void> {
  const joined = ["member", "administrator", "creator", "restricted"].includes(input.newStatus);
  const left = ["left", "kicked"].includes(input.newStatus);
  await recordChannelEvent({
    telegramUserId: input.telegramUserId,
    chatId: input.chatId,
    eventType: joined ? "joined" : left ? "left" : "status",
    inviteLink: input.inviteLink,
    evidence: { oldStatus: input.oldStatus, newStatus: input.newStatus },
  });
  const userId = await userIdForTelegram(input.telegramUserId);
  if (userId && joined) {
    await sql("update memberships set access_state = 'in_channel', updated_at = now() where user_id = $1", [userId]);
  }
  if (userId && left) {
    await sql(
      `update memberships set access_state = case when status in ('active','granted') then 'left_channel' else access_state end, updated_at = now()
       where user_id = $1`,
      [userId],
    );
  }
  await emitEvent({
    type: joined ? "vip.joined" : left ? "vip.left" : "vip.member_update",
    actorTelegramId: input.telegramUserId,
    entity: "user",
    entityId: userId,
    payload: { chatId: input.chatId, oldStatus: input.oldStatus, newStatus: input.newStatus, inviteLink: input.inviteLink ?? null },
  });
}

export async function removeVipAccess(input: {
  api: TelegramApi;
  telegramUserId: number;
}): Promise<boolean> {
  const settings = await loadCommercialSettings();
  if (!settings.vipChannelId) return false;
  const already = await sqlOne<{ id: string }>(
    `select id::text from vip_channel_events
     where telegram_user_id = $1 and event_type = 'removed' and created_at > now() - interval '2 days'
     order by id desc limit 1`,
    [input.telegramUserId],
  );
  try {
    await input.api.banChatMember(settings.vipChannelId, input.telegramUserId);
    await input.api.unbanChatMember(settings.vipChannelId, input.telegramUserId, true);
  } catch (error) {
    if (!already) throw error;
  }
  if (!already) {
    await recordChannelEvent({
      telegramUserId: input.telegramUserId,
      chatId: settings.vipChannelId,
      eventType: "removed",
    });
  }
  await sql(
    `update telegram_invite_links set revoked_at = coalesce(revoked_at, now())
     where telegram_user_id = $1 and revoked_at is null`,
    [input.telegramUserId],
  );
  return true;
}

export async function latestInviteForUser(userId: string): Promise<string | null> {
  const row = await sqlOne<{ invite_link: string }>(
    `select invite_link from telegram_invite_links
     where user_id = $1 and revoked_at is null
     order by id desc limit 1`,
    [userId],
  );
  return row?.invite_link ?? null;
}
