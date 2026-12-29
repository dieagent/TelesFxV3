import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drainBroadcastQueue, type TelegramTransport } from "@/lib/broadcast/queue";
import { sql, sqlOne } from "@/lib/db";
import { savePriceAlert, alertChoices, parseAlertChoice, removePriceAlert, MAX_ACTIVE_ALERTS } from "@/lib/market/alert-buttons";
import { buildScreen, type ScreenContext } from "@/lib/nav/screens";
import { extraEnabled, switchOnAskedExtras, switchOnAskedStrategies, teaserMissing, toggleExtra } from "@/lib/signals/extras";
import { monitorOpenSignals } from "@/lib/signals/monitor";
import { publishSignal } from "@/lib/signals/publisher";
import { loadSignalSettings, setSetting } from "@/lib/signals/settings";
import { loadClosedSignalStats } from "@/lib/signals/stats";
import { createSignalFromProposal, loadSignalByPublicId, loadSignalMessages, saveTelegramMessage, type SignalRow } from "@/lib/signals/store";
import { formatTeaserPost, renderTeaserCard } from "@/lib/signals/teaser";
import { finishedWeek, maybeQueueWeeklyResults, renderWeeklyCard } from "@/lib/signals/weekly-summary";
import { upsertTelegramUser } from "@/lib/users";
import { closeFromPanel } from "@/owner-panel/signals";
import { settingsExtrasScreen } from "@/owner-panel/screens";
import { grantUserVip } from "@/owner-panel/users";
import type { SetupProposal } from "@/lib/analysis/setups";
import { installMarketMock, restoreMarketMock } from "./e2e/market-mock";
import { candle } from "./helpers/candles";

const FREE = -1007001;
const VIP = -1007002;
const proposal: SetupProposal = { strategyCode: "trend_continuation", direction: "LONG", timeframe: "M15", entry: 2650, entryZoneLow: 2649, entryZoneHigh: 2651, stopLoss: 2640, tp1: 2660, tp2: 2670, tp3: 2680, rewardRisk: 3, confidence: 70, invalidation: "test", reasonCodes: [], evidence: {} };
const live = (mid: number) => async () => ({ mid, live: true });

async function fixture(status: "ACTIVE" | "PENDING_ENTRY" | "PENDING_APPROVAL"): Promise<SignalRow> {
  const signal = await createSignalFromProposal({ proposalId: null, proposal, status, summary: "fixture", commentarySource: "template", providerCode: "fixture", dataTimestamp: "2026-01-01T00:00:00Z", expiresAt: "2030-01-01T00:00:00Z" });
  if (status !== "PENDING_APPROVAL") await sql("update signals set published_at = now() where id = $1", [signal.id]);
  return (await loadSignalByPublicId(signal.public_id))!;
}
const jobsFor = (signal: SignalRow) => sql<{ kind: string; html: string; photo: string | null; chats: string }>(
  `select j.kind, j.payload->>'html' as html, j.payload->>'photoBase64' as photo,
          (select string_agg(chat_id::text, ',' order by chat_id) from broadcast_recipients where job_id = j.id) as chats
   from broadcast_jobs j where j.payload->>'signalId' = $1 order by j.id`, [signal.id]);
const isPng = (png: Buffer) => png.subarray(0, 4).toString("hex") === "89504e47";

beforeAll(installMarketMock);
afterAll(restoreMarketMock);
beforeEach(async () => {
  await sql("delete from system_settings where key in ('early_close_post_enabled','weekly_results_enabled','vip_teaser_enabled','vip_channel_id','signal_markets_public','signal_markets_vip') or key like 'weekly_results:%' or key like 'extra_asked_on:%'");
  await setSetting("publication_enabled", true);
  await setSetting("kill_switch", false);
  await setSetting("signal_channel_id", String(FREE));
});

describe("channel extras are off until the owner turns them on", () => {
  it("starts off and shows it", async () => {
    for (const name of ["early", "weekly", "teaser"] as const) expect(await extraEnabled(name)).toBe(false);
    const panel = await settingsExtrasScreen();
    expect(panel.buttons).toEqual(expect.arrayContaining(["Turn on: Early close post", "Turn on: Weekly results card", "Turn on: VIP teaser"]));
  });
  it("keeps the teaser off until a VIP channel exists", async () => {
    const before = await toggleExtra("teaser", 42);
    expect(before.on).toBe(false);
    expect(before.missing).toContain("a confirmed VIP channel");
    expect(await extraEnabled("teaser")).toBe(false);
  });
});

describe("early close", () => {
  it("records the live price as the result and posts only when switched on", async () => {
    const silent = await fixture("ACTIVE");
    await saveTelegramMessage(FREE, 501, silent.id, "signal");
    expect((await closeFromPanel(silent.public_id, 42, live(2655))).message).toContain("Nothing was posted");
    expect(await jobsFor(silent)).toEqual([]);

    await toggleExtra("early", 42);
    const signal = await fixture("ACTIVE");
    await saveTelegramMessage(FREE, 502, signal.id, "signal");
    const result = await closeFromPanel(signal.public_id, 42, live(2645.5));
    expect(result).toMatchObject({ ok: true });
    expect(result.message).toContain("-45 pips");
    const [job, ...more] = await jobsFor(signal);
    expect(more).toEqual([]);
    expect(job.kind).toBe("signal_result");
    expect(job.chats).toBe(String(FREE));
    expect(job.html).toContain("Signal closed early");
    expect(job.html).toContain("2645.50");
    expect(isPng(Buffer.from(job.photo!, "base64"))).toBe(true);
    const stat = (await loadClosedSignalStats()).find((row) => row.publicId === signal.public_id);
    expect(stat).toMatchObject({ outcome: "loss", pips: -45 });
    expect((await closeFromPanel(signal.public_id, 42, live(2700))).ok).toBe(false);
    expect(await jobsFor(signal)).toHaveLength(1);
  });
  it("does not close a running trade without a live price", async () => {
    const signal = await fixture("ACTIVE");
    expect((await closeFromPanel(signal.public_id, 42, async () => ({ mid: 2655, live: false }))).ok).toBe(false);
    expect((await closeFromPanel(signal.public_id, 42, async () => null)).ok).toBe(false);
    expect((await loadSignalByPublicId(signal.public_id))?.status).toBe("ACTIVE");
  });
  it("cancels a waiting signal without inventing a result", async () => {
    await toggleExtra("early", 42);
    const signal = await fixture("PENDING_ENTRY");
    await saveTelegramMessage(FREE, 503, signal.id, "signal");
    expect((await closeFromPanel(signal.public_id, 42, async () => null)).ok).toBe(true);
    const [job] = await jobsFor(signal);
    expect(job.html).toContain("Signal cancelled");
    expect(job.html).not.toContain("unavailable");
    expect((await loadClosedSignalStats()).some((row) => row.publicId === signal.public_id)).toBe(false);
  });
});

describe("VIP teaser", () => {
  const leaks = /2649|2650|2651|2640|2660|2670|2680|BUY|SELL|LONG|SHORT/;
  it("never contains a level or the side", async () => {
    const signal = { public_id: "TFX-20260101-0009", timeframe: "M15", reward_risk: "3" };
    expect(formatTeaserPost(signal, 3)).not.toMatch(leaks);
    expect(isPng(await renderTeaserCard(signal, 3))).toBe(true);
  });
  it("gives the free channel a preview, the VIP channel the levels, and the free channel only the ending", async () => {
    await setSetting("vip_channel_id", String(VIP));
    await setSetting("vip_teaser_enabled", true);
    await setSetting("signal_markets_public", ["BTCUSD"]);
    await setSetting("signal_markets_vip", ["XAUUSD", "BTCUSD"]);
    const signal = await fixture("PENDING_APPROVAL");
    const { persistCandlesForTest } = await import("./helpers/store-candles");
    await persistCandlesForTest();
    const posts: Array<{ chat: number; html: string; kind?: string }> = [];
    const transport: TelegramTransport = {
      sendMessage: async (chat, html, options) => { posts.push({ chat, html, kind: options?.channelPost }); return { messageId: 900 + posts.length }; },
      sendPhoto: async (chat, _photo, html, _name, options) => { posts.push({ chat, html, kind: options?.channelPost }); return { messageId: 900 + posts.length }; },
    };
    expect(await publishSignal(signal, transport)).toMatchObject({ published: true });
    const free = posts.filter((post) => post.chat === FREE);
    const vip = posts.filter((post) => post.chat === VIP);
    expect(free).toHaveLength(1);
    expect(free[0].kind).toBe("vip_teaser");
    expect(free[0].html).not.toMatch(leaks);
    expect(vip[0].html).toContain("2640.00");
    expect((await loadSignalMessages(signal.id)).map((row) => row.kind).sort()).toEqual(["signal", "signal_teaser"]);

    await sql("update signals set published_at = '2026-01-01T00:00:00Z' where id = $1", [signal.id]);
    const now = new Date("2026-01-01T03:00:00Z");
    await monitorOpenSignals({ now, candles: [candle({ openTime: "2026-01-01T01:00:00Z", open: 2650, high: 2652, low: 2649, close: 2651 })], transport });
    await monitorOpenSignals({ now, candles: [candle({ openTime: "2026-01-01T01:15:00Z", open: 2651, high: 2652, low: 2639, close: 2641 })], transport });
    const jobs = (await jobsFor(signal)).filter((job) => job.kind !== "signal");
    expect(jobs.map((job) => job.chats)).toEqual([String(VIP), `${VIP},${FREE}`]);
    expect(jobs[1].html).toContain("Stop loss reached");
  });
  it("leaves the public markets with their full signal in both channels", async () => {
    await setSetting("vip_channel_id", String(VIP));
    await setSetting("vip_teaser_enabled", true);
    await setSetting("signal_markets_public", ["XAUUSD"]);
    const signal = await fixture("PENDING_APPROVAL");
    const { persistCandlesForTest } = await import("./helpers/store-candles");
    await persistCandlesForTest();
    const kinds: string[] = [];
    await publishSignal(signal, { sendMessage: async (_chat, _html, options) => { kinds.push(String(options?.channelPost)); return { messageId: 950 + kinds.length }; } });
    expect(kinds).toEqual(["signal", "signal"]);
  });
  it("switches the three asked posts on once, and a later turn off stays off", async () => {
    expect(await switchOnAskedExtras()).toEqual(["early", "weekly"]);
    await toggleExtra("weekly", 42);
    await setSetting("vip_channel_id", String(VIP));
    await sql("update subscription_plans set stars_price = 5000, duration_days = 30 where code = 'vip_30d'");
    const later = await switchOnAskedExtras();
    if ((await teaserMissing()).length === 0) expect(later).toEqual(["teaser"]);
    expect(await extraEnabled("weekly")).toBe(false);
    expect(await extraEnabled("early")).toBe(true);
    expect(await switchOnAskedExtras()).toEqual([]);
  });
  it("lets all strategies signal once, and keeps the owner's later choice", async () => {
    await sql("delete from system_settings where key in ('reward_check_target','all_strategies_asked_on')");
    expect(await switchOnAskedStrategies()).toBe(true);
    expect((await loadSignalSettings()).rewardTarget).toBe("tp2");
    await setSetting("reward_check_target", "tp1");
    expect(await switchOnAskedStrategies()).toBe(false);
    expect((await loadSignalSettings()).rewardTarget).toBe("tp1");
  });
  it("locks open levels in the bot for free users only", async () => {
    await setSetting("vip_channel_id", String(VIP));
    const signal = await fixture("ACTIVE");
    const freeUser = await upsertTelegramUser({ telegramUserId: 779001, firstName: "Free" });
    const vipUser = await upsertTelegramUser({ telegramUserId: 779002, firstName: "Vip" });
    await grantUserVip(779002, 42);
    const as = (userId: string, telegramUserId: number, owner = false): ScreenContext => ({ userId, telegramUserId, firstName: "A", locale: "en", owner, signalId: signal.public_id });
    const text = async (screen: string, ctx: ScreenContext) => JSON.stringify({ ...(await buildScreen(screen, ctx)), photo: null });
    expect(await text("signals.detail", as(freeUser.id, 779001))).toContain("2640.00");
    await setSetting("vip_teaser_enabled", true);
    await setSetting("signal_markets_public", ["BTCUSD"]);
    await setSetting("signal_markets_vip", ["XAUUSD", "BTCUSD"]);
    for (const screen of ["signals.detail", "signals.today"]) expect(await text(screen, as(freeUser.id, 779001))).not.toMatch(/2640\.00|2660\.00|2670\.00|LONG/);
    expect(await text("signals.detail", as(vipUser.id, 779002))).toContain("2640.00");
    expect(await text("signals.detail", as(freeUser.id, 779001, true))).toContain("2640.00");
    await closeFromPanel(signal.public_id, 42, live(2655));
    expect(await text("signals.detail", as(freeUser.id, 779001))).toContain("2640.00");
  });
});

describe("weekly results", () => {
  // Sunday 11 January 2026, 11 AM IST.
  const sunday = new Date("2026-01-11T05:30:00Z");
  it("covers Sunday to Saturday in IST", () => {
    const week = finishedWeek(sunday);
    expect(new Date(week.start).toISOString()).toBe("2026-01-03T18:30:00.000Z");
    expect(new Date(week.end).toISOString()).toBe("2026-01-10T18:30:00.000Z");
    expect(week.label).toBe("4 Jan to 10 Jan");
  });
  it("posts once, on Sunday, with the losses and only signals that channel received", async () => {
    const close = async (id: string, at: string, pips: number, r: number, channel: number) => {
      const signal = await fixture("ACTIVE");
      await sql("update signals set status = $2, closed_at = $3, exit_price = 2650, pips = $4, r_multiple = $5 where id = $1", [signal.id, pips < 0 ? "STOP_LOSS_HIT" : "CLOSED", at, pips, r]);
      await saveTelegramMessage(channel, Number(id), signal.id, "signal");
      return signal.public_id;
    };
    const win = await close("601", "2026-01-05T10:00:00Z", 100, 1, FREE);
    const loss = await close("602", "2026-01-06T10:00:00Z", -150, -1, FREE);
    const other = await close("603", "2026-01-07T10:00:00Z", 300, 3, -1007999);
    const old = await close("604", "2026-01-02T10:00:00Z", 500, 3, FREE);
    expect(await maybeQueueWeeklyResults(sunday)).toEqual({ queued: 0 });
    await toggleExtra("weekly", 42);
    expect(await maybeQueueWeeklyResults(new Date("2026-01-12T05:30:00Z"))).toEqual({ queued: 0 });
    expect(await maybeQueueWeeklyResults(sunday)).toEqual({ queued: 2 });
    expect(await maybeQueueWeeklyResults(sunday)).toEqual({ queued: 0 });
    const job = await sqlOne<{ html: string; photo: string }>(
      "select j.payload->>'html' as html, j.payload->>'photoBase64' as photo from broadcast_jobs j join broadcast_recipients r on r.job_id = j.id where j.payload->>'publicId' = 'week-2026-01-10' and r.chat_id = $1", [FREE]);
    expect(job!.html).toContain(win);
    expect(job!.html).toContain(loss);
    expect(job!.html).not.toContain(other);
    expect(job!.html).not.toContain(old);
    expect(job!.html).toContain("<code>-50</code>");
    expect(job!.html).toContain("<code>50%</code>");
    expect(isPng(Buffer.from(job!.photo, "base64"))).toBe(true);
    expect(isPng(await renderWeeklyCard("empty", []))).toBe(true);
    await drainBroadcastQueue({ sendMessage: async () => ({ messageId: 1 }) }, { spacingMs: 0 });
  });
});

describe("price alerts by buttons", () => {
  it("offers round levels on both sides of the price", () => {
    expect(alertChoices(2652.3).map((choice) => `${choice.side} ${choice.price}`)).toEqual([
      "above 2660", "above 2675", "above 2700", "above 2750", "below 2640", "below 2625", "below 2600", "below 2550",
    ]);
    expect(alertChoices(Number.NaN)).toEqual([]);
    expect(parseAlertChoice("alp:set:above:2660")).toEqual({ side: "above", price: 2660 });
    expect(parseAlertChoice("alp:set:above:0")).toBeNull();
    expect(parseAlertChoice("alp:set:above:1;drop")).toBeNull();
  });
  it("saves one alert per level, refuses a passed level and too many, and removes only your own", async () => {
    const me = await upsertTelegramUser({ telegramUserId: 779101, firstName: "Me" });
    const other = await upsertTelegramUser({ telegramUserId: 779102, firstName: "Other" });
    expect(await savePriceAlert(me.id, { side: "above", price: 2660 }, 2650)).toBe("saved");
    expect(await savePriceAlert(me.id, { side: "above", price: 2660 }, 2650)).toBe("exists");
    expect(await savePriceAlert(me.id, { side: "above", price: 2640 }, 2650)).toBe("crossed");
    const row = await sqlOne<{ id: string }>("select id::text as id from price_alerts where user_id = $1", [me.id]);
    expect(await removePriceAlert(other.id, row!.id)).toBe(false);
    const list = await buildScreen("signals.alerts", { userId: me.id, telegramUserId: 779101, firstName: "Me", locale: "en", owner: false });
    expect(list.html).toContain("2660.00");
    expect(list.buttons.flat().map((button) => button.callback_data)).toEqual(expect.arrayContaining(["alp:new", `alp:del:${row!.id}`]));
    for (let i = 1; i < MAX_ACTIVE_ALERTS; i += 1) await savePriceAlert(me.id, { side: "above", price: 2660 + i * 5 }, 2650);
    expect(await savePriceAlert(me.id, { side: "below", price: 2600 }, 2650)).toBe("full");
    expect(await removePriceAlert(me.id, row!.id)).toBe(true);
    expect(await removePriceAlert(me.id, row!.id)).toBe(false);
  });
});
