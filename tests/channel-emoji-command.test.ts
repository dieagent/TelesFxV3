import { beforeEach, describe, expect, it } from "vitest";
import { Bot } from "grammy";
import { sql } from "@/lib/db";
import { registerChannelEmojiCommand } from "@/lib/telegram/channel-emoji-command";
import { channelEmojiMode } from "@/lib/telegram/channel-forward";

const OWNER = 42;
const CHANNEL = -1001234567890;
type Call = { method: string; payload: Record<string, unknown> };
const emoji = { type: "custom_emoji", custom_emoji_id: "1", alternative_text: "📈" };

function setup(forward: "ok" | "refused" = "ok") {
  const calls: Call[] = [];
  const bot = new Bot("1:x", { botInfo: { id: 1, is_bot: true, first_name: "T", username: "t_bot" } as never });
  bot.api.config.use((async (_prev: unknown, method: string, payload: Record<string, unknown>) => {
    calls.push({ method, payload });
    if (method === "forwardMessage" && forward === "refused") return { ok: false, error_code: 403, description: "Forbidden" };
    if (method === "deleteMessage") return { ok: true, result: true };
    return { ok: true, result: { message_id: 7, rich_message: { blocks: [{ type: "heading", text: [emoji] }] } } };
  }) as never);
  registerChannelEmojiCommand(bot);
  const send = (text: string, from = OWNER, chat: object = { id: from, type: "private", first_name: "A" }) => bot.handleUpdate({
    update_id: 1,
    message: { message_id: 1, date: 1, text, chat, from: { id: from, is_bot: false, first_name: "A" }, entities: [{ type: "bot_command", offset: 0, length: 13 }] },
  } as never);
  const toChannel = () => calls.filter((call) => call.payload.chat_id === CHANNEL);
  const answer = () => String(calls.filter((call) => call.method === "sendMessage").at(-1)?.payload.text ?? "");
  return { calls, send, toChannel, answer };
}

beforeEach(async () => {
  process.env.OWNER_TELEGRAM_IDS = String(OWNER);
  process.env.SIGNAL_CHANNEL_ID = String(CHANNEL);
  await sql("delete from system_settings where key in ('owner_telegram_ids', 'signal_channel_id', 'channel_emoji_mode')");
});

describe("/channelemoji", () => {
  it("ignores everyone but the owner, and any group", async () => {
    const { calls, send } = setup();
    await send("/channelemoji test", 99);
    await send("/channelemoji test", OWNER, { id: -5, type: "group", title: "G" });
    expect(calls).toEqual([]);
  });
  it("posts nothing in the channel for status, on or off", async () => {
    const { send, toChannel } = setup();
    await send("/channelemoji");
    await send("/channelemoji on");
    expect(await channelEmojiMode()).toBe("forward");
    await send("/channelemoji off");
    expect(await channelEmojiMode()).toBe("direct");
    expect(toChannel()).toEqual([]);
  });
  it("test posts once, reports the kept emoji and leaves the mode alone", async () => {
    const { send, toChannel, answer } = setup();
    await send("/channelemoji test");
    expect(toChannel().map((call) => call.method)).toEqual(["forwardMessage"]);
    expect(answer()).toContain("kept 1 premium emoji");
    expect(await channelEmojiMode()).toBe("direct");
  });
  it("does not fall back to a direct post when the forward is refused", async () => {
    const { send, toChannel, answer } = setup("refused");
    await send("/channelemoji test");
    expect(toChannel().map((call) => call.method)).toEqual(["forwardMessage"]);
    expect(answer()).toContain("did not reach the channel");
  });
});
