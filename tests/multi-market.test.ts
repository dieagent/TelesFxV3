import { Bot } from "grammy";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildStrategyContext, evaluateBreakoutRetest, evaluateTrendContinuation, type SetupProposal } from "@/lib/analysis/setups";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import type { Timeframe } from "@/lib/config";
import { sql, sqlOne } from "@/lib/db";
import { runMarkets } from "@/lib/jobs/markets";
import { fetchMarketQuote, storeCandles } from "@/lib/market/feed";
import { DEFAULT_PUBLIC, DEFAULT_VIP, loadMarketLists, marketSpec, saveMarketLists } from "@/lib/market/instruments";
import { loadMarketStates, saveMarketStates, type MarketStates } from "@/lib/market/state";
import { loadStoredCandles } from "@/lib/market/store";
import type { Candle } from "@/lib/market/types";
import { validateCandles } from "@/lib/market/validate";
import { grantVip } from "@/lib/membership/ledger";
import { loadCommercialSettings } from "@/lib/membership/settings";
import { buildScreen, type ScreenContext } from "@/lib/nav/screens";
import { loadAutomationState } from "@/lib/signals/automation";
import { applyPublicChoice, extraEnabled, openLevelsLock, PUBLIC_CHOICE } from "@/lib/signals/extras";
import { monitorOpenSignals } from "@/lib/signals/monitor";
import { loadLedger, tradeResult, usdRate, type TradeResult } from "@/lib/signals/profit";
import { destinationChats, publishSignal, publishSignalUpdate } from "@/lib/signals/publisher";
import { setSetting, SIGNAL_SETTING_DEFAULTS } from "@/lib/signals/settings";
import { persistClosedMetrics } from "@/lib/signals/stats";
import { createSignalFromProposal, loadSignalByPublicId, loadSignalMessages, saveTelegramMessage, type SignalRow } from "@/lib/signals/store";
import { upsertTelegramUser } from "@/lib/users";
import { accuracyScreen, ledgerScreen, NEW_RULES_SINCE, rulesScreen, startBothChannels, startProblems, toggleMarket, type ChannelInfo } from "@/owner-panel/markets";
import { candle, series } from "./helpers/candles";

const PUBLIC = -1008001;
const VIP = -1008002;
const OWNER = 42;
const MIN = 60_000;
/** Wednesday, 10 AM in New York: every market is open. */
const WEDNESDAY = new Date("2026-01-14T15:00:00Z");
const SATURDAY = new Date("2026-01-17T15:00:00Z");
const STEP: Record<string, number> = { "5m": 5 * MIN, "15m": 15 * MIN, "1h": 60 * MIN, "4h": 240 * MIN, "1d": 1440 * MIN };

// ---- market feed mock ----
type Feed = { mid: number; spread?: number; stale?: boolean; state?: string; ageMs?: number; fail?: boolean; trend?: boolean; dayBreak?: boolean };
const PRICES: Record<string, number> = {
  XAUUSD: 2650, BTCUSD: 95000, BTCUSDT: 95010, USTEC: 21000, ETHUSD: 3300, ETHUSDT: 3301, EURUSD: 1.1, GBPUSD: 1.25, USDJPY: 156.25,
  US30: 43000, XAGUSD: 30, XAGUSDT: 30.01, US500: 5900, USOIL: 72, GBPJPY: 213, AUDUSD: 0.62, USDCAD: 1.44, USDCHF: 0.91,
};
let feeds: Record<string, Feed> = {};
let clock = WEDNESDAY;
let requests: string[] = [];
const realFetch = globalThis.fetch;

/** An up trend in steps, ending in a small pullback on M15 and a rising M5 candle. */
function trendBars(mid: number, frame: string, count: number) {
  const unit = mid * ({ "5m": 0.00016, "15m": 0.00032, "1h": 0.0008, "4h": 0.0016, "1d": 0.0032 }[frame] ?? 0.0003);
  const phase = { "15m": 4, "5m": 10 }[frame] ?? 0;
  const raw = (i: number) => { const k = (i + phase) % 16; return Math.floor((i + phase) / 16) * 4 + (k <= 10 ? k : 20 - k); };
  const price = (i: number) => mid + (raw(i) - raw(count - 1)) * unit;
  return Array.from({ length: count }, (_, i) => ({ open: price(Math.max(0, i - 1)), close: price(i), wick: unit * 0.2 }));
}
/** Quiet candles in which no strategy finds a setup. */
const quietBars = (mid: number, count: number) => Array.from({ length: count }, () => ({ open: mid, close: mid, wick: mid * 0.0002 }));

function bars(feed: Feed, frame: string, count: number, now: Date) {
  const last = Math.floor(now.getTime() / STEP[frame]) * STEP[frame] - STEP[frame];
  // A quiet range 2% lower, left by the last finished daily candle.
  const broken = feed.dayBreak && frame === "1d" ? [...quietBars(feed.mid * 0.98, count - 1), { open: feed.mid * 0.98, close: feed.mid, wick: 0 }] : null;
  return (broken ?? (feed.trend ? trendBars(feed.mid, frame, count) : quietBars(feed.mid, count))).map((bar, i) => ({
    openTime: new Date(last - (count - 1 - i) * STEP[frame]).toISOString(),
    open: bar.open, close: bar.close, high: Math.max(bar.open, bar.close) + bar.wick, low: Math.min(bar.open, bar.close) - bar.wick,
    volume: 1, tickVolume: 1, isOpen: false,
  }));
}
function mockFetch(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const reply = (data: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } }));
  if (url.hostname !== "biquote.io") return reply({ error: "blocked in tests" }, 404);
  requests.push(url.pathname);
  if (url.pathname === "/api/calendar") return reply([]);
  const [, symbol, ohlc] = url.pathname.match(/^\/api\/([A-Z0-9]+)(\/ohlc)?$/) ?? [];
  const feed = symbol ? feeds[symbol] : undefined;
  if (!feed || feed.fail) return reply({ error: "no feed" }, feed ? 500 : 404);
  if (ohlc) return reply({ bars: bars(feed, url.searchParams.get("interval")!, Number(url.searchParams.get("limit")), clock) });
  const half = (feed.spread ?? feed.mid * 0.00001) / 2;
  return reply({ symbol, bid: feed.mid - half, ask: feed.mid + half, mid: feed.mid, timestamp: new Date(clock.getTime() - (feed.ageMs ?? 1000)).toISOString(), source: "fixture", stale: feed.stale ?? false, marketState: feed.state ?? "open" });
}
const asked = (symbol: string, kind: "quote" | "ohlc") => requests.filter((path) => path === `/api/${marketSpec(symbol).feed}${kind === "ohlc" ? "/ohlc" : ""}`).length;

// ---- signal fixtures ----
const start = () => saveMarketLists({ public: DEFAULT_PUBLIC, vip: DEFAULT_VIP }, OWNER);
type Levels = Pick<SetupProposal, "entry" | "stopLoss" | "tp1" | "tp2"> & { tp3?: number | null; direction?: "LONG" | "SHORT"; evidence?: Record<string, unknown> };
const YEN: Levels = { entry: 213.457, stopLoss: 212.957, tp1: 213.957, tp2: 214.457, tp3: 214.957 };
async function makeSignal(symbol: string, levels: Levels, status: SignalRow["status"] = "PENDING_APPROVAL"): Promise<SignalRow> {
  const pad = marketSpec(symbol).pip * 2;
  const signal = await createSignalFromProposal({
    symbol, proposalId: null, status, summary: "notes", commentarySource: "template", providerCode: "biquote",
    dataTimestamp: "2026-01-14T15:00:00Z", expiresAt: "2030-01-01T00:00:00Z",
    proposal: {
      strategyCode: "trend_continuation", direction: "LONG", timeframe: "M15", tp3: null, rewardRisk: 2, confidence: 70, invalidation: "structure break", reasonCodes: [], evidence: {},
      entryZoneLow: levels.entry - pad, entryZoneHigh: levels.entry + pad, ...levels,
    },
  });
  if (status !== "PENDING_APPROVAL") await sql("update signals set published_at = now() where id = $1", [signal.id]);
  return (await loadSignalByPublicId(signal.public_id))!;
}
let messageId = 5000;
const post = (signal: SignalRow, ...chats: number[]) => Promise.all(chats.map((chat) => saveTelegramMessage(chat, ++messageId, signal.id, "signal")));
async function close(signal: SignalRow, exit: number, status: string) {
  await sql("update signals set status = $2 where id = $1", [signal.id, status]);
  await persistClosedMetrics(signal.id, signal.direction, Number(signal.entry), Number(signal.stop_loss), exit, status);
}
const storedResult = async (signal: SignalRow) => (await sqlOne<{ result: TradeResult }>("select source_evidence->'result' as result from signals where id = $1", [signal.id]))!.result;
const logs = (signal: SignalRow, category = "signals") => sql<{ body: string }>("select body from owner_log_queue where category = $1 and body like $2 order by id", [category, `%${signal.public_id}%`]);
const m15 = (symbol: string, mid: number, count = 40): Candle[] =>
  series({ timeframe: "M15", count, start: mid, step: mid * 0.0001, startTime: "2026-01-14T00:00:00Z", intervalMs: 15 * MIN, wick: mid * 0.0002 }).map((row) => ({ ...row, symbol, provider: "biquote" }));
type Post = { chat: number; html: string };
function recorder(posts: Post[], broken: number[] = []): TelegramTransport {
  const send = async (chat: number, html: string) => {
    if (broken.includes(chat)) throw new Error("chat not found");
    posts.push({ chat, html });
    return { messageId: ++messageId };
  };
  return { sendMessage: send, sendPhoto: (chat, _photo, html) => send(chat, html) };
}
const state = (price: number, live = true): MarketStates[string] => ({ price, at: new Date().toISOString(), live, note: "Feed is good", checkedAt: new Date().toISOString() });

beforeAll(() => { globalThis.fetch = mockFetch as typeof fetch; });
afterAll(() => { globalThis.fetch = realFetch; });
beforeEach(async () => {
  feeds = Object.fromEntries(Object.entries(PRICES).map(([symbol, mid]) => [symbol, { mid }]));
  clock = WEDNESDAY;
  requests = [];
  await sql(`delete from system_settings where key in ('signal_markets_public','signal_markets_vip','market_state','calculation_lots','vip_teaser_enabled',
    'session_cards_enabled','event_alerts_enabled','reward_check_target','vip_stars_price','min_stop_atr','strategies_off','public_charts_chosen')`);
  await sql("update signals set status = 'CANCELLED', closed_at = coalesce(closed_at, now())");
  await sql("delete from market_candles");
  await setSetting("signal_channel_id", String(PUBLIC));
  await setSetting("vip_channel_id", String(VIP));
  await setSetting("publication_enabled", true);
  await setSetting("signal_publish_mode", "auto");
  await setSetting("kill_switch", false);
});

describe("market lists", () => {
  it("stays gold only until the owner starts", async () => {
    expect(await loadMarketLists()).toEqual({ started: false, public: ["XAUUSD"], vip: ["XAUUSD"] });
    expect(await destinationChats("XAUUSD")).toEqual({ all: [PUBLIC, VIP], teaser: null });
    expect((await destinationChats("BTCUSD")).all).toEqual([]);
  });
  it("creates every instrument once and gives 8 public and 15 VIP markets", async () => {
    await start();
    await start();
    const lists = await loadMarketLists();
    expect(lists.started).toBe(true);
    expect(lists.public).toHaveLength(8);
    expect(lists.vip).toHaveLength(15);
    expect(lists.public).toEqual(expect.arrayContaining(["BTCUSD", "XAUUSD", "NAS100"]));
    expect(lists.public.every((symbol) => lists.vip.includes(symbol))).toBe(true);
    const rows = await sql<{ symbol: string; digits: number }>("select symbol, price_precision::int as digits from instruments where symbol = any($1::text[])", [DEFAULT_VIP]);
    expect(rows).toHaveLength(15);
    expect(rows.find((row) => row.symbol === "GBPJPY")?.digits).toBe(3);
  });
});

describe("the short public list", () => {
  it("waits for the start, is set once and leaves VIP and later panel changes alone", async () => {
    expect(await applyPublicChoice()).toBe(false);
    expect((await loadMarketLists()).started).toBe(false);
    await start();
    expect(await applyPublicChoice()).toBe(true);
    expect(await loadMarketLists()).toEqual({ started: true, public: PUBLIC_CHOICE, vip: DEFAULT_VIP });
    await toggleMarket("ETHUSD", OWNER); // VIP to off
    await toggleMarket("ETHUSD", OWNER); // off to public and VIP
    expect(await applyPublicChoice()).toBe(false);
    expect((await loadMarketLists()).public).toContain("ETHUSD");
  });
  it("sends new signals of a removed chart to VIP only, and still posts the result of an open one in public", async () => {
    await start();
    const running = await makeSignal("EURUSD", { entry: 1.1, stopLoss: 1.099, tp1: 1.101, tp2: 1.102 }, "ACTIVE");
    await post(running, PUBLIC, VIP);
    await applyPublicChoice();
    expect(await destinationChats("EURUSD")).toEqual({ all: [VIP], teaser: PUBLIC });
    expect(await destinationChats("NAS100")).toEqual({ all: [PUBLIC, VIP], teaser: null });
    await close(running, 1.099, "STOP_LOSS_HIT");
    const ended = (await loadSignalByPublicId(running.public_id))!;
    expect(await publishSignalUpdate(ended, "STOP_LOSS_HIT", 1.099, null, `stop:${running.public_id}`)).toBe(true);
    const chats = await sql<{ chat: string }>("select d.chat_id::text as chat from broadcast_recipients d join broadcast_jobs j on j.id = d.job_id where j.payload->>'signalId' = $1", [running.id]);
    expect(chats.map((row) => Number(row.chat)).sort()).toEqual([PUBLIC, VIP].sort());
  });
});

describe("where a signal goes", () => {
  beforeEach(start);
  it("sends public markets to both channels and VIP markets to the VIP channel only", async () => {
    expect(await destinationChats("BTCUSD")).toEqual({ all: [PUBLIC, VIP], teaser: null });
    expect(await destinationChats("GBPJPY")).toEqual({ all: [VIP], teaser: PUBLIC });
  });
  it("posts a GBPJPY signal once, to VIP, with its own name and decimals", async () => {
    await storeCandles("GBPJPY", m15("GBPJPY", 213));
    const signal = await makeSignal("GBPJPY", YEN);
    const posts: Post[] = [];
    expect(await publishSignal(signal, recorder(posts))).toMatchObject({ published: true });
    expect(posts.map((row) => row.chat)).toEqual([VIP]);
    expect(posts[0].html).toContain("GBPJPY");
    expect(posts[0].html).not.toContain("XAUUSD");
    for (const level of ["212.957", "213.957", "214.457", "214.957", "213.437", "213.477"]) expect(posts[0].html).toContain(`${level}`);
    expect((await loadSignalByPublicId(signal.public_id))?.status).toBe("PENDING_ENTRY");
    await publishSignal((await loadSignalByPublicId(signal.public_id))!, recorder(posts));
    expect(posts).toHaveLength(1);
  });
  it.each([["public", PUBLIC, VIP], ["VIP", VIP, PUBLIC]])("keeps going and tracks the signal when the %s channel fails", async (_name, broken, working) => {
    await storeCandles("BTCUSD", m15("BTCUSD", 95000));
    const signal = await makeSignal("BTCUSD", { entry: 95000, stopLoss: 94000, tp1: 96000, tp2: 97000 });
    const posts: Post[] = [];
    expect(await publishSignal(signal, recorder(posts, [broken]))).toMatchObject({ published: true });
    expect(posts.map((row) => row.chat)).toEqual([working]);
    expect((await loadSignalMessages(signal.id)).map((row) => Number(row.chat_id))).toEqual([working]);
    const after = await loadSignalByPublicId(signal.public_id);
    expect(after?.status).toBe("PENDING_ENTRY");
    expect(after?.published_at).toBeTruthy();
    expect((await logs(signal, "errors"))[0].body).toContain(String(broken));
  });
});

describe("price feed", () => {
  const quote = (symbol: string, now = clock) => fetchMarketQuote(marketSpec(symbol), now);
  it("accepts a fresh price", async () => {
    feeds.EURUSD.spread = 0.0001;
    const result = await quote("EURUSD");
    expect(result).toMatchObject({ live: true, disagreement: false, reason: "", quote: { symbol: "EURUSD", mid: 1.1, stale: false } });
    expect(result.quote.spread).toBeCloseTo(0.0001, 8);
  });
  it.each<[string, Partial<Feed>, string]>([
    ["old", { ageMs: 3 * MIN }, "Price is delayed"],
    ["marked stale", { stale: true }, "Price is delayed"],
    ["from a closed market", { state: "closed" }, "Market closed"],
  ])("does not call a price live when it is %s", async (_name, change, reason) => {
    Object.assign(feeds.EURUSD, change);
    expect(await quote("EURUSD")).toMatchObject({ live: false, reason, quote: { stale: true } });
  });
  it("closes forex on the weekend but not crypto", async () => {
    clock = SATURDAY;
    expect(await quote("EURUSD")).toMatchObject({ live: false, reason: "Market closed" });
    expect(await quote("BTCUSD")).toMatchObject({ live: true, reason: "" });
    clock = new Date("2026-01-18T22:30:00Z"); // Sunday 5:30 PM New York
    expect((await quote("EURUSD")).live).toBe(true);
    expect((await quote("NAS100")).live).toBe(false);
  });
  it("notices when the second source shows another price", async () => {
    expect((await quote("BTCUSD")).disagreement).toBe(false);
    feeds.BTCUSDT.mid = 96000;
    expect((await quote("BTCUSD")).disagreement).toBe(true);
    feeds.BTCUSDT.fail = true;
    expect(await quote("BTCUSD")).toMatchObject({ live: true, disagreement: false });
  });
  it("refuses an unusable quote", async () => {
    feeds.EURUSD.spread = -0.01;
    await expect(quote("EURUSD")).rejects.toThrow(/not usable/);
  });
});

describe("stored candles", () => {
  it("keeps markets apart and does not duplicate", async () => {
    await start();
    await storeCandles("GBPJPY", m15("GBPJPY", 213, 10));
    await storeCandles("EURUSD", m15("EURUSD", 1.1, 6));
    await storeCandles("GBPJPY", m15("GBPJPY", 214, 10));
    const yen = await loadStoredCandles("M15", 100, undefined, "GBPJPY");
    const euro = await loadStoredCandles("M15", 100, undefined, "EURUSD");
    expect(yen).toHaveLength(10);
    expect(yen[0]).toMatchObject({ symbol: "GBPJPY", provider: "biquote", open: 214, openTime: "2026-01-14T00:00:00.000Z" });
    expect(euro).toHaveLength(6);
    expect(euro[0].open).toBe(1.1);
    expect(await loadStoredCandles("M15", 100)).toEqual([]);
  });
});

describe("candle gaps", () => {
  const at = (timeframe: Timeframe, ...times: string[]) => validateCandles(times.map((openTime) => candle({ openTime, timeframe, open: 10, high: 11, low: 9, close: 10 })), timeframe);
  it("accepts the daily 5 PM New York pause in winter and summer", () => {
    expect(at("M5", "2026-01-14T21:50:00Z", "2026-01-14T21:55:00Z", "2026-01-14T23:00:00Z")).toEqual([]);
    expect(at("M15", "2026-07-15T20:30:00Z", "2026-07-15T20:45:00Z", "2026-07-15T22:00:00Z")).toEqual([]);
  });
  it("still reports a real gap in the middle of the day", () => {
    expect(at("M5", "2026-01-14T15:00:00Z", "2026-01-14T16:05:00Z")).toEqual(["gap before 2026-01-14T16:05:00Z"]);
    expect(at("M15", "2026-01-14T15:00:00Z", "2026-01-14T16:15:00Z")).toHaveLength(1);
  });
  it("reports a pause that lasts too long", () => {
    expect(at("M5", "2026-01-14T21:55:00Z", "2026-01-15T01:00:00Z")).toHaveLength(1);
  });
});

describe("calculated profit", () => {
  const plan = (symbol: string, spread: number | null = null, lots = 1) => ({ lots, contract: marketSpec(symbol).contract, spread });
  const trade = (symbol: string, direction: "LONG" | "SHORT", entry: number, exit: number, spread: number | null, states: MarketStates = {}) => {
    const market = marketSpec(symbol);
    return tradeResult({ market, direction, entry, exit, plan: plan(symbol, spread), rate: usdRate(market, exit, states) });
  };
  it("counts long and short, and takes the spread off", () => {
    expect(trade("EURUSD", "LONG", 1.1, 1.101, null)).toMatchObject({ gross: 100, cost: 0, net: 100, rate: 1 });
    expect(trade("EURUSD", "LONG", 1.1, 1.101, 0.0001)).toMatchObject({ gross: 100, cost: 10, net: 90 });
    expect(trade("EURUSD", "SHORT", 1.1, 1.101, 0.0001)).toMatchObject({ gross: -100, cost: 10, net: -110 });
    expect(trade("XAUUSD", "SHORT", 2650, 2640, 0.3)).toMatchObject({ gross: 1000, cost: 30, net: 970 });
  });
  it("changes yen to dollars with the right rate, or gives no number", () => {
    expect(trade("USDJPY", "SHORT", 157.5, 156.25, null, { USDJPY: state(100) })).toMatchObject({ gross: 800, net: 800, rate: 1 / 156.25 });
    expect(trade("GBPJPY", "LONG", 213, 213.5, 0.02, { USDJPY: state(156.25) })).toMatchObject({ gross: 320, cost: 12.8, net: 307.2 });
    expect(trade("GBPJPY", "LONG", 213, 213.5, 0.02)).toMatchObject({ gross: null, cost: null, net: null, rate: null });
  });
  it("stores the result with the market's pip size and keeps the first rate", async () => {
    await start();
    await saveMarketStates({ USDJPY: state(156.25) });
    const signal = await makeSignal("GBPJPY", { ...YEN, entry: 213, stopLoss: 212.5, evidence: { trade: { lots: 1, contract: 100_000, spread: 0.02 } } }, "ACTIVE");
    await close(signal, 213.5, "CLOSED");
    expect(await loadSignalByPublicId(signal.public_id)).toMatchObject({ outcome: "win", source_evidence: { trade: { spread: 0.02 } } });
    const row = await sqlOne<{ pips: string; r: string }>("select pips::text, r_multiple::text as r from signals where id = $1", [signal.id]);
    expect([Number(row!.pips), Number(row!.r)]).toEqual([50, 1]);
    expect(await storedResult(signal)).toMatchObject({ lots: 1, gross: 320, cost: 12.8, net: 307.2 });
    await saveMarketStates({ USDJPY: state(100) });
    expect((await loadLedger()).find((item) => item.publicId === signal.public_id)?.result?.net).toBe(307.2);
    const euro = await makeSignal("EURUSD", { entry: 1.1, stopLoss: 1.099, tp1: 1.101, tp2: 1.102 }, "ACTIVE");
    await close(euro, 1.099, "STOP_LOSS_HIT");
    expect(await sqlOne<{ pips: number; outcome: string }>("select pips::float8 as pips, outcome from signals where id = $1", [euro.id])).toEqual({ pips: -10, outcome: "loss" });
  });
  it("tells the owner once when the last target ends a signal", async () => {
    await start();
    const signal = await makeSignal("EURUSD", { entry: 1.1, stopLoss: 1.099, tp1: 1.101, tp2: 1.102, tp3: 1.103 }, "ACTIVE");
    await sql("update signals set published_at = '2026-01-14T00:00:00Z' where id = $1", [signal.id]);
    await post(signal, VIP);
    await monitorOpenSignals({ now: WEDNESDAY, candles: [candle({ symbol: "EURUSD", openTime: "2026-01-14T01:00:00Z", open: 1.1005, high: 1.1035, low: 1.1004, close: 1.1032 })] });
    const after = await loadSignalByPublicId(signal.public_id);
    expect(after).toMatchObject({ status: "CLOSED", outcome: "win" });
    expect(await storedResult(signal)).toMatchObject({ gross: 300, net: 300 });
    expect((await logs(signal)).filter((row) => row.body.includes(" ended: "))).toHaveLength(1);
  });
});

describe("reward rule", () => {
  const frames = (): Partial<Record<Timeframe, Candle[]>> => Object.fromEntries(([["D1", "1d"], ["H4", "4h"], ["H1", "1h"], ["M15", "15m"], ["M5", "5m"]] as const)
    .map(([timeframe, interval]) => [timeframe, bars({ mid: 1.25, trend: true }, interval, 220, WEDNESDAY).map((bar) => candle({ timeframe, ...bar }))]));
  const settings = (rewardTarget: "tp1" | "tp2") => ({ ...SIGNAL_SETTING_DEFAULTS, minRewardRisk: 1.5, digits: 5, minZonePad: 0.0002, rewardTarget });
  it("refuses a 1R first target when TP1 is checked and accepts it when TP2 is checked", () => {
    const first = evaluateTrendContinuation(buildStrategyContext(frames(), settings("tp1"), WEDNESDAY));
    expect(first).toMatchObject({ status: "no_trade", proposal: null, reasons: ["reward_risk_below_minimum"] });
    const { proposal } = evaluateTrendContinuation(buildStrategyContext(frames(), settings("tp2"), WEDNESDAY));
    expect(proposal).toMatchObject({ direction: "LONG", rewardRisk: 2 });
    const risk = proposal!.entry - proposal!.stopLoss;
    expect(risk).toBeGreaterThan(0);
    expect(proposal!.tp1 - proposal!.entry).toBeCloseTo(risk, 4);
    expect(proposal!.tp2 - proposal!.entry).toBeCloseTo(risk * 2, 4);
  });
  it("lets the breakout strategy find a closed break and a held retest", () => {
    const flat = (timeframe: Timeframe, count: number, step: number, price = 100.5) => Array.from({ length: count }, (_, i) =>
      candle({ timeframe, openTime: new Date(WEDNESDAY.getTime() - (count - i) * step).toISOString(), open: price - 0.1, close: price + 0.1, high: price + 0.5, low: price - 0.5 }));
    const h1 = flat("H1", 40, 60 * MIN);
    Object.assign(h1[38], { open: 100.6, high: 102.2, low: 100.5, close: 102 });
    Object.assign(h1[39], { open: 102, high: 102.1, low: 100.9, close: 101.8 });
    const candles = { H1: h1, M15: flat("M15", 40, 15 * MIN), M5: flat("M5", 40, 5 * MIN, 101.8) };
    expect(evaluateBreakoutRetest(buildStrategyContext(candles, settings("tp2"), WEDNESDAY))).toMatchObject({ status: "setup", reasons: ["H1_BULL_BREAK", "RETEST_HELD", "M5_CONFIRM_LONG"], proposal: { direction: "LONG" } });
  });
});

describe("VIP-only levels in the bot", () => {
  it("locks them for free users only", async () => {
    await start();
    const free = await upsertTelegramUser({ telegramUserId: 881001, firstName: "Free" });
    const member = await upsertTelegramUser({ telegramUserId: 881002, firstName: "Member" });
    await grantVip({ userId: member.id, actorTelegramId: OWNER, durationDays: 30 });
    const locked = await openLevelsLock({ userId: free.id, owner: false });
    expect([locked("GBPJPY"), locked("USOIL"), locked("BTCUSD"), locked("XAUUSD"), locked(null)]).toEqual([true, true, false, false, false]);
    for (const user of [{ userId: free.id, owner: true }, { userId: member.id, owner: false }]) {
      const lock = await openLevelsLock(user);
      expect(DEFAULT_VIP.some((symbol) => lock(symbol))).toBe(false);
    }

    const vipOnly = await makeSignal("GBPJPY", YEN, "ACTIVE");
    const open = await makeSignal("EURUSD", { entry: 1.12345, stopLoss: 1.12245, tp1: 1.12445, tp2: 1.12545 }, "ACTIVE");
    const text = async (name: string, userId: string, telegramUserId: number, signal: SignalRow) => {
      const ctx: ScreenContext = { userId, telegramUserId, firstName: "A", locale: "en", owner: false, signalId: signal.public_id };
      return JSON.stringify({ ...(await buildScreen(name, ctx)), photo: null });
    };
    const secret = /213\.4|212\.957|213\.957|214\.457|214\.957/;
    const today = await text("signals.today", free.id, 881001, vipOnly);
    expect(today).not.toMatch(secret);
    expect(today).toContain("1.12345");
    expect(today).toContain("VIP only");
    expect(today).not.toContain(`sig:open:${vipOnly.public_id}`);
    const detail = await text("signals.detail", free.id, 881001, vipOnly);
    expect(detail).not.toMatch(secret);
    expect(detail).toContain("vip:plans");
    expect(await text("signals.detail", free.id, 881001, open)).toContain("1.12245");
    expect(await text("signals.today", member.id, 881002, vipOnly)).toContain("213.457");
    expect(await text("signals.detail", member.id, 881002, vipOnly)).toContain("212.957");
    // With no public signal next to it the screen takes another path.
    await sql("update signals set status = 'CANCELLED', closed_at = now() where id = $1", [open.id]);
    const alone = await text("signals.today", free.id, 881001, vipOnly);
    expect(alone).toContain("GBPJPY");
    expect(alone).not.toMatch(secret);
  });
});

describe("owner panel", () => {
  const cells = (html: string, label: string) => {
    const row = html.match(new RegExp(`<tr><td>${label.replace(/[/]/g, "\\/")}</td>(.*?)</tr>`))?.[1] ?? "";
    return [...row.matchAll(/<td>(.*?)<\/td>/g)].map((match) => match[1]);
  };
  const EUR: Levels = { entry: 1.1, stopLoss: 1.099, tp1: 1.101, tp2: 1.102 };
  it("counts accuracy for each channel on its own", async () => {
    await start();
    const win = await makeSignal("EURUSD", EUR, "ACTIVE");
    await post(win, PUBLIC, VIP);
    await close(win, 1.102, "CLOSED");
    const loss = await makeSignal("AUDUSD", { entry: 0.62, stopLoss: 0.619, tp1: 0.621, tp2: 0.622 }, "ACTIVE");
    await post(loss, VIP);
    await close(loss, 0.619, "STOP_LOSS_HIT");
    await post(await makeSignal("EURUSD", EUR, "ACTIVE"), PUBLIC, VIP);
    const { html } = await accuracyScreen();
    expect(cells(html, "Accuracy")).toEqual(["100% (1, too few)", "50% (2, too few)"]);
    expect(cells(html, "Signals sent")).toEqual(["2", "3"]);
    expect(cells(html, "Running")).toEqual(["1", "1"]);
    expect(cells(html, "Wins")).toEqual(["1", "1"]);
    expect(cells(html, "Losses")).toEqual(["0", "1"]);
    expect(cells(html, "Calculated P/L")).toEqual(["+$200.00", "+$100.00"]);
    expect(html.split("Public, by chart")[1].split("VIP, by strategy")[0]).not.toContain("AUDUSD");
    for (const name of ["Trend", "Pullback", "Breakout", "Liquidity sweep", "Range"]) expect(html.split("VIP, by strategy")[1]).toContain(`<td>${name}</td>`);
  });
  it("splits results by the rules a signal was made under, not by when it ended", async () => {
    await start();
    const before = new Date(Date.parse(NEW_RULES_SINCE) - 1000).toISOString();
    const made = async (at: string, exit: number | null, strategy = "pullback_entry", chats = [PUBLIC, VIP]) => {
      const signal = await makeSignal("EURUSD", EUR, "ACTIVE");
      await sql("update signals set created_at = $2::timestamptz, strategy_code = $3 where id = $1", [signal.id, at, strategy]);
      await post(signal, ...chats);
      if (exit !== null) await close(signal, exit, exit > EUR.entry ? "CLOSED" : "STOP_LOSS_HIT");
    };
    await made(before, 1.099); // made before, ends now: old rules
    await made(before, null);
    await made(NEW_RULES_SINCE, 1.102);
    await made(NEW_RULES_SINCE, 1.099, "breakout_retest", [VIP]);
    await made(NEW_RULES_SINCE, 1.102, "manual"); // by hand: in neither column
    const { html, buttons } = await rulesScreen();
    const [vip, open] = [html.split("<td>Accuracy</td>")[1], html.split("<td>Accuracy</td>")[2]].map((part) => `<tr><td>Accuracy</td>${part}`);
    expect(cells(vip, "Accuracy")).toEqual(["0% (1, too few)", "50% (2, too few)"]);
    expect(cells(vip, "Signals sent")).toEqual(["2", "2"]);
    expect(cells(vip, "Running")).toEqual(["1", "0"]);
    expect(cells(vip, "Average result")).toEqual(["-1.00R", "0.50R"]);
    expect(cells(open, "Accuracy")).toEqual(["0% (1, too few)", "100% (1, too few)"]);
    expect(cells(html.split("VIP, new rules by strategy")[1], "Breakout")).toEqual(["1", "0 / 1", "0% (1, too few)", "-$100.00"]);
    expect(html).toContain("5:56");
    expect(buttons).toContain("Accuracy");
  });
  it("shows closed and running signals in the profit screen", async () => {
    await start();
    const closed = await makeSignal("EURUSD", { ...EUR, evidence: { trade: { lots: 1, contract: 100_000, spread: 0.0001 } } }, "ACTIVE");
    await close(closed, 1.101, "CLOSED");
    await makeSignal("USDJPY", { entry: 155, stopLoss: 154, tp1: 156, tp2: 157 }, "ACTIVE");
    await makeSignal("USOIL", { entry: 72, stopLoss: 71, tp1: 73, tp2: 74 }, "PENDING_ENTRY");
    await saveMarketStates({ USDJPY: state(156.25) });
    const { html, buttons } = await ledgerScreen(0);
    expect(cells(html, `EURUSD BUY ${closed.public_id}`)).toEqual(["Win", "10", "1", "+$90.00"]);
    expect(cells(html, "All signals")).toEqual(["+$90.00"]);
    expect(cells(html, "Last 24 hours")).toEqual(["+$90.00"]);
    expect(html).toContain("Running now: 1, waiting for entry: 1");
    expect(cells(html, "USDJPY BUY")).toEqual(["155.000", "156.250", "+$800.00"]);
    expect(html).toContain("No real account");
    expect(buttons).toContain("✓ 1 lot");
  });

  const titles: Record<number, string> = { [PUBLIC]: "Teles Fx V3 Fx", [VIP]: "Teles Fx Vip" };
  const calls: string[] = [];
  const fakeBot = (canPost = true) => ({
    api: {
      getChat: async (id: number) => ({ id, type: "channel", title: titles[id] }),
      getChatMember: async () => ({ status: "administrator", can_post_messages: canPost }),
      getChatMemberCount: async () => 12,
      getMyShortDescription: async () => ({ short_description: "old bio" }),
      getMyDescription: async () => ({ description: "old text" }),
      setMyShortDescription: async () => { calls.push("bio"); return true; },
      setMyDescription: async () => { calls.push("description"); return true; },
      setMyCommands: async () => true,
      setChatMenuButton: async () => true,
    },
  }) as unknown as Bot;
  const stop = async () => { await setSetting("publication_enabled", false); await setSetting("signal_publish_mode", "manual"); };
  it("refuses to start without a usable VIP channel", async () => {
    const info = (id: number, canPost = true): ChannelInfo => ({ id, title: titles[id], members: "12", canPost });
    expect(startProblems({ open: info(PUBLIC), vip: info(VIP) })).toEqual([]);
    expect(startProblems({ open: info(PUBLIC), vip: null })[0]).toContain("No VIP channel");
    expect(startProblems({ open: info(PUBLIC), vip: info(VIP, false) })[0]).toContain("cannot post in Teles Fx Vip");
    expect(startProblems({ open: info(PUBLIC), vip: info(PUBLIC) })[0]).toContain("same channel");
    await stop();
    await setSetting("vip_channel_id", "");
    expect(await startBothChannels(fakeBot(), 1, OWNER)).toMatch(/^Not started\. No VIP channel/);
    await setSetting("vip_channel_id", String(VIP));
    expect(await startBothChannels(fakeBot(false), 1, OWNER)).toMatch(/^Not started\./);
    expect((await loadMarketLists()).started).toBe(false);
    expect((await loadAutomationState()).running).toBe(false);
    expect(calls).toEqual([]);
  });
  it("sets the price, lists and alerts and starts the signals", async () => {
    await stop();
    expect(await startBothChannels(fakeBot(), 1, OWNER)).toMatch(/^Started\. Signals now go to Teles Fx V3 Fx and Teles Fx Vip\. VIP costs 5000 Stars for 30 days\.$/);
    expect((await loadCommercialSettings()).plan).toMatchObject({ starsPrice: 5000, durationDays: 30, isActive: true });
    expect(await loadMarketLists()).toEqual({ started: true, public: DEFAULT_VIP.filter((symbol) => DEFAULT_PUBLIC.includes(symbol)), vip: DEFAULT_VIP });
    expect(await extraEnabled("events")).toBe(true);
    expect(await extraEnabled("sessions")).toBe(true);
    expect((await loadAutomationState()).running).toBe(true);
    expect(calls).toEqual(["bio", "description"]);
  });
});

describe("market job", () => {
  const run = (now: Date, transport: TelegramTransport | null = null) => { clock = now; requests = []; return runMarkets({ transport, now }); };
  const later = (minutes: number) => new Date(WEDNESDAY.getTime() + minutes * MIN);
  const others = DEFAULT_VIP.filter((symbol) => symbol !== "XAUUSD");
  it("does nothing before the start", async () => {
    expect(await run(WEDNESDAY)).toEqual({ prices: 0, analysed: [], created: [], failed: [] });
    expect(requests).toEqual([]);
    expect(await loadMarketStates()).toEqual({});
  });
  it("stores prices and analyses each market once for each 5-minute candle", async () => {
    await start();
    const first = await run(WEDNESDAY);
    expect(first).toMatchObject({ prices: 14, failed: [], created: [] });
    expect([...first.analysed].sort()).toEqual([...others].sort());
    expect(asked("GBPJPY", "ohlc")).toBe(5);
    expect(asked("XAUUSD", "quote")).toBe(0);
    const states = await loadMarketStates();
    expect(states.NAS100).toMatchObject({ price: 21000, live: true, note: "Feed is good", lastBar: WEDNESDAY.toISOString() });
    expect((await loadStoredCandles("M15", 10, undefined, "USOIL"))).toHaveLength(10);

    feeds.USTEC.mid = 21050;
    const second = await run(later(1));
    expect(second).toMatchObject({ prices: 14, analysed: [] });
    expect(requests.filter((path) => path.endsWith("/ohlc"))).toEqual([]);
    expect((await loadMarketStates()).NAS100).toMatchObject({ price: 21050, note: "Feed is good" });
    expect((await run(later(5))).analysed).toHaveLength(14);
  });
  it("posts a daily breakout once, keeps its stop after a target and closes it by time", async () => {
    await start();
    feeds.BTCUSD.dayBreak = true;
    const posts: Post[] = [];
    const night = new Date("2026-01-14T01:00:00Z");
    const first = await run(night, recorder(posts));
    expect(first.created).toHaveLength(1);
    const signal = (await loadSignalByPublicId(first.created[0]))!;
    expect(signal).toMatchObject({ strategy_code: "crypto_breakout", direction: "LONG", timeframe: "D1", status: "PENDING_ENTRY", source_evidence: { keepStop: true, closeAfter: "2026-02-13T00:00:00.000Z" } });
    expect(posts.map((row) => row.chat)).toEqual([PUBLIC, VIP]);
    expect(posts[0].html).toContain("closes by itself");
    // The same daily candle never gives a second post, also when the first signal is over.
    expect((await run(new Date("2026-01-14T01:05:00Z"), recorder(posts))).created).toEqual([]);
    await sql("update signals set published_at = '2026-01-14T00:59:00Z', status = 'ACTIVE' where id = $1", [signal.id]);
    const [entry, stop] = [Number(signal.entry), Number(signal.stop_loss)];
    const tp1 = entry + (entry - stop);
    await monitorOpenSignals({ now: new Date("2026-01-14T02:00:00Z"), candles: [candle({ symbol: "BTCUSD", openTime: "2026-01-14T01:30:00Z", open: entry + 1, high: tp1 + 1, low: entry - 1, close: entry + 5 })] });
    expect(await loadSignalByPublicId(signal.public_id)).toMatchObject({ status: "TP1_HIT", break_even_applied: false, closed_at: null });
    await monitorOpenSignals({ now: new Date("2026-02-13T00:15:00Z"), candles: [candle({ symbol: "BTCUSD", openTime: "2026-02-13T00:00:00Z", open: entry + 5, high: entry + 20, low: entry - 1, close: entry + 10 })] });
    const ended = (await loadSignalByPublicId(signal.public_id))!;
    expect(ended).toMatchObject({ status: "CLOSED", outcome: "win" });
    expect(Number(ended.exit_price)).toBeCloseTo(entry + 10, 2);
    expect((await run(new Date("2026-01-14T01:10:00Z"), recorder(posts))).created).toEqual([]);
    expect(posts).toHaveLength(2);
    await setSetting("strategies_off", ["crypto_breakout"]);
    await sql("delete from telegram_messages where signal_id = $1", [signal.id]);
    await sql("update signals set published_at = null where id = $1", [signal.id]);
    expect((await run(new Date("2026-01-14T01:15:00Z"), recorder(posts))).created).toEqual([]);
  });
  it("keeps the other markets going when one feed fails", async () => {
    await start();
    await run(WEDNESDAY);
    feeds.EURUSD.fail = true;
    const report = await run(later(5));
    expect(report.failed).toEqual(["EURUSD"]);
    expect(report.prices).toBe(13);
    expect([...report.analysed].sort()).toEqual(others.filter((symbol) => symbol !== "EURUSD").sort());
    expect((await loadMarketStates()).EURUSD).toMatchObject({ live: false, price: 1.1, note: "Price feed did not answer" });
  });
  it("analyses only crypto on the weekend", async () => {
    await start();
    expect([...(await run(SATURDAY)).analysed].sort()).toEqual(["BTCUSD", "ETHUSD"]);
  });
  it("creates and posts a real setup only with the TP2 rule, and none while paused", async () => {
    await start();
    feeds.AUDUSD.trend = true;
    const posts: Post[] = [];
    expect((await run(WEDNESDAY, recorder(posts))).created).toEqual([]);
    await setSetting("reward_check_target", "tp2");
    await setSetting("publication_enabled", false);
    expect((await run(later(5), recorder(posts))).created).toEqual([]);
    expect(posts).toEqual([]);
    await setSetting("publication_enabled", true);
    // A stop inside the smallest allowed distance is held back.
    await setSetting("min_stop_atr", 50);
    expect((await run(later(10), recorder(posts))).created).toEqual([]);
    expect(posts).toEqual([]);
    await setSetting("min_stop_atr", 1);
    await setSetting("strategies_off", ["trend_continuation", "pullback_entry", "breakout_retest", "liquidity_sweep", "range_bound"]);
    expect((await run(later(15), recorder(posts))).created).toEqual([]);
    await setSetting("strategies_off", []);
    const report = await run(later(20), recorder(posts));
    expect(report.created).toHaveLength(1);
    expect(posts.map((row) => row.chat)).toEqual([VIP]);
    expect(posts[0].html).toContain("AUDUSD");
    expect(await loadSignalByPublicId(report.created[0])).toMatchObject({ symbol: "AUDUSD", status: "PENDING_ENTRY", source_evidence: { trade: { lots: 1, contract: 100_000 } } });
    // The same setup five minutes later is a duplicate.
    expect((await run(later(25), recorder(posts))).created).toEqual([]);
    expect(posts).toHaveLength(1);
  });
});
