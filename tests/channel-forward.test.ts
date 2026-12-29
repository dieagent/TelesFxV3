import { beforeEach, describe, expect, it, vi } from "vitest";
import { Bot, GrammyError, HttpError } from "grammy";
import { sql, sqlOne } from "@/lib/db";
import { setSetting } from "@/lib/signals/settings";
import { countCustomEmoji } from "@/lib/telegram/channel-forward";
import { botTransport } from "@/lib/telegram/transport";
import { drainBroadcastQueue, enqueueBroadcast, type TelegramTransport } from "@/lib/broadcast/queue";
import { sendApprovalCard } from "@/lib/signals/approval-card";
import { triggerPriceAlerts } from "@/lib/market/price-alerts";
import { upsertTelegramUser } from "@/lib/users";
import type { SignalRow } from "@/lib/signals/store";

const CHANNEL = -1001234567890;
const OWNER = 42;
const post = "<h3>{e:new_signal} New gold signal</h3><p>Entry 2650</p>";
const withEmoji = (id: number) => ({ message_id: id, rich_message: { blocks: [{ type: "heading", text: [{ type: "custom_emoji", custom_emoji_id: "1", alternative_text: "📈" }, " New"] }] } });
const withoutEmoji = (id: number) => ({ message_id: id, rich_message: { blocks: [{ type: "heading", text: "📈 New" }] } });

function fake(over: Record<string, unknown> = {}) {
  const api = {
    sendRichMessage: vi.fn(async (chat: number) => (chat === OWNER ? withEmoji(7) : withoutEmoji(8))),
    forwardMessage: vi.fn(async () => withEmoji(9)),
    deleteMessage: vi.fn(async () => true),
    ...over,
  };
  return { api, bot: { api } as unknown as Bot };
}
const refused = new GrammyError("bad", { ok: false, error_code: 403, description: "Forbidden" }, "forwardMessage", {});

beforeEach(async () => {
  process.env.OWNER_TELEGRAM_IDS = String(OWNER);
  await sql("delete from system_settings where key = 'owner_telegram_ids'");
  await setSetting("channel_emoji_mode", "forward");
});

describe("premium emoji in channel posts", () => {
  it("counts only custom emoji that Telegram returned", () => {
    expect(countCustomEmoji(withEmoji(1))).toBe(1);
    expect(countCustomEmoji(withoutEmoji(1))).toBe(0);
  });
  it("posts straight to the channel unless forward mode is on", async () => {
    await setSetting("channel_emoji_mode", "direct");
    const { api, bot } = fake();
    expect(await botTransport(bot).sendMessage(CHANNEL, post, { channelPost: "signal" })).toEqual({ messageId: 8 });
    expect(api.forwardMessage).not.toHaveBeenCalled();
  });
  it("forwards the owner copy to the channel, then deletes the copy", async () => {
    const { api, bot } = fake();
    expect(await botTransport(bot).sendMessage(CHANNEL, post, { channelPost: "signal" })).toEqual({ messageId: 9 });
    expect(api.sendRichMessage).toHaveBeenCalledTimes(1);
    expect(api.forwardMessage).toHaveBeenCalledWith(CHANNEL, OWNER, 7);
    expect(api.deleteMessage).toHaveBeenCalledWith(OWNER, 7);
  });
  it("posts directly when Telegram refuses the forward", async () => {
    const { api, bot } = fake({ forwardMessage: vi.fn(async () => { throw refused; }) });
    expect(await botTransport(bot).sendMessage(CHANNEL, post, { channelPost: "signal" })).toEqual({ messageId: 8 });
    expect(api.deleteMessage).toHaveBeenCalledWith(OWNER, 7);
  });
  it("never posts twice when the forward has no answer", async () => {
    const { api, bot } = fake({ forwardMessage: vi.fn(async () => { throw new HttpError("timeout", new Error("timeout")); }) });
    await expect(botTransport(bot).sendMessage(CHANNEL, post, { channelPost: "signal" })).rejects.toThrow("timeout");
    expect(api.sendRichMessage).toHaveBeenCalledTimes(1);
    expect(api.deleteMessage).toHaveBeenCalledWith(OWNER, 7);
  });
});

describe("delivery fixes", () => {
  it("does not repeat a channel post after a lost answer, and still retries a member", async () => {
    const transport: TelegramTransport = { sendMessage: async () => { throw new HttpError("timeout", new Error("timeout")); } };
    const job = await enqueueBroadcast({ kind: "owner_broadcast", signalId: "0", publicId: "BC-TEST", html: "<p>x</p>" }, [CHANNEL, 777001]);
    await drainBroadcastQueue(transport, { spacingMs: 0 });
    const rows = await sql<{ chat_id: string; status: string }>("select chat_id::text, status from broadcast_recipients where job_id = $1", [job]);
    expect(Object.fromEntries(rows.map((row) => [row.chat_id, row.status]))).toEqual({ [CHANNEL]: "failed", 777001: "retry" });
  });
  it("sends the approval card as a rich message with approve and reject", async () => {
    const { api, bot } = fake();
    const signal = { public_id: "TFX-20261229-0001", direction: "LONG", timeframe: "M15", strategy_code: "x", entry: "2650", entry_zone_low: null, entry_zone_high: null, stop_loss: "2644", reward_risk: "2", confidence: "70", analysis_summary: null, invalidation: null, provider_code: "x", data_timestamp: "2026-12-29T00:00:00Z" } as SignalRow;
    expect(await sendApprovalCard(bot, OWNER, { signal, targets: [{ index: 1, price: 2656 }] })).toBe(true);
    const payload = JSON.stringify((api.sendRichMessage.mock.calls as unknown[][])[0][1]);
    expect(payload).toContain("sig:approve:TFX-20261229-0001");
    expect(payload).toContain("sig:reject:TFX-20261229-0001");
    expect(payload).not.toContain("{e:");
  });
  it("tells the user when a price alert is hit, once", async () => {
    const user = await upsertTelegramUser({ telegramUserId: 777002, firstName: "Asha" });
    await sql("insert into price_alerts (user_id, instrument_id, direction, price) select $1, id, 'above', 2600 from instruments where symbol = 'XAUUSD'", [user.id]);
    const { api, bot } = fake();
    expect(await triggerPriceAlerts(bot, 2599)).toEqual({ triggered: 0, notified: 0 });
    expect(await triggerPriceAlerts(bot, 2601)).toEqual({ triggered: 1, notified: 1 });
    expect(await triggerPriceAlerts(bot, 2602)).toEqual({ triggered: 0, notified: 0 });
    expect((api.sendRichMessage.mock.calls as unknown[][])[0][0]).toBe(777002);
    expect((await sqlOne<{ is_active: boolean }>("select is_active from price_alerts where user_id = $1", [user.id]))?.is_active).toBe(false);
  });
});
