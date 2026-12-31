import { beforeEach, describe, expect, it, vi } from "vitest";
import { Bot } from "grammy";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { sql, sqlOne } from "@/lib/db";
import { DEFAULT_PUBLIC, DEFAULT_VIP, saveMarketLists } from "@/lib/market/instruments";
import { saveMarketStates } from "@/lib/market/state";
import type { CalendarEvent } from "@/lib/market/types";
import { isInVipChannel } from "@/lib/membership/channel";
import { SESSION_OPENINGS, sessionJustOpened, type SessionId } from "@/lib/sessions";
import { formatDailySummary, formatResultPost, formatSignalPost, formatWeeklyResults } from "@/lib/signals/format";
import { setSetting } from "@/lib/signals/settings";
import { summarizeClosedSignals } from "@/lib/signals/stats";
import type { SignalRow } from "@/lib/signals/store";
import { formatTeaserPost } from "@/lib/signals/teaser";
import { registerChannelEmojiCommand } from "@/lib/telegram/channel-emoji-command";
import { applyProfile, BOT_BIO, BOT_COMMANDS, BOT_DESCRIPTION, type ProfileApi } from "@/lib/telegram/profile";
import { assertRealPost, botTransport } from "@/lib/telegram/transport";
import { upsertTelegramUser } from "@/lib/users";
import {
  chartsFor, formatNewsPost, formatSessionPost, maybeSendChannelAlerts, renderNewsCard, renderSessionCard, upcomingSlots, watchRows,
} from "@/notifications/channel-alerts";

const OWNER = 42;
const PUBLIC = -1008001;
const VIP = -1008002;
const MINUTE = 60_000;
const LONDON = new Date("2026-12-29T08:05:00Z");
const QUIET = new Date("2026-12-29T18:00:00Z"); // No session opens around this time.
const BANNED = /\b(?:sample|demo|test|simulat\w*)\b/i;
const text = (html: string) => html.replace(/<[^>]+>/g, " ");
const isPng = (png: Buffer | null) => png?.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
const after = (now: Date, minutes: number) => new Date(now.getTime() + minutes * MINUTE);

const PRICES: Record<string, number> = {
  XAUUSD: 4321.09, BTCUSD: 98765.43, NAS100: 25123.4, ETHUSD: 3456.7, EURUSD: 1.17654, GBPUSD: 1.34567, USDJPY: 156.789,
  US30: 48111.2, GBPJPY: 210.987, AUDUSD: 0.66543,
};
async function prices(at: Date, live = true): Promise<void> {
  await saveMarketStates(Object.fromEntries(Object.entries(PRICES).map(([symbol, price]) => [symbol, {
    price, live, at: at.toISOString(), checkedAt: at.toISOString(), note: "",
  }])));
}

type Post = { chat: number; html: string; photo: Buffer | null; kind?: string };
function recorder() {
  const posts: Post[] = [];
  const transport: TelegramTransport = {
    sendMessage: async (chat, html, options) => { posts.push({ chat, html, photo: null, kind: options?.channelPost }); return { messageId: posts.length }; },
    sendPhoto: async (chat, photo, html, _name, options) => { posts.push({ chat, html, photo, kind: options?.channelPost }); return { messageId: posts.length }; },
  };
  return { posts, transport, to: (chat: number) => posts.filter((post) => post.chat === chat) };
}

const event = (minutes: number, overrides: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: "e", time: after(QUIET, minutes).toISOString(), name: "Core CPI", countryCode: "US", currency: "USD", importance: "high",
  actual: null, forecast: 0.3, previous: 0.2, source: "biquote", ...overrides,
});
const none = async () => [] as CalendarEvent[];
const claims = async (kind: string) => (await sql<{ key: string }>("select key from system_settings where key like $1", [`channel_alert:${kind}:%`])).length;

beforeEach(async () => {
  process.env.OWNER_TELEGRAM_IDS = String(OWNER);
  await sql("delete from system_settings where key like 'channel_alert:%' or key in ('channel_news_polled','market_state','owner_telegram_ids','channel_emoji_mode','owner_log_group_id')");
  await sql("delete from owner_log_queue");
  await saveMarketLists({ public: DEFAULT_PUBLIC, vip: DEFAULT_VIP }, OWNER);
  await setSetting("signal_channel_id", String(PUBLIC));
  await setSetting("vip_channel_id", String(VIP));
  await setSetting("publication_enabled", true);
  await setSetting("kill_switch", false);
  await setSetting("session_cards_enabled", true);
  await setSetting("event_alerts_enabled", true);
});

describe("a short public list", () => {
  it("names only its own charts in session cards and news alerts", async () => {
    await saveMarketLists({ public: ["XAUUSD", "BTCUSD", "NAS100"], vip: DEFAULT_VIP }, OWNER);
    await setSetting("event_alerts_enabled", true);
    for (const session of SESSION_OPENINGS) expect(session.focus.some((symbol) => ["XAUUSD", "BTCUSD", "NAS100"].includes(symbol))).toBe(true);
    await prices(LONDON);
    const { transport, to } = recorder();
    await maybeSendChannelAlerts(transport, LONDON, none);
    expect(text(to(PUBLIC)[0].html)).toMatch(/XAUUSD[\s\S]*BTCUSD/);
    expect(to(PUBLIC)[0].html).not.toMatch(/GBPUSD|EURUSD|GBPJPY/);
    await sql("delete from system_settings where key = 'channel_news_polled'");
    await prices(QUIET);
    const news = recorder();
    await maybeSendChannelAlerts(news.transport, QUIET, async () => [event(20), event(25, { name: "Yen rate", countryCode: "JP", currency: "JPY" })]);
    expect(news.to(PUBLIC)).toHaveLength(1);
    expect(news.to(PUBLIC)[0].html).toContain("<b>XAUUSD, BTCUSD, NAS100</b>");
    expect(news.to(VIP)).toHaveLength(2);
  });
});

describe("session openings", () => {
  const openingsOn = (day: string) => {
    const found: Array<[SessionId, string]> = [];
    const start = Date.parse(`${day}T00:00:00Z`);
    for (let minute = 0; minute < 1440; minute += 1) {
      for (const { session, openedAt } of sessionJustOpened(new Date(start + minute * MINUTE), MINUTE)) found.push([session.id, openedAt.toISOString().slice(11, 16)]);
    }
    return found;
  };

  it.each([
    ["winter", "2026-12-29", [["tokyo", "00:00"], ["london", "08:00"], ["newyork", "13:00"], ["sydney", "22:00"]]],
    ["summer", "2026-07-15", [["tokyo", "00:00"], ["london", "07:00"], ["newyork", "12:00"], ["sydney", "21:00"]]],
  ])("open at the right UTC time in %s", (_season, day, expected) => {
    expect(openingsOn(day)).toEqual(expected);
  });
  it.each(["2026-12-26", "2026-07-18"])("nothing opens on Saturday %s", (day) => {
    expect(openingsOn(day)).toEqual([]);
  });
  it("the week starts with Sydney on Sunday evening in New York, and Friday ends without it", () => {
    expect(openingsOn("2026-12-27")).toEqual([["sydney", "22:00"]]);
    expect(openingsOn("2026-07-19")).toEqual([["sydney", "21:00"]]);
    expect(openingsOn("2026-12-25").map(([id]) => id)).toEqual(["tokyo", "london", "newyork"]);
  });
  it("keeps the exact opening time through the window, and not a moment before or after", () => {
    const at = (iso: string) => sessionJustOpened(new Date(iso), 20 * MINUTE);
    expect(at("2026-12-29T07:59:59Z")).toEqual([]);
    expect(at("2026-12-29T08:19:59.500Z").map((row) => [row.session.id, row.openedAt.toISOString()])).toEqual([["london", "2026-12-29T08:00:00.000Z"]]);
    expect(at("2026-12-29T08:20:00Z")).toEqual([]);
  });
});

describe("session cards", () => {
  const run = async (now = LONDON) => {
    const box = recorder();
    const result = await maybeSendChannelAlerts(box.transport, now, none);
    return { ...box, result };
  };

  it.each([
    ["both switches are off", async () => { await setSetting("session_cards_enabled", false); await setSetting("event_alerts_enabled", false); }],
    ["publication is off", () => setSetting("publication_enabled", false)],
    ["the kill switch is on", () => setSetting("kill_switch", true)],
  ])("sends nothing and claims nothing while %s", async (_why, prepare) => {
    await prices(LONDON);
    await prepare();
    const calendar = vi.fn(async () => [event(20, { time: after(LONDON, 20).toISOString() })]);
    const { posts, transport } = recorder();
    expect(await maybeSendChannelAlerts(transport, LONDON, calendar)).toEqual({ sessions: 0, news: 0 });
    expect(posts).toEqual([]);
    expect(calendar).not.toHaveBeenCalled();
    expect(await claims("session") + await claims("news")).toBe(0);
  });
  it("each switch controls only its own posts", async () => {
    await prices(LONDON);
    const calendar = async () => [event(0, { time: after(LONDON, 20).toISOString() })];
    await setSetting("session_cards_enabled", false);
    const first = recorder();
    expect(await maybeSendChannelAlerts(first.transport, LONDON, calendar)).toEqual({ sessions: 0, news: 2 });
    await setSetting("session_cards_enabled", true);
    await setSetting("event_alerts_enabled", false);
    const second = recorder();
    expect(await maybeSendChannelAlerts(second.transport, after(LONDON, 6), calendar)).toEqual({ sessions: 0, news: 0 }); // prices are 6 minutes old
    await prices(after(LONDON, 6));
    expect(await maybeSendChannelAlerts(second.transport, after(LONDON, 6), calendar)).toEqual({ sessions: 2, news: 0 });
  });
  it("stays silent on a holiday, when prices are missing, old or not live, and does not use up the card", async () => {
    expect((await run()).posts).toEqual([]);
    await prices(after(LONDON, -6));
    expect((await run()).posts).toEqual([]);
    await prices(LONDON, false);
    expect((await run()).posts).toEqual([]);
    expect(await claims("session")).toBe(0);
    // Bitcoin trades on holidays too, so it alone does not prove an open session.
    await sql("delete from system_settings where key = 'market_state'");
    await saveMarketStates({ BTCUSD: { price: 98765.43, live: true, at: LONDON.toISOString(), checkedAt: LONDON.toISOString(), note: "" } });
    expect((await run()).posts).toEqual([]);
    await prices(LONDON);
    expect((await run()).posts).toHaveLength(2);
  });
  it("sends one card per channel, with that channel's markets and the stored prices, only once", async () => {
    await prices(LONDON);
    const { posts, to, result } = await run();
    expect(result).toEqual({ sessions: 2, news: 0 });
    expect(posts.map((post) => [post.chat, post.kind, isPng(post.photo)])).toEqual([[PUBLIC, "session", true], [VIP, "session", true]]);
    const [open] = to(PUBLIC);
    const [vip] = to(VIP);
    expect(open.html).toContain("London session");
    expect(open.html).toContain("1:30 PM IST");
    for (const price of ["4321.09", "1.34567", "1.17654", "98765.43"]) expect(open.html).toContain(`<code>${price}</code>`);
    expect(open.html).not.toContain("GBPJPY");
    expect(vip.html).toContain("GBPJPY");
    expect(vip.html).toContain("<code>210.987</code>");
    const again = await run(after(LONDON, 2));
    expect(again.posts).toEqual([]);
    expect(again.result.sessions).toBe(0);
  });
  it("does not post twice when Telegram gives no clear answer, and tells the owner", async () => {
    await prices(LONDON);
    const send = vi.fn(async () => { throw new Error("connection reset"); });
    expect((await maybeSendChannelAlerts({ sendMessage: send, sendPhoto: send }, LONDON, none)).sessions).toBe(0);
    await maybeSendChannelAlerts({ sendMessage: send, sendPhoto: send }, after(LONDON, 1), none);
    expect(send).toHaveBeenCalledTimes(2);
    expect(await sql("select 1 as x from owner_log_queue where category = 'errors' and body like 'Session card%'")).toHaveLength(2);
  });
});

describe("news alerts", () => {
  it("takes only high impact news with a time zone, 3 to 30 minutes ahead, without a released value", () => {
    const names = (events: CalendarEvent[]) => upcomingSlots(events, QUIET).flatMap((slot) => slot.events.map((row) => row.name));
    expect(names([event(3, { name: "at 3" }), event(30, { name: "at 30" })])).toEqual(["at 3", "at 30"]);
    expect(names([
      event(2), event(31), event(-5), event(15, { importance: "medium" }), event(15, { importance: "low" }), event(15, { actual: 0.4 }), event(15, { actual: 0 }),
      event(15, { time: "2026-12-29T18:15:00" }), event(15, { time: "18:15" }), event(15, { name: " " }), event(15, { currency: null, countryCode: "ZZ" }),
    ])).toEqual([]);
    expect(names([event(15, { time: "2026-12-29T23:45:00+05:30" })])).toEqual(["Core CPI"]);
  });
  it("puts events of the same minute into one slot, without doubles, in time order", () => {
    const slots = upcomingSlots([event(25, { name: "Later" }), event(10), event(10), event(10, { name: "Retail Sales" })], QUIET);
    expect(slots.map((slot) => [slot.at.toISOString(), slot.events.map((row) => row.name)])).toEqual([
      ["2026-12-29T18:10:00.000Z", ["Core CPI", "Retail Sales"]], ["2026-12-29T18:25:00.000Z", ["Later"]],
    ]);
  });
  it("sends one post per minute and channel, with the figures given, and never repeats it", async () => {
    const calendar = vi.fn(async () => [event(20), event(20, { name: "Core PCE", forecast: null, previous: 2.8 })]);
    const { posts, transport } = recorder();
    expect(await maybeSendChannelAlerts(transport, QUIET, calendar)).toEqual({ sessions: 0, news: 2 });
    expect(posts.map((post) => [post.chat, post.kind, isPng(post.photo)])).toEqual([[PUBLIC, "calendar", true], [VIP, "calendar", true]]);
    for (const part of ["Big news in 20 minutes", "11:50 PM IST", "Core CPI", "Core PCE", "<code>0.3</code>", "<code>2.8</code>", "not given"]) expect(posts[0].html).toContain(part);
    expect(await maybeSendChannelAlerts(transport, after(QUIET, 6), calendar)).toEqual({ sessions: 0, news: 0 });
    expect(calendar).toHaveBeenCalledTimes(2); // The second run did look again.
    expect(posts).toHaveLength(2);
  });
  it("names only the charts of that currency and that channel", async () => {
    const jpy = { currency: "JPY", countryCode: "JP", name: "BoJ Rate Decision" };
    const [slot] = upcomingSlots([event(20, jpy)], QUIET);
    expect(chartsFor(slot, DEFAULT_PUBLIC)).toEqual(["USDJPY"]);
    expect(chartsFor(slot, DEFAULT_VIP)).toEqual(["USDJPY", "GBPJPY"]);
    const { transport, to } = recorder();
    await maybeSendChannelAlerts(transport, QUIET, async () => [event(20, jpy)]);
    expect(to(PUBLIC)).toHaveLength(1);
    expect(to(PUBLIC)[0].html).toContain("<b>USDJPY</b>");
    expect(to(VIP)[0].html).toContain("<b>USDJPY, GBPJPY</b>");
  });
  it("sends an AUD event to VIP only, because the public list has no AUDUSD", async () => {
    expect(DEFAULT_PUBLIC).not.toContain("AUDUSD");
    const { transport, to } = recorder();
    expect((await maybeSendChannelAlerts(transport, QUIET, async () => [event(20, { currency: null, countryCode: "AU", name: "RBA Rate Decision" })])).news).toBe(1);
    expect(to(PUBLIC)).toEqual([]);
    expect(to(VIP)[0].html).toContain("<b>AUDUSD</b>");
  });
  it("marks nothing as sent when the calendar fails, and sends on the next poll", async () => {
    const { posts, transport } = recorder();
    await maybeSendChannelAlerts(transport, QUIET, async () => { throw new Error("calendar down"); }).catch(() => undefined);
    expect(posts).toEqual([]);
    expect(await claims("news")).toBe(0);
    expect((await maybeSendChannelAlerts(transport, after(QUIET, 6), async () => [event(20)])).news).toBe(2);
  });
});

describe("cards and texts", () => {
  const states = Object.fromEntries(Object.entries(PRICES).map(([symbol, price]) => [symbol, { price, live: true, at: LONDON.toISOString(), checkedAt: "", note: "" }]));
  const slot = { at: after(QUIET, 20), events: [event(20), event(20, { name: "Core PCE" })] };

  it("renders both cards as PNG, unmarked unless a preview is asked for", async () => {
    const session = SESSION_OPENINGS[2];
    const rows = watchRows(session.focus.slice(0, 4), states, LONDON);
    const card = await renderSessionCard(session, LONDON, rows);
    const news = await renderNewsCard(slot, ["XAUUSD", "BTCUSD"], QUIET);
    expect([isPng(card), isPng(news)]).toEqual([true, true]);
    expect(card.equals(await renderSessionCard(session, LONDON, rows, true))).toBe(false);
    expect(news.equals(await renderNewsCard(slot, ["XAUUSD", "BTCUSD"], QUIET, true))).toBe(false);
  });
  it("uses no test, sample, demo or simulation wording in any post", () => {
    const posts = [
      ...SESSION_OPENINGS.map((session) => formatSessionPost(session, LONDON, watchRows(session.focus, states, LONDON))),
      formatNewsPost(slot, DEFAULT_VIP, QUIET),
    ];
    for (const html of posts) {
      expect(text(html)).not.toMatch(BANNED);
      expect(() => assertRealPost(html)).not.toThrow();
    }
  });
});

describe("no test text in a channel", () => {
  const signal = {
    id: "1", public_id: "TFX-20261229-0001", symbol: "XAUUSD", direction: "LONG", timeframe: "M15", strategy_code: "trend_continuation",
    entry: "2650", entry_zone_low: "2649", entry_zone_high: "2651", stop_loss: "2640", reward_risk: "3", confidence: 70,
    analysis_summary: "Price retests support and holds.", invalidation: "Close below 2640", data_timestamp: "2026-12-29T08:00:00Z", provider_code: "biquote",
    pips: "-100", r_multiple: "-1",
  } as unknown as SignalRow;
  const closed = [{ publicId: signal.public_id, symbol: "XAUUSD", direction: "LONG", status: "STOP_LOSS_HIT", outcome: "loss", pips: -100, rMultiple: -1 }] as never;

  it.each(["<h3>Channel test</h3>", "<p>Sample data</p>", "demo", "<p>This is a DEMO signal</p>", "simulation", "A simulated trade", "Test signal", "<b>Channel</b> test", "<b>Sample</b> data"])("blocks %s", (html) => {
    expect(() => assertRealPost(html)).toThrow(/Blocked/);
  });
  it.each([
    ["signal", () => formatSignalPost({ signal, targets: [{ index: 1, price: 2660 }, { index: 2, price: 2670 }, { index: 3, price: 2680 }] })],
    ["result", () => formatResultPost({ signal, status: "STOP_LOSS_HIT", price: 2640 })],
    ["daily summary", () => formatDailySummary("29 Dec", summarizeClosedSignals(closed))],
    ["weekly results", () => formatWeeklyResults("21 Dec to 27 Dec", closed)],
    ["VIP teaser", () => formatTeaserPost(signal, 3)],
    ["headline 1", () => "<h3>Gold retests record</h3>"],
    ["headline 2", () => "<h3>Fed stress test results</h3>"],
    ["headline 3", () => "<h3>Bitcoin faces key test as Fed decision nears</h3>"],
  ])("lets a real post through: %s", (_name, html) => {
    expect(() => assertRealPost(html())).not.toThrow();
  });
  it("stops the text in the transport, before any call to Telegram", async () => {
    const calls: Array<{ method: string; chat: unknown }> = [];
    const bot = fakeBot(calls);
    const transport = botTransport(bot);
    await expect(transport.sendMessage(PUBLIC, "<p>Channel test</p>", { channelPost: "news" })).rejects.toThrow(/Blocked/);
    await expect(transport.sendPhoto!(VIP, Buffer.from("x"), "<p>Sample data</p>", "a.png", { channelPost: "signal" })).rejects.toThrow(/Blocked/);
    expect(calls).toEqual([]);
    await transport.sendMessage(PUBLIC, "<p>Gold retests record</p>", { channelPost: "news" });
    expect(calls.map((call) => call.chat)).toEqual([PUBLIC]);
  });
  it("/channelemoji test answers the owner and posts in no channel", async () => {
    const calls: Array<{ method: string; chat: unknown }> = [];
    const bot = fakeBot(calls);
    registerChannelEmojiCommand(bot);
    for (const mode of ["forward", "direct"]) {
      await setSetting("channel_emoji_mode", mode);
      calls.length = 0;
      await bot.handleUpdate({
        update_id: 1,
        message: { message_id: 1, date: 1, text: "/channelemoji test", chat: { id: OWNER, type: "private", first_name: "A" }, from: { id: OWNER, is_bot: false, first_name: "A" }, entities: [{ type: "bot_command", offset: 0, length: 13 }] },
      } as never);
      expect(calls).toEqual([{ method: "sendMessage", chat: OWNER }]);
    }
  });
});

function fakeBot(calls: Array<{ method: string; chat: unknown }>): Bot {
  const bot = new Bot("1:x", { botInfo: { id: 1, is_bot: true, first_name: "T", username: "t_bot" } as never });
  bot.api.config.use((async (_prev: unknown, method: string, payload: Record<string, unknown>) => {
    calls.push({ method, chat: payload.chat_id });
    return { ok: true, result: { message_id: 7 } };
  }) as never);
  return bot;
}

describe("bot profile", () => {
  it("fits Telegram's limits", () => {
    expect(BOT_BIO.length).toBeGreaterThan(0);
    expect(BOT_BIO.length).toBeLessThanOrEqual(120);
    expect(BOT_DESCRIPTION.length).toBeGreaterThan(0);
    expect(BOT_DESCRIPTION.length).toBeLessThanOrEqual(512);
    for (const row of BOT_COMMANDS) expect(row.command).toMatch(/^[a-z0-9_]{1,32}$/);
  });
  it("logs the old text before it sets the new one, and shows /panel to the owner only", async () => {
    let logged: string | undefined;
    const api = {
      getMyShortDescription: vi.fn(async () => ({ short_description: "old bio" })),
      getMyDescription: vi.fn(async () => ({ description: "old description" })),
      setMyShortDescription: vi.fn(async () => {
        logged = (await sqlOne<{ body: string }>("select body from owner_log_queue where category = 'admin'"))?.body;
        return true as const;
      }),
      setMyDescription: vi.fn(async () => true as const),
      setMyCommands: vi.fn(async () => true as const),
      setChatMenuButton: vi.fn(async () => true as const),
    };
    await applyProfile(api as unknown as ProfileApi, OWNER);
    expect(logged).toContain("old bio");
    expect(logged).toContain("old description");
    expect(api.setMyShortDescription).toHaveBeenCalledWith(BOT_BIO);
    expect(api.setMyDescription).toHaveBeenCalledWith(BOT_DESCRIPTION);
    const calls = api.setMyCommands.mock.calls as unknown as Array<[Array<{ command: string }>, { scope: unknown }?]>;
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual([BOT_COMMANDS]);
    expect(calls[0][0].map((row) => row.command)).not.toContain("panel");
    expect(calls[1][0].map((row) => row.command)).toContain("panel");
    expect(calls[1][1]).toEqual({ scope: { type: "chat", chat_id: OWNER } });
  });
});

describe("new user alert", () => {
  let next = 880_000;
  const alerts = async () => (await sql<{ body: string }>("select body from owner_log_queue where category = 'members' order by id")).map((row) => row.body);
  const totals = async () => {
    const row = await sqlOne<{ total: string; vip: string }>(
      "select (select count(*) from users)::text as total, (select count(distinct user_id) from memberships where status in ('active','granted') and (expires_at is null or expires_at > now()))::text as vip");
    return { total: Number(row!.total), vip: Number(row!.vip) };
  };

  it("comes once for a new user, with name, VIP status and totals, and never for a returning one", async () => {
    const member = await upsertTelegramUser({ telegramUserId: ++next, firstName: "Member" });
    const lapsed = await upsertTelegramUser({ telegramUserId: ++next, firstName: "Lapsed" });
    await sql("insert into memberships (user_id, status, expires_at) values ($1, 'active', now() + interval '1 day'), ($2, 'active', now() - interval '1 day')", [member.id, lapsed.id]);
    await sql("delete from owner_log_queue");
    const before = await totals();
    expect(before.vip).toBeGreaterThan(0);
    const input = { telegramUserId: ++next, firstName: "Asha", lastName: "Rao", username: "asha_fx", inVipChannel: vi.fn(async () => false) };
    await upsertTelegramUser(input);
    expect(await alerts()).toEqual([[
      `New user: Asha Rao @asha_fx (${input.telegramUserId})`,
      "VIP member: no",
      `Total users: ${before.total + 1} | VIP: ${before.vip} | Free: ${before.total + 1 - before.vip}`,
    ].join("\n")]);
    await upsertTelegramUser(input);
    expect(await alerts()).toHaveLength(1);
    expect(input.inVipChannel).toHaveBeenCalledTimes(1);
  });
  it("says yes for a new user whose membership already exists", async () => {
    // A membership row normally follows the user row, so a trigger stands in for a grant in between.
    await sql("create or replace function grant_for_alert() returns trigger language plpgsql as $$ begin insert into memberships (user_id, status) values (new.user_id, 'granted'); return new; end $$");
    await sql("create trigger grant_for_alert after insert on telegram_accounts for each row execute function grant_for_alert()");
    try {
      await upsertTelegramUser({ telegramUserId: ++next, firstName: "Paid" });
    } finally {
      await sql("drop trigger grant_for_alert on telegram_accounts");
    }
    expect((await alerts())[0]).toContain("VIP member: yes\n");
  });
  it("words a person who is only in the VIP channel separately, and survives a failed check", async () => {
    await upsertTelegramUser({ telegramUserId: ++next, firstName: "Guest", inVipChannel: async () => true });
    await upsertTelegramUser({ telegramUserId: ++next, firstName: "Error", inVipChannel: async () => { throw new Error("no answer"); } });
    const [guest, failed] = await alerts();
    expect(guest).toContain("VIP member: in the VIP channel, no membership in the bot");
    expect(failed).toContain("VIP member: no");
  });
  it("reads channel membership from Telegram", async () => {
    const check = (answer: object | null) => {
      const getChatMember = vi.fn(async () => { if (!answer) throw new Error("unavailable"); return answer; });
      return isInVipChannel({ getChatMember } as never, 5).then((result) => ({ result, args: getChatMember.mock.calls[0] }));
    };
    expect(await check({ status: "member" })).toEqual({ result: true, args: [VIP, 5] });
    expect((await check({ status: "restricted", is_member: true })).result).toBe(true);
    for (const status of ["left", "kicked"]) expect((await check({ status })).result).toBe(false);
    expect((await check(null)).result).toBeNull();
  });
});
