import { inspect } from "node:util";
import { beforeEach, describe, expect, it } from "vitest";
import { Bot } from "grammy";
import { sql } from "@/lib/db";
import { botTransport } from "@/lib/telegram/transport";
import { sendTestRound, testRoundPosts } from "@/owner-panel/vip-test-round";

const VIP = -1002;
const OPEN = -1001;
const count = async (table: string) => Number((await sql<{ n: string }>(`select count(*)::text as n from ${table}`))[0].n);

function fake(title = "Teles Fx Vip", canPost = true) {
  const sent: Array<{ chat: number; text: string }> = [];
  const bot = new Bot("1:x", { botInfo: { id: 1, is_bot: true, first_name: "T", username: "t_bot" } as never });
  bot.api.config.use((async (_prev: unknown, method: string, payload: Record<string, unknown>) => {
    if (method === "getChat") return { ok: true, result: { id: payload.chat_id, type: "channel", title: payload.chat_id === VIP ? title : "Teles Fx V3" } };
    if (method === "getChatMember") return { ok: true, result: { status: "administrator", can_post_messages: canPost } };
    if (method === "getChatMemberCount") return { ok: true, result: 3 };
    sent.push({ chat: Number(payload.chat_id), text: inspect(payload, { depth: null }) });
    return { ok: true, result: { message_id: sent.length } };
  }) as never);
  return { bot, sent };
}

beforeEach(async () => {
  await sql("delete from system_settings where key in ('vip_test_round','channel_emoji_mode','signal_channel_id','vip_channel_id')");
  process.env.SIGNAL_CHANNEL_ID = String(OPEN);
  const { saveVipChannelId } = await import("@/lib/membership/channel");
  await saveVipChannelId(String(VIP));
});

describe("the owner's single VIP test round", () => {
  it("sends every kind once, marked, to VIP only, and records nothing", async () => {
    const { bot, sent } = fake();
    const before = [await count("signals"), await count("telegram_messages"), await count("broadcast_jobs")];
    const answer = await sendTestRound(bot, 1, botTransport(bot), 42);
    expect(answer).toContain(`${testRoundPosts().length} posts arrived in Teles Fx Vip.`);
    expect(answer).not.toContain("Not sent");
    expect(sent).toHaveLength(testRoundPosts().length);
    expect(sent.every((row) => row.chat === VIP && row.text.includes("TEST POST, not a real signal"))).toBe(true);
    expect([await count("signals"), await count("telegram_messages"), await count("broadcast_jobs")]).toEqual(before);
    expect(await sendTestRound(bot, 1, botTransport(bot), 42)).toContain("already used");
    expect(sent).toHaveLength(testRoundPosts().length);
    await expect(botTransport(bot).sendMessage(VIP, "x", { channelPost: "signal", vipTestRound: true })).rejects.toThrow("Blocked");
  }, 120_000);
  it("sends nothing to a channel with another name or without the right to post", async () => {
    for (const { bot, sent } of [fake("Other channel"), fake("Teles Fx Vip", false)]) {
      expect(await sendTestRound(bot, 1, botTransport(bot), 42)).toContain("Not sent");
      expect(sent).toEqual([]);
    }
  });
  it("never lets test text into the public channel, even during the round", async () => {
    const { bot, sent } = fake();
    await sql("insert into system_settings (key, value) values ('vip_test_round', '{\"state\":\"sending\"}'::jsonb)");
    await expect(botTransport(bot).sendMessage(OPEN, "x", { channelPost: "signal", vipTestRound: true })).rejects.toThrow("Blocked");
    expect(sent).toEqual([]);
  });
});

it("offers the channel the bot was added to when no VIP channel is saved", async () => {
  await sql("delete from system_settings where key = 'vip_channel_id'");
  await sql("insert into vip_channel_bindings (chat_id, title, status) values ($1, 'Teles Fx Vip', 'pending') on conflict (chat_id) do update set status = 'pending'", [VIP]);
  const { bot } = fake();
  const { testRoundScreen } = await import("@/owner-panel/vip-test-round");
  expect(JSON.stringify((await testRoundScreen(bot, 1)).keyboard)).toContain(`vipch:yes:${VIP}`);
});
