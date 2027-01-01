import { beforeEach, describe, expect, it } from "vitest";
import { htmlToBlocks } from "@/copy/blocks";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { sql, sqlOne } from "@/lib/db";
import { DEFAULT_VIP, saveMarketLists } from "@/lib/market/instruments";
import { saveMarketStates } from "@/lib/market/state";
import { rememberOwnerId } from "@/lib/owner-ids";
import { setSetting } from "@/lib/signals/settings";
import { feedProblem, formatReport, maybeTellOwner, nextWatch } from "@/notifications/owner-check";

const OWNER = 4242;
const NOW = new Date("2027-01-01T11:45:00Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
type Sent = { chat: number; html: string };
const recorder = (sent: Sent[], fail = false): TelegramTransport => ({
  sendMessage: async (chat: number, html: string) => { if (fail) throw new Error("down"); sent.push({ chat, html }); return { messageId: sent.length }; },
});
const feed = (at: Date, note = "Feed is good", live = true) => ({ price: 49_000, at: at.toISOString(), live, note, checkedAt: at.toISOString() });
const feeds = (at: Date, note?: string, live?: boolean) => saveMarketStates({ BTCUSD: feed(at, note, live), ETHUSD: feed(at) });

beforeEach(async () => {
  await sql("delete from system_settings where key in ('owner_feed_watch','owner_check_report','market_state','strategies_off','owner_telegram_ids')");
  await rememberOwnerId(OWNER);
  await setSetting("signal_channel_id", "-1008001");
  await setSetting("vip_channel_id", "-1008002");
  await setSetting("publication_enabled", true);
  await setSetting("signal_publish_mode", "auto");
  await setSetting("kill_switch", false);
  await saveMarketLists({ public: ["XAUUSD", "BTCUSD", "NAS100"], vip: DEFAULT_VIP }, OWNER);
  await feeds(NOW);
});

describe("private BTC and ETH check", () => {
  it("sends one report, to the owner's private chat only", async () => {
    await sql("update system_settings set value = $1::jsonb where key = 'owner_telegram_ids'", [JSON.stringify([OWNER, -1008001])]);
    const sent: Sent[] = [];
    expect(await maybeTellOwner(recorder(sent), NOW)).toEqual({ report: true, alerts: [] });
    await maybeTellOwner(recorder(sent), later(1));
    const mine = sent.filter((row) => row.chat === OWNER);
    expect(mine).toHaveLength(1);
    expect(sent.every((row) => row.chat > 0)).toBe(true);
    for (const text of ["Signals are on", "All 7 strategies are on", "BTCUSD", "On: Public + VIP", "ETHUSD", "On: VIP", "Feed is good"]) expect(mine[0].html).toContain(text);
    expect(mine[0].html).not.toContain("Turn on here");
    const blocks = JSON.stringify(htmlToBlocks(mine[0].html));
    for (const text of ["BTC and ETH check", "All 7 strategies are on", "49000.00", "No signal posted yet"]) expect(blocks).toContain(text);
  });
  it("names what is off and where to turn it on", async () => {
    await setSetting("strategies_off", ["crypto_breakout"]);
    await setSetting("publication_enabled", false);
    await saveMarketLists({ public: ["XAUUSD"], vip: ["XAUUSD", "BTCUSD"] }, OWNER);
    const html = await formatReport(NOW);
    for (const text of ["Signals are paused", "6 of 7 strategies are on. Off: Crypto breakout (daily)", "Off in the market lists", "ETHUSD: /panel", "Signal rule"]) expect(html).toContain(text);
  });
  it("tries the report again when Telegram refuses, at most three times", async () => {
    const sent: Sent[] = [];
    expect((await maybeTellOwner(recorder(sent, true), NOW)).report).toBe(false);
    expect((await maybeTellOwner(recorder(sent), later(1))).report).toBe(true);
    await sql("delete from system_settings where key = 'owner_check_report'");
    for (let i = 0; i < 3; i += 1) await maybeTellOwner(recorder(sent, true), later(i));
    expect((await maybeTellOwner(recorder(sent), later(4))).report).toBe(false);
  });
  it("writes once when a feed stays down for 30 minutes and once when it is back", async () => {
    const sent: Sent[] = [];
    await maybeTellOwner(recorder(sent), NOW);
    sent.length = 0;
    for (let minute = 1; minute <= 90; minute += 1) { await feeds(later(minute), "Price is delayed", false); await maybeTellOwner(recorder(sent), later(minute)); }
    expect(sent.filter((row) => row.chat === OWNER)).toHaveLength(1);
    expect(sent[0].html).toContain("BTCUSD feed has stopped");
    for (let minute = 91; minute <= 140; minute += 1) { await feeds(later(minute)); await maybeTellOwner(recorder(sent), later(minute)); }
    const mine = sent.filter((row) => row.chat === OWNER);
    expect(mine).toHaveLength(2);
    expect(mine[1].html).toContain("BTCUSD feed is back");
    const before = await sqlOne("select updated_at from system_settings where key = 'owner_feed_watch'");
    await feeds(later(141)); await maybeTellOwner(recorder(sent), later(141));
    expect(await sqlOne("select updated_at from system_settings where key = 'owner_feed_watch'")).toEqual(before);
  });
  it("sees a price check that stopped running, and a gap in the candles", () => {
    expect(feedProblem(feed(NOW), later(11))).toBe("The price check is not running");
    expect(feedProblem(feed(NOW, "Candles have a gap, signals wait"), NOW)).toContain("gap");
    expect(feedProblem(feed(NOW), NOW)).toBe("");
  });
  it("ignores a short hiccup", () => {
    const bad = nextWatch(undefined, "Price is delayed", NOW);
    const soon = nextWatch(bad.watch, "Price is delayed", later(20));
    expect(soon.send).toBeNull();
    expect(nextWatch(soon.watch, "", later(21)).watch.badSince).toBeNull();
  });
  it("stays silent before the market lists are started", async () => {
    await sql("delete from system_settings where key in ('signal_markets_public','signal_markets_vip')");
    const sent: Sent[] = [];
    await maybeTellOwner(recorder(sent), NOW);
    expect(sent).toEqual([]);
  });
});
