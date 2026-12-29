import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Bot } from "grammy";
import { sql, sqlOne } from "@/lib/db";
import { upsertTelegramUser } from "@/lib/users";
import { grantVip } from "@/lib/membership/ledger";
import { createMockTelegram } from "@/lib/membership/telegram";
import { issueVipInvite, removeVipAccess } from "@/lib/membership/vip";
import { expireMemberships, sendExpiryReminders } from "@/lib/membership/jobs";
import {
  confirmVipChannel,
  declineVipChannel,
  handleBotChannelMembership,
  loadVipChannelSnapshot,
  missingRightsText,
  rightsFromMember,
} from "@/lib/membership/channel";

function fakeBot(): Bot {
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
  bot.api.config.use(async (_prev, method, payload) => {
    if (method === "getMe") return { ok: true, result: bot.botInfo } as never;
    if (method === "sendRichMessage" || method === "sendMessage") {
      return { ok: true, result: { message_id: 50, chat: { id: Number((payload as { chat_id?: number }).chat_id ?? 42), type: "private" }, date: 1 } } as never;
    }
    return { ok: true, result: true } as never;
  });
  return bot;
}

beforeEach(async () => {
  process.env.OWNER_TELEGRAM_IDS = "42";
  process.env.SIGNAL_CHANNEL_ID = "-100400500";
  process.env.VIP_CHANNEL_ID = "";
  await sql("delete from system_settings where key in ('vip_channel_id','vip_channel_title')");
  await sql("delete from vip_channel_bindings");
  await sql(
    `insert into system_settings (key, value, updated_at) values ('signal_channel_id', '"-100400500"'::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
  );
});

afterEach(async () => {
  await sql("delete from vip_channel_bindings");
});

describe("vip channel automation", () => {
  it("names the missing invite and ban rights", () => {
    const rights = rightsFromMember({ status: "administrator", can_invite_users: false, can_restrict_members: true });
    expect(missingRightsText(rights)).toContain("Invite users");
    expect(missingRightsText(rights)).not.toContain("Ban users");
  });

  it("asks the owner to confirm a private channel and saves it only after yes", async () => {
    const bot = fakeBot();
    const api = {
      getChatMember: async () => ({ status: "administrator", can_invite_users: true, can_restrict_members: true }),
      getChatMemberCount: async () => 2,
    };
    const first = await handleBotChannelMembership({
      bot,
      api,
      botId: 1,
      chatId: -100777001,
      chatType: "channel",
      title: "Teles VIP",
      newStatus: "administrator",
    });
    expect(first).toBe("vip_prompt");
    const pending = await sqlOne<{ status: string }>("select status from vip_channel_bindings where chat_id = $1", [-100777001]);
    expect(pending?.status).toBe("pending");
    const again = await handleBotChannelMembership({
      bot,
      api,
      botId: 1,
      chatId: -100777001,
      chatType: "channel",
      title: "Teles VIP",
      newStatus: "administrator",
    });
    expect(again).toBe("vip_prompt");
    expect(await confirmVipChannel({ bot, api, botId: 1, chatId: -100777001, actorTelegramId: 42 })).toBe("saved");
    const saved = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'vip_channel_id'");
    expect(String(saved?.value)).toContain("-100777001");
    const snap = await loadVipChannelSnapshot(api, 1);
    expect(snap.rightsOk).toBe(true);
    expect(snap.title).toBe("Teles VIP");
  });

  it("tells the owner which right to enable and does not save the channel", async () => {
    const bot = fakeBot();
    const api = {
      getChatMember: async () => ({ status: "administrator", can_invite_users: true, can_restrict_members: false }),
    };
    const result = await handleBotChannelMembership({
      bot,
      api,
      botId: 1,
      chatId: -100777002,
      chatType: "channel",
      title: "Needs ban",
      newStatus: "administrator",
    });
    expect(result).toBe("vip_rights");
    const saved = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'vip_channel_id'");
    expect(saved).toBeNull();
  });

  it("does not treat the signal channel as a VIP candidate", async () => {
    const bot = fakeBot();
    const result = await handleBotChannelMembership({
      bot,
      api: { getChatMember: async () => ({ status: "administrator", can_invite_users: true, can_restrict_members: true }) },
      botId: 1,
      chatId: -100400500,
      chatType: "channel",
      title: "Signals",
      newStatus: "administrator",
    });
    expect(result).toBe("signal");
  });

  it("declines a candidate without saving it", async () => {
    const bot = fakeBot();
    await handleBotChannelMembership({
      bot,
      api: { getChatMember: async () => ({ status: "administrator", can_invite_users: true, can_restrict_members: true }) },
      botId: 1,
      chatId: -100777003,
      chatType: "channel",
      title: "Skip me",
      newStatus: "administrator",
    });
    await declineVipChannel({ bot, chatId: -100777003, actorTelegramId: 42 });
    const row = await sqlOne<{ status: string }>("select status from vip_channel_bindings where chat_id = $1", [-100777003]);
    expect(row?.status).toBe("declined");
  });

  it("issues a single-use invite and reuses it on retry", async () => {
    process.env.VIP_CHANNEL_ID = "-100111";
    const user = await upsertTelegramUser({ telegramUserId: 88001, firstName: "Vip" });
    await grantVip({ userId: user.id, actorTelegramId: 42 });
    const api = createMockTelegram();
    const first = await issueVipInvite({ api, userId: user.id });
    const second = await issueVipInvite({ api, userId: user.id });
    expect(first.link).toBeTruthy();
    expect(second.link).toBe(first.link);
    expect(api.calls.filter((call) => call.method === "createChatInviteLink")).toHaveLength(1);
    expect(api.calls[0]?.args).toMatchObject({ memberLimit: 1 });
  });

  it("sends 3-day and 1-day reminders once, then expires with a renew notice and kick", async () => {
    process.env.VIP_CHANNEL_ID = "-100111";
    const user = await upsertTelegramUser({ telegramUserId: 88002, firstName: "Soon" });
    await grantVip({ userId: user.id, actorTelegramId: 42, durationDays: 2 });
    const api = createMockTelegram();
    const first = await sendExpiryReminders(api);
    const second = await sendExpiryReminders(api);
    expect(first).toBeGreaterThan(0);
    expect(second).toBe(0);
    await sql("update memberships set expires_at = now() - interval '1 minute' where user_id = $1", [user.id]);
    const expired = await expireMemberships(api);
    expect(expired).toBeGreaterThan(0);
    expect(api.calls.some((call) => call.method === "banChatMember")).toBe(true);
    expect(api.calls.some((call) => call.method === "unbanChatMember")).toBe(true);
    const retry = await expireMemberships(api);
    expect(retry).toBe(0);
    await removeVipAccess({ api, telegramUserId: 88002 });
  });

  it("reminds and removes again after a member renews and lapses a second time", async () => {
    await sql("insert into system_settings (key, value, updated_at) values ('vip_channel_id', '\"-100777\"'::jsonb, now()) on conflict (key) do update set value = excluded.value");
    const user = await upsertTelegramUser({ telegramUserId: 880011, firstName: "Renewer" });
    const api = createMockTelegram();
    const lapse = async () => {
      await sql("update memberships set expires_at = now() - interval '1 minute' where user_id = $1", [user.id]);
      await sql("update vip_channel_events set created_at = now() - interval '10 days' where telegram_user_id = 880011");
      await expireMemberships(api);
    };
    await grantVip({ userId: user.id, actorTelegramId: 42 });
    await lapse();
    await grantVip({ userId: user.id, actorTelegramId: 42 });
    const row = await sqlOne<{ channel_removed_at: string | null; expiry_notice_sent_at: string | null }>(
      "select channel_removed_at, expiry_notice_sent_at from memberships where user_id = $1", [user.id]);
    expect(row).toEqual({ channel_removed_at: null, expiry_notice_sent_at: null });
    await lapse();
    expect(api.calls.filter((call) => call.method === "banChatMember")).toHaveLength(2);
  });
});
