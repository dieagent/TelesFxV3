import type { Bot } from "grammy";
import { env } from "@/lib/config";
import { sql, sqlOne } from "@/lib/db";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { refreshOwnerIds, storedChatId } from "@/lib/owner-ids";
import { sendRichDesk } from "@/copy/sendRich";
import { formatDeskTime } from "@/lib/time/display";
import { loadCommercialSettings } from "@/lib/membership/settings";
import type { CopyButton } from "@/lib/copy/types";

export type ChannelRights = {
  status: string;
  canInviteUsers: boolean;
  canRestrictMembers: boolean;
  isAdmin: boolean;
};

export type ChannelApi = {
  getChatMember: (chatId: number | string, userId: number) => Promise<Record<string, unknown>>;
  getChatMemberCount?: (chatId: number | string) => Promise<number>;
  getChat?: (chatId: number | string) => Promise<{ title?: string; type?: string }>;
};

export type VipChannelSnapshot = {
  chatId: string;
  title: string;
  inviteRight: string;
  banRight: string;
  memberCount: string;
  activeVips: string;
  expiringSoon: string;
  missingRights: string;
  rightsOk: boolean;
};

function asBool(value: unknown): boolean {
  return value === true;
}

export function rightsFromMember(member: Record<string, unknown> | null | undefined): ChannelRights {
  const status = typeof member?.status === "string" ? member.status : "left";
  const isAdmin = status === "administrator" || status === "creator";
  return {
    status,
    isAdmin,
    canInviteUsers: status === "creator" || asBool(member?.can_invite_users),
    canRestrictMembers: status === "creator" || asBool(member?.can_restrict_members),
  };
}

export function missingRightsText(rights: ChannelRights): string {
  const missing: string[] = [];
  if (!rights.isAdmin) missing.push("Promote the bot to admin");
  if (!rights.canInviteUsers) missing.push("Invite users");
  if (!rights.canRestrictMembers) missing.push("Ban users");
  return missing.length ? missing.join(", ") : "none";
}

export function rightLabel(on: boolean): string {
  return on ? "on" : "off";
}

async function settingString(key: string): Promise<string> {
  const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = $1", [key]);
  if (typeof row?.value === "string" && row.value.trim()) return row.value.trim();
  if (typeof row?.value === "number") return String(row.value);
  return "";
}

export async function storedVipChannelId(): Promise<string> {
  const fromSettings = await settingString("vip_channel_id");
  if (fromSettings) return fromSettings;
  const nested = await loadCommercialSettings();
  return nested.vipChannelId || env("VIP_CHANNEL_ID") || "";
}

/** Null when there is no VIP channel or Telegram gives no answer. */
export async function isInVipChannel(api: Pick<Bot["api"], "getChatMember">, telegramUserId: number): Promise<boolean | null> {
  const chatId = Number(await storedVipChannelId());
  if (!Number.isSafeInteger(chatId) || chatId >= 0) return null;
  const member = await api.getChatMember(chatId, telegramUserId).catch(() => null);
  if (!member) return null;
  return ["creator", "administrator", "member"].includes(member.status) || (member.status === "restricted" && member.is_member);
}

/** Channels the bot was added to that the owner has not confirmed yet, newest first. */
export async function vipCandidates(): Promise<Array<{ chatId: string; title: string }>> {
  const rows = await sql<{ chat_id: string; title: string | null }>(
    "select chat_id::text, title from vip_channel_bindings where status in ('pending','rights_missing') order by updated_at desc limit 3");
  return rows.map((row) => ({ chatId: row.chat_id, title: row.title?.trim() || "Channel without a name" }));
}

export async function saveVipChannelId(chatId: string, title?: string | null): Promise<void> {
  await sql(
    `insert into system_settings (key, value, updated_at) values ('vip_channel_id', $1::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [JSON.stringify(chatId)],
  );
  if (title) {
    await sql(
      `insert into system_settings (key, value, updated_at) values ('vip_channel_title', $1::jsonb, now())
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [JSON.stringify(title)],
    );
  }
}

async function upsertBinding(input: {
  chatId: number;
  title?: string | null;
  status: string;
  rights: ChannelRights;
  memberCount?: number | null;
  promptMessageId?: number | null;
}): Promise<void> {
  await sql(
    `insert into vip_channel_bindings (
       chat_id, title, status, can_invite_users, can_restrict_members, member_count, prompt_message_id, last_checked_at, updated_at
     ) values ($1,$2,$3,$4,$5,$6,$7, now(), now())
     on conflict (chat_id) do update set
       title = coalesce(excluded.title, vip_channel_bindings.title),
       status = excluded.status,
       can_invite_users = excluded.can_invite_users,
       can_restrict_members = excluded.can_restrict_members,
       member_count = coalesce(excluded.member_count, vip_channel_bindings.member_count),
       prompt_message_id = coalesce(excluded.prompt_message_id, vip_channel_bindings.prompt_message_id),
       last_checked_at = now(),
       updated_at = now()`,
    [
      input.chatId,
      input.title ?? null,
      input.status,
      input.rights.canInviteUsers,
      input.rights.canRestrictMembers,
      input.memberCount ?? null,
      input.promptMessageId ?? null,
    ],
  );
}

export async function inspectChannelRights(api: ChannelApi, chatId: number | string, botId: number): Promise<ChannelRights> {
  try {
    const member = await api.getChatMember(chatId, botId);
    return rightsFromMember(member);
  } catch {
    return { status: "left", isAdmin: false, canInviteUsers: false, canRestrictMembers: false };
  }
}

async function notifyOwners(bot: Bot, situation: string, values: Record<string, string>, buttons: CopyButton[][]): Promise<void> {
  const owners = await refreshOwnerIds();
  for (const owner of owners) {
    try {
      await sendRichDesk(bot, owner, { situation, chatId: owner, values, buttons });
    } catch {
      // Owner DM can fail if the owner has not opened the bot.
    }
  }
}

function confirmButtons(chatId: number): CopyButton[][] {
  return [
    [
      { text: "Yes, save as VIP", callback_data: `vipch:yes:${chatId}`, style: "success" },
      { text: "No, skip", callback_data: `vipch:no:${chatId}`, style: "danger" },
    ],
    [
      { text: "Back", callback_data: "nav:back" },
      { text: "Home", callback_data: "nav:home" },
    ],
  ];
}

function rightsButtons(): CopyButton[][] {
  return [
    [{ text: "Resync rights", callback_data: "op:set:vip:rs", style: "primary" }],
    [
      { text: "Back", callback_data: "nav:back" },
      { text: "Home", callback_data: "nav:home" },
    ],
  ];
}

function navButtons(): CopyButton[][] {
  return [[{ text: "Back", callback_data: "nav:back" }, { text: "Home", callback_data: "nav:home" }]];
}

export async function handleBotChannelMembership(input: {
  bot: Bot;
  api: ChannelApi;
  botId: number;
  chatId: number;
  chatType: string;
  title?: string | null;
  newStatus: string;
}): Promise<"signal" | "vip_prompt" | "vip_rights" | "ignored" | "resync"> {
  if (input.chatType !== "channel") return "ignored";
  if (input.newStatus !== "administrator" && input.newStatus !== "member" && input.newStatus !== "creator") {
    return "ignored";
  }

  const signalId = (await storedChatId("signal_channel_id")) || env("SIGNAL_CHANNEL_ID");
  const vipId = await storedVipChannelId();
  const chatKey = String(input.chatId);

  if (signalId && chatKey === String(signalId)) return "signal";
  if (!signalId) {
    const { rememberChatId } = await import("@/lib/owner-ids");
    await rememberChatId("signal_channel_id", chatKey);
    return "signal";
  }

  const rights = await inspectChannelRights(input.api, input.chatId, input.botId);
  let memberCount: number | null = null;
  try {
    memberCount = input.api.getChatMemberCount ? await input.api.getChatMemberCount(input.chatId) : null;
  } catch {
    memberCount = null;
  }
  const title = input.title?.trim() || (await settingString("vip_channel_title")) || "VIP channel";
  const values = {
    channel_title: title,
    invite_right: rightLabel(rights.canInviteUsers),
    ban_right: rightLabel(rights.canRestrictMembers),
    missing_rights: missingRightsText(rights),
    ist_time: formatDeskTime(new Date()),
  };

  if (vipId && chatKey === String(vipId)) {
    await upsertBinding({
      chatId: input.chatId,
      title,
      status: rights.canInviteUsers && rights.canRestrictMembers ? "confirmed" : "rights_missing",
      rights,
      memberCount,
    });
    if (!rights.canInviteUsers || !rights.canRestrictMembers) {
      await notifyOwners(input.bot, "vip.channel.rights", values, rightsButtons());
      await enqueueOwnerLog("members", `VIP channel ${title} is missing rights: ${missingRightsText(rights)}`);
      return "vip_rights";
    }
    return "resync";
  }

  if (!rights.isAdmin || !rights.canInviteUsers || !rights.canRestrictMembers) {
    await upsertBinding({ chatId: input.chatId, title, status: "rights_missing", rights, memberCount });
    await notifyOwners(input.bot, "vip.channel.rights", values, rightsButtons());
    await enqueueOwnerLog("members", `Channel ${title} (${chatKey}) needs VIP rights: ${missingRightsText(rights)}`);
    return "vip_rights";
  }

  const existing = await sqlOne<{ status: string; prompt_message_id: string | null }>(
    "select status, prompt_message_id::text from vip_channel_bindings where chat_id = $1",
    [input.chatId],
  );
  if (existing?.status === "pending" && existing.prompt_message_id) {
    await upsertBinding({ chatId: input.chatId, title, status: "pending", rights, memberCount });
    return "vip_prompt";
  }
  if (existing?.status === "confirmed") return "resync";

  await upsertBinding({ chatId: input.chatId, title, status: "pending", rights, memberCount });
  await notifyOwners(input.bot, "vip.channel.confirm", values, confirmButtons(input.chatId));
  await enqueueOwnerLog("members", `VIP channel candidate ${title} (${chatKey}) is waiting for owner confirm.`);
  return "vip_prompt";
}

export async function confirmVipChannel(input: {
  bot: Bot;
  api: ChannelApi;
  botId: number;
  chatId: number;
  actorTelegramId: number;
}): Promise<"saved" | "rights" | "missing"> {
  const binding = await sqlOne<{ title: string | null; status: string }>(
    "select title, status from vip_channel_bindings where chat_id = $1",
    [input.chatId],
  );
  if (!binding) return "missing";
  const rights = await inspectChannelRights(input.api, input.chatId, input.botId);
  const title = binding.title?.trim() || "VIP channel";
  const values = {
    channel_title: title,
    invite_right: rightLabel(rights.canInviteUsers),
    ban_right: rightLabel(rights.canRestrictMembers),
    missing_rights: missingRightsText(rights),
    ist_time: formatDeskTime(new Date()),
  };
  if (!rights.canInviteUsers || !rights.canRestrictMembers || !rights.isAdmin) {
    await upsertBinding({ chatId: input.chatId, title, status: "rights_missing", rights });
    await notifyOwners(input.bot, "vip.channel.rights", values, rightsButtons());
    return "rights";
  }
  await saveVipChannelId(String(input.chatId), title);
  await sql(
    `update vip_channel_bindings
     set status = 'confirmed', confirmed_at = coalesce(confirmed_at, now()), can_invite_users = $2, can_restrict_members = $3, updated_at = now()
     where chat_id = $1`,
    [input.chatId, rights.canInviteUsers, rights.canRestrictMembers],
  );
  await notifyOwners(input.bot, "vip.channel.saved", values, navButtons());
  await enqueueOwnerLog("members", `VIP channel saved: ${title} (${input.chatId}) by ${input.actorTelegramId}`);
  return "saved";
}

export async function declineVipChannel(input: { bot: Bot; chatId: number; actorTelegramId: number }): Promise<void> {
  const binding = await sqlOne<{ title: string | null }>("select title from vip_channel_bindings where chat_id = $1", [input.chatId]);
  const title = binding?.title?.trim() || "VIP channel";
  await sql(
    `update vip_channel_bindings set status = 'declined', declined_at = now(), updated_at = now() where chat_id = $1`,
    [input.chatId],
  );
  await notifyOwners(input.bot, "vip.channel.declined", {
    channel_title: title,
    ist_time: formatDeskTime(new Date()),
  }, navButtons());
  await enqueueOwnerLog("members", `VIP channel candidate declined: ${title} (${input.chatId}) by ${input.actorTelegramId}`);
}

export async function loadVipChannelSnapshot(api: ChannelApi | null, botId: number | null): Promise<VipChannelSnapshot> {
  const chatId = await storedVipChannelId();
  const titleStored = (await settingString("vip_channel_title")) || "VIP channel";
  const active = await sqlOne<{ n: string }>(
    "select count(*)::text as n from memberships where status in ('active','granted') and (expires_at is null or expires_at > now())",
  );
  const expiring = await sqlOne<{ n: string }>(
    `select count(*)::text as n from memberships
     where status in ('active','granted') and expires_at is not null
       and expires_at > now() and expires_at <= now() + interval '3 days'`,
  );
  let rights: ChannelRights = { status: "unknown", isAdmin: false, canInviteUsers: false, canRestrictMembers: false };
  let memberCount: number | null = null;
  let title = titleStored;
  if (chatId && api && botId) {
    rights = await inspectChannelRights(api, chatId, botId);
    try {
      memberCount = api.getChatMemberCount ? await api.getChatMemberCount(chatId) : null;
    } catch {
      memberCount = null;
    }
    try {
      const chat = api.getChat ? await api.getChat(chatId) : null;
      if (chat?.title) title = chat.title;
    } catch {
      // Keep the saved title.
    }
    await upsertBinding({
      chatId: Number(chatId),
      title,
      status: rights.canInviteUsers && rights.canRestrictMembers ? "confirmed" : "rights_missing",
      rights,
      memberCount,
    });
  } else if (chatId) {
    const binding = await sqlOne<{
      title: string | null;
      can_invite_users: boolean;
      can_restrict_members: boolean;
      member_count: number | null;
    }>("select title, can_invite_users, can_restrict_members, member_count from vip_channel_bindings where chat_id = $1", [Number(chatId)]);
    if (binding) {
      title = binding.title?.trim() || title;
      rights = {
        status: "administrator",
        isAdmin: true,
        canInviteUsers: binding.can_invite_users,
        canRestrictMembers: binding.can_restrict_members,
      };
      memberCount = binding.member_count;
    }
  }
  return {
    chatId: chatId || "not linked yet",
    title: chatId ? title : "Create a private channel and add the bot as admin",
    inviteRight: chatId ? rightLabel(rights.canInviteUsers) : "waiting",
    banRight: chatId ? rightLabel(rights.canRestrictMembers) : "waiting",
    memberCount: memberCount === null ? "updating" : String(memberCount),
    activeVips: active?.n ?? "0",
    expiringSoon: expiring?.n ?? "0",
    missingRights: chatId ? missingRightsText(rights) : "Create a private channel and add the bot as admin",
    rightsOk: Boolean(chatId) && rights.canInviteUsers && rights.canRestrictMembers,
  };
}

export async function resyncVipChannel(api: ChannelApi, botId: number): Promise<VipChannelSnapshot> {
  const pending = await sql<{ chat_id: string; title: string | null }>(
    "select chat_id::text, title from vip_channel_bindings where status in ('pending','rights_missing') order by updated_at desc limit 5",
  );
  const vipId = await storedVipChannelId();
  if (vipId) {
    return loadVipChannelSnapshot(api, botId);
  }
  for (const row of pending) {
    const rights = await inspectChannelRights(api, row.chat_id, botId);
    await upsertBinding({
      chatId: Number(row.chat_id),
      title: row.title,
      status: rights.canInviteUsers && rights.canRestrictMembers && rights.isAdmin ? "pending" : "rights_missing",
      rights,
    });
  }
  return loadVipChannelSnapshot(api, botId);
}
