import { inspect } from "node:util";
import { beforeEach, describe, expect, it } from "vitest";
import { Bot } from "grammy";
import { sql } from "@/lib/db";
import { botTransport } from "@/lib/telegram/transport";
import { isVipName, loadRound, queueTestRound, sendQueuedPosts, testRoundPosts, tickTestRound } from "@/owner-panel/vip-test-round";

const VIP = -1002;
const OPEN = -1001;
const count = async (table: string) => Number((await sql<{ n: string }>(`select count(*)::text as n from ${table}`))[0].n);

function fake(title = "Teles Fx Vip", canPost = true) {
  const sent: Array<{ chat: number; text: string }> = [];
  const bot = new Bot("1:x", { botInfo: { id: 1, is_bot: true, first_name: "T", username: "t_bot" } as never });
  bot.api.config.use((async (_prev: unknown, method: string, payload: Record<string, unknown>) => {
    if (method === "getChat") return { ok: true, result: { id: payload.chat_id, type: "channel", title: payload.chat_id === VIP ? title : "Teles Fx V3" } };
    if (method === "getChatMember") return { ok: true, result: { status: "administrator", can_post_messages: canPost } };
    if (method === "getMe") return { ok: true, result: { id: 1, is_bot: true, first_name: "T", username: "t_bot" } };
    if (method === "getChatMemberCount") return { ok: true, result: 3 };
    sent.push({ chat: Number(payload.chat_id), text: inspect(payload, { depth: null }) });
    return { ok: true, result: { message_id: sent.length } };
  }) as never);
  return { bot, sent };
}

beforeEach(async () => {
  process.env.OWNER_TELEGRAM_IDS = "42";
  await sql("delete from system_settings where key = 'owner_telegram_ids'");
  await sql("delete from vip_channel_bindings");
  await sql("delete from system_settings where key in ('vip_test_posts','channel_emoji_mode','signal_channel_id','vip_channel_id')");
  process.env.SIGNAL_CHANNEL_ID = String(OPEN);
  const { saveVipChannelId } = await import("@/lib/membership/channel");
  await saveVipChannelId(String(VIP));
});

const total = testRoundPosts().length;
const inVip = (sent: Array<{ chat: number; text: string }>) => sent.filter((row) => row.chat === VIP);

describe("the owner's single VIP test round", () => {
  it("goes out by itself once, marked, to VIP only, records nothing and reports to the owner", async () => {
    const { bot, sent } = fake();
    const before = [await count("signals"), await count("telegram_messages"), await count("broadcast_jobs")];
    expect(await tickTestRound(bot, botTransport(bot), 0)).toBe(total);
    expect(inVip(sent)).toHaveLength(total);
    expect(inVip(sent).every((row) => row.text.includes("TEST POST, not a real signal"))).toBe(true);
    expect(sent.some((row) => row.chat === OPEN)).toBe(false);
    expect(sent.filter((row) => row.chat === 42).map((row) => row.text).join()).toContain(`${total} of ${total} posts arrived`);
    expect([await count("signals"), await count("telegram_messages"), await count("broadcast_jobs")]).toEqual(before);
    expect(await tickTestRound(bot, botTransport(bot), 0)).toBe(0);
    expect(await queueTestRound(bot, 1, 42)).toContain("already started");
    expect(inVip(sent)).toHaveLength(total);
    await expect(botTransport(bot).sendMessage(VIP, "x", { channelPost: "signal", vipTestRound: true })).rejects.toThrow("Blocked");
  }, 120_000);
  it("resumes after a stop, and two runs at once never repeat a post", async () => {
    const { bot, sent } = fake();
    await queueTestRound(bot, 1, 42);
    await sendQueuedPosts(bot, 1, botTransport(bot), 0, 1);
    const first = inVip(sent).length;
    expect(first).toBeLessThan(total);
    await Promise.all([sendQueuedPosts(bot, 1, botTransport(bot), 0), sendQueuedPosts(bot, 1, botTransport(bot), 0)]);
    await sendQueuedPosts(bot, 1, botTransport(bot), 0);
    expect(inVip(sent)).toHaveLength(total);
    expect((await loadRound())?.state).toBe("used");
  }, 120_000);
  it("tells the owner once when VIP is not saved, then sends after the confirm", async () => {
    await sql("delete from system_settings where key = 'vip_channel_id'");
    await sql("insert into vip_channel_bindings (chat_id, title, status) values ($1, 'Teles Fx Vip', 'pending')", [VIP]);
    const { bot, sent } = fake();
    await tickTestRound(bot, botTransport(bot), 0);
    await tickTestRound(bot, botTransport(bot), 0);
    expect(sent).toHaveLength(1);
    expect(sent[0].chat).toBe(42);
    expect(sent[0].text).toContain(`vipch:yes:${VIP}`);
    const { saveVipChannelId } = await import("@/lib/membership/channel");
    await saveVipChannelId(String(VIP));
    expect(await tickTestRound(bot, botTransport(bot), 0)).toBe(total);
  }, 120_000);
  it("never starts by itself in a channel with another name or without the right to post", async () => {
    for (const { bot, sent } of [fake("Other channel"), fake("Teles Fx Vip", false)]) {
      await sql("delete from system_settings where key = 'vip_test_posts'");
      expect(await tickTestRound(bot, botTransport(bot), 0)).toBe(0);
      expect(inVip(sent)).toEqual([]);
    }
    expect(isVipName("𝐓𝐞𝐥𝐞𝐬 𝐅𝐱 𝐕𝐈𝐏")).toBe(true);
  });
  it("never lets test text into the public channel, even during the round", async () => {
    const { bot, sent } = fake();
    await queueTestRound(bot, 1, 42);
    await expect(botTransport(bot).sendMessage(OPEN, "x", { channelPost: "signal", vipTestRound: true })).rejects.toThrow("Blocked");
    expect(sent).toEqual([]);
  });
});
