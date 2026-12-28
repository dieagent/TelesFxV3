import { formatPrice } from "@/lib/bot/format";
import { renderCandleChart } from "@/lib/charts/render";
import { renderLiveCard } from "@/lib/cards/renderLive";
import type { CopyButton } from "@/lib/copy/types";
import { env, isOwnerAsync, TIMEFRAMES, type Timeframe } from "@/lib/config";
import { sql, sqlOne } from "@/lib/db";
import { fetchCalendar, fetchNews } from "@/lib/market/biquote";
import { loadCandles } from "@/lib/market/service";
import { loadMarketPulse } from "@/lib/market/pulse";
import { confirmedSwings, lastSwing, structureBias } from "@/lib/analysis/structure";
import { atr } from "@/lib/analysis/indicators";
import { currentMembership, membershipIsActive } from "@/lib/membership/ledger";
import { loadCommercialSettings, planConfigured } from "@/lib/membership/settings";
import { referralDashboard } from "@/lib/membership/reports";
import { referralCodeFor, referralDeepLink } from "@/lib/referrals";
import { enabledButtons, loadMenuConfig } from "@/lib/nav/config";
import { PARENT } from "@/lib/nav/callbacks";
import { loadDeskPrefs } from "@/lib/nav/prefs";
import { progressLines } from "@/lib/nav/progress";
import type { DeskScreen } from "@/lib/nav/types";
import { loadSignalByPublicId, loadTargets } from "@/lib/signals/store";
import { verifiedStats } from "@/lib/signals/stats";
import { formatDeskDay, formatDeskTime } from "@/lib/time/display";

export type ScreenContext = {
  userId: string;
  telegramUserId: number;
  firstName: string;
  locale: string;
  owner: boolean;
  timeframe?: Timeframe;
  indicators?: boolean;
  levels?: boolean;
  period?: "24H" | "7D" | "30D";
  signalId?: string;
  lesson?: string;
};

function navRow(parent: string | null): CopyButton[] {
  const row: CopyButton[] = [];
  if (parent) row.push({ text: "Back", callback_data: "nav:back" });
  row.push({ text: "Home", callback_data: "nav:home" });
  return row;
}

function screen(id: string, html: string, buttons: CopyButton[][], photo?: DeskScreen["photo"]): DeskScreen {
  const parent = PARENT[id] ?? null;
  const rows = [...buttons];
  if (id !== "home") rows.push(navRow(parent));
  return { id, parent, html, buttons: rows, photo };
}

function hubButtons(items: Array<{ label: string; callback: string; emoji?: string }>): CopyButton[][] {
  const rows: CopyButton[][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2).map((item) => ({ text: item.label, callback_data: item.callback, icon_key: item.emoji })));
  }
  return rows;
}

export async function buildScreen(id: string, ctx: ScreenContext): Promise<DeskScreen> {
  try {
    return await buildScreenInner(id, ctx);
  } catch {
    return screen(id === "home" ? "home" : id, friendlyError(id), id === "home" ? homeFallbackButtons() : []);
  }
}

async function buildScreenInner(id: string, ctx: ScreenContext): Promise<DeskScreen> {
  if (id === "home") return homeScreen(ctx);
  if (id === "hub.signals") return hubScreen("hub.signals", "Signals", "Today, results, performance and alerts.", [
    { label: "Today", callback: "sig:today", emoji: "new_signal" },
    { label: "Results", callback: "sig:results", emoji: "stats" },
    { label: "Performance", callback: "sig:perf", emoji: "report" },
    { label: "Alerts", callback: "sig:alerts", emoji: "time" },
  ]);
  if (id === "hub.market") return hubScreen("hub.market", "Market", "Price, charts, mood, calendar and news.", [
    { label: "Live price", callback: "mkt:price", emoji: "gold" },
    { label: "Charts", callback: "mkt:charts", emoji: "chart_up" },
    { label: "Market mood", callback: "mkt:mood", emoji: "analysis" },
    { label: "Calendar", callback: "mkt:cal", emoji: "calendar" },
    { label: "News", callback: "mkt:news", emoji: "news" },
  ]);
  if (id === "hub.vip") return hubScreen("hub.vip", "VIP", "Plans, membership, renew and benefits.", [
    { label: "Plans", callback: "vip:plans", emoji: "vip" },
    { label: "My status", callback: "vip:status", emoji: "premium" },
    { label: "Renew", callback: "vip:renew", emoji: "vip" },
    { label: "Benefits", callback: "vip:benefits", emoji: "gift" },
  ]);
  if (id === "hub.me") return hubScreen("hub.me", "Me", "Profile, stats, referrals, board and settings.", [
    { label: "Profile", callback: "me:profile", emoji: "welcome" },
    { label: "My stats", callback: "me:stats", emoji: "stats" },
    { label: "Referrals", callback: "me:ref", emoji: "referral" },
    { label: "Leaderboard", callback: "me:board", emoji: "leaderboard" },
    { label: "Settings", callback: "me:set", emoji: "settings" },
  ]);
  if (id === "signals.today") return signalsToday(ctx);
  if (id === "signals.results") return signalsResults(ctx);
  if (id === "signals.performance") return performanceScreen(ctx);
  if (id === "signals.alerts") return alertsScreen(ctx);
  if (id === "signals.detail") return signalDetail(ctx);
  if (id === "market.price") return priceScreen(ctx);
  if (id === "market.charts") return chartsMenu(ctx);
  if (id === "market.chart") return chartScreen(ctx);
  if (id === "market.mood") return moodScreen(ctx);
  if (id === "market.calendar") return calendarScreen(ctx);
  if (id === "market.news") return newsScreen(ctx);
  if (id === "vip.plans" || id === "vip.renew") return vipPlans(ctx, id);
  if (id === "vip.status") return vipStatus(ctx);
  if (id === "vip.benefits") return vipBenefits();
  if (id === "me.profile") return profileScreen(ctx);
  if (id === "me.stats") return statsScreen(ctx);
  if (id === "me.referrals") return referralsScreen(ctx);
  if (id === "me.board") return boardScreen(ctx);
  if (id === "me.settings") return settingsScreen();
  if (id === "settings.language") return languageScreen(ctx);
  if (id === "settings.notify") return notifyScreen(ctx);
  if (id === "settings.timezone") return timezoneScreen(ctx);
  if (id === "academy") return academyScreen();
  if (id === "academy.lesson") return lessonScreen(ctx);
  if (id === "support") return supportScreen(ctx);
  if (id.startsWith("owner") || id === "owner") return ownerLinkScreen(ctx);
  return screen("home", friendlyError(id), homeFallbackButtons());
}

function homeFallbackButtons(): CopyButton[][] {
  return [[{ text: "Home", callback_data: "nav:home" }]];
}

function friendlyError(id: string): string {
  return `<h3>This screen could not load</h3><p>The desk hit a temporary problem opening <b>${escapeText(id)}</b>. Nothing was invented. Try Home and open it again.</p>`;
}

function escapeText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

async function homeScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const prefs = await loadDeskPrefs(ctx.userId);
  const pulse = await loadMarketPulse(prefs.timezone);
  const membership = await currentMembership(ctx.userId);
  const active = membershipIsActive(membership);
  const expiring = active && membership?.expires_at
    ? new Date(membership.expires_at).getTime() - Date.now() < 3 * 24 * 3600_000
    : false;
  const openSignal = await sqlOne<{ public_id: string }>(
    "select public_id from signals where status in ('ACTIVE','TP1_HIT','TP2_HIT','PENDING_ENTRY','BREAK_EVEN') order by id desc limit 1",
  ).catch(() => null);
  const menu = await loadMenuConfig();
  const user = await sqlOne<{ created_at: string; risk_accepted_at: string | null }>(
    "select created_at, risk_accepted_at from users where id = $1",
    [ctx.userId],
  ).catch(() => null);
  const isNew = !user?.risk_accepted_at || (user.created_at && Date.now() - Date.parse(user.created_at) < 2 * 24 * 3600_000);
  let ctaKey = "free";
  if (expiring) ctaKey = "expiring";
  else if (active) ctaKey = "vip";
  else if (isNew) ctaKey = "new";
  if (openSignal && (active || isNew)) ctaKey = "active";
  if (pulse.closed && !openSignal) ctaKey = pulse.closed && !active ? "closed" : ctaKey;
  const cta = menu.home.cta[ctaKey] ?? menu.home.cta.free;
  const badge = active
    ? expiring ? "VIP ending soon" : "VIP active"
    : "Free desk";
  const hubs = enabledButtons(menu.home.hubs);
  const footer = enabledButtons(menu.home.footer);
  const buttons: CopyButton[][] = [
    [{ text: cta.label, callback_data: cta.callback, style: "primary" as const }],
    ...chunk(hubs.map((item) => ({ text: item.label, callback_data: item.callback, icon_key: item.emoji })), 2),
    footer.length ? footer.map((item) => ({ text: item.label, callback_data: item.callback, icon_key: item.emoji })) : [],
  ].filter((row) => row.length);
  if (ctx.owner) buttons.push([{ text: "Owner panel", callback_data: "own:home" }]);
  const html = [
    `<h3>{e:gold} TELES FX V3</h3>`,
    `<p>Hey <b>${escapeText(ctx.firstName)}</b>. ${escapeText(pulse.session)} session.</p>`,
    `<blockquote><b>XAUUSD</b> <code>${pulse.price}</code> · ${escapeText(pulse.direction)}<br>${escapeText(pulse.status)}<br>${escapeText(badge)}</blockquote>`,
    `<details><summary>How to read this desk</summary><p>Price is the latest stored quote, shown to 2 decimals. When gold is shut, the desk says market closed and keeps the last real price. Signals stay research records, not orders.</p></details>`,
    `<footer>TELES FX V3 · trading intelligence</footer>`,
  ].join("");
  return { id: "home", parent: null, html, buttons };
}

function hubScreen(id: string, title: string, line: string, items: Array<{ label: string; callback: string; emoji?: string }>): DeskScreen {
  return screen(id, `<h3>{e:menu} ${title}</h3><p>${line}</p><blockquote><b>One screen at a time</b><br>Open a row. Back returns here.</blockquote>`, hubButtons(items));
}

async function signalsToday(ctx: ScreenContext): Promise<DeskScreen> {
  const rows = await sql<{ public_id: string; status: string; direction: string; entry: string }>(
    "select public_id, status, direction, entry::text from signals where status in ('ACTIVE','TP1_HIT','TP2_HIT','PENDING_ENTRY','BREAK_EVEN','PENDING_APPROVAL') order by id desc limit 8",
  ).catch(() => []);
  if (!rows.length) {
    return screen("signals.today", `<h3>Signals › Today</h3><p>No active signal is stored right now. The desk does not invent a setup.</p><details><summary>What happens next</summary><p>When a setup passes the gate, it appears here with entry, stop and targets.</p></details>`, [
      [{ text: "Recent results", callback_data: "sig:results" }],
    ]);
  }
  const buttons = rows.map((row) => [{ text: `${row.public_id} · ${row.direction}`, callback_data: `sig:open:${row.public_id}` }]);
  const table = rows.map((row) => `<tr><td>${escapeText(row.public_id)}</td><td>${escapeText(row.direction)}</td><td>${formatPrice(Number(row.entry))}</td><td>${escapeText(row.status)}</td></tr>`).join("");
  return screen("signals.today", `<h3>Signals › Today</h3><table bordered><tr><th>Id</th><th>Side</th><th>Entry</th><th>Status</th></tr>${table}</table>`, buttons);
}

async function signalsResults(ctx: ScreenContext): Promise<DeskScreen> {
  const rows = await sql<{ public_id: string; status: string; outcome: string | null; pips: string | null }>(
    "select public_id, status, outcome, pips::text from signals where closed_at is not null order by closed_at desc limit 8",
  ).catch(() => []);
  if (!rows.length) {
    return screen("signals.results", `<h3>Signals › Results</h3><p>No closed signal is stored yet. Win rate stays blank until a decided result exists.</p>`, []);
  }
  const table = rows.map((row) => `<tr><td>${escapeText(row.public_id)}</td><td>${escapeText(row.outcome ?? row.status)}</td><td>${row.pips ? escapeText(row.pips) : "pips pending"}</td></tr>`).join("");
  const buttons = rows.map((row) => [{ text: row.public_id, callback_data: `sig:open:${row.public_id}` }]);
  return screen("signals.results", `<h3>Signals › Results</h3><table bordered><tr><th>Id</th><th>Outcome</th><th>Pips</th></tr>${table}</table>`, buttons);
}

async function performanceScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const period = ctx.period ?? "24H";
  const stats = await verifiedStats().catch(() => null);
  let photo: DeskScreen["photo"];
  try {
    photo = { buffer: await renderLiveCard("performance", { period }), filename: "performance.png" };
  } catch {
    photo = undefined;
  }
  const win = stats?.winRate === null || stats?.winRate === undefined ? "Win rate waits for decided closes" : `${stats.winRate}%`;
  const html = `<h3>Signals › Performance · ${period}</h3><p>Decided ${stats?.decided ?? 0} · wins ${stats?.wins ?? 0} · losses ${stats?.losses ?? 0}</p><p>${win}</p><details><summary>How win rate is counted</summary><p>${escapeText(stats?.winRateDefinition ?? "Only decided closed signals count. Ambiguous candles stay out.")}</p></details>`;
  return screen("signals.performance", html, [[
    { text: period === "24H" ? "· 24H" : "24H", callback_data: "perf:24H" },
    { text: period === "7D" ? "· 7D" : "7D", callback_data: "perf:7D" },
    { text: period === "30D" ? "· 30D" : "30D", callback_data: "perf:30D" },
  ]], photo);
}

async function alertsScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const alerts = await sql<{ id: string; direction: string; price: string; is_active: boolean }>(
    "select id::text as id, direction, price::text, is_active from price_alerts where user_id = $1 order by id desc limit 8",
    [ctx.userId],
  ).catch(() => []);
  if (!alerts.length) {
    return screen("signals.alerts", `<h3>Signals › Alerts</h3><p>No price alert is stored. Send <code>/alert above 3600</code> to add one.</p><details><summary>How alerts work</summary><p>The desk stores the level you type. It does not guess a price.</p></details>`, []);
  }
  const table = alerts.map((alert) => `<tr><td>${escapeText(alert.direction)}</td><td>${formatPrice(Number(alert.price))}</td><td>${alert.is_active ? "active" : "done"}</td></tr>`).join("");
  return screen("signals.alerts", `<h3>Signals › Alerts</h3><table bordered><tr><th>Side</th><th>Price</th><th>Status</th></tr>${table}</table>`, []);
}

async function signalDetail(ctx: ScreenContext): Promise<DeskScreen> {
  const publicId = ctx.signalId;
  if (!publicId) return screen("signals.detail", `<h3>Signals › Detail</h3><p>That signal id is missing. Open Today and pick a stored signal.</p>`, []);
  const signal = await loadSignalByPublicId(publicId);
  if (!signal) return screen("signals.detail", `<h3>Signals › Detail</h3><p>No stored signal matches ${escapeText(publicId)}.</p>`, []);
  await sql(
    "insert into signal_views (user_id, signal_id) values ($1,$2) on conflict (user_id, signal_id) do update set viewed_at = now()",
    [ctx.userId, signal.id],
  ).catch(() => undefined);
  const targets = await loadTargets(signal.id);
  const prefs = await loadDeskPrefs(ctx.userId);
  const pulse = await loadMarketPulse(prefs.timezone);
  const entry = Number(signal.entry);
  const stop = Number(signal.stop_loss);
  const tp = targets[0]?.price ?? entry;
  const price = pulse.quote?.mid ?? entry;
  const direction = signal.direction === "SHORT" ? "SHORT" : "LONG";
  let photo: DeskScreen["photo"];
  try {
    photo = { buffer: await renderLiveCard("signal_new"), filename: "signal.png" };
  } catch {
    photo = undefined;
  }
  const html = [
    `<h3>Signals › ${escapeText(signal.public_id)}</h3>`,
    `<table bordered><tr><th>Side</th><td>${direction}</td></tr><tr><th>Entry</th><td>${formatPrice(entry)}</td></tr><tr><th>Stop</th><td>${formatPrice(stop)}</td></tr><tr><th>TP1</th><td>${formatPrice(tp)}</td></tr><tr><th>Status</th><td>${escapeText(signal.status)}</td></tr></table>`,
    `<p>${progressLines({ direction, entry, stop, target: tp, price })}</p>`,
    `<details><summary>1. Trend</summary><p>${escapeText(signal.analysis_summary || "Trend notes are stored with the signal when the engine records them.")}</p></details>`,
    `<details><summary>2. Key levels</summary><p>Entry ${formatPrice(entry)}, stop ${formatPrice(stop)}, first target ${formatPrice(tp)}.</p></details>`,
    `<details><summary>3. Risk plan</summary><p>Reward to risk on the stored levels is ${escapeText(signal.reward_risk ?? "not stored")}. Size is your decision.</p></details>`,
    `<details><summary>4. What invalidates it</summary><p>${escapeText(signal.invalidation || "A close through the stored stop invalidates the idea.")}</p></details>`,
    `<footer>Updated from the live quote. Refresh edits this same screen.</footer>`,
  ].join("");
  return screen("signals.detail", html, [[{ text: "Refresh", callback_data: `sig:refresh:${signal.public_id}` }]], photo);
}

async function priceScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const prefs = await loadDeskPrefs(ctx.userId);
  const pulse = await loadMarketPulse(prefs.timezone);
  let photo: DeskScreen["photo"];
  try {
    photo = { buffer: await renderLiveCard("live_price"), filename: "price.png" };
  } catch {
    photo = undefined;
  }
  const rows = [
    `<tr><th>Mid</th><td>${pulse.price}</td></tr>`,
    pulse.quote?.bid != null ? `<tr><th>Bid</th><td>${formatPrice(pulse.quote.bid)}</td></tr>` : "",
    pulse.quote?.ask != null ? `<tr><th>Ask</th><td>${formatPrice(pulse.quote.ask)}</td></tr>` : "",
    pulse.dayHigh ? `<tr><th>Day high</th><td>${pulse.dayHigh}</td></tr>` : "",
    pulse.dayLow ? `<tr><th>Day low</th><td>${pulse.dayLow}</td></tr>` : "",
    pulse.change ? `<tr><th>Change</th><td>${pulse.change}${pulse.changePct ? ` (${pulse.changePct})` : ""}</td></tr>` : "",
    `<tr><th>Session</th><td>${escapeText(pulse.session)}</td></tr>`,
    `<tr><th>Updated</th><td>${escapeText(pulse.updated)}</td></tr>`,
  ].filter(Boolean).join("");
  const html = `<h3>Market › Live price</h3><p>${escapeText(pulse.status)}</p><table bordered>${rows}</table><details><summary>How to read this</summary><p>Mid is the latest real quote. Day high, low and change come from stored candles when the feed provides them. Closed markets keep the last real price.</p></details>`;
  return screen("market.price", html, [[{ text: "Refresh", callback_data: "mkt:price" }, { text: "Charts", callback_data: "mkt:charts" }]], photo);
}

async function chartsMenu(ctx: ScreenContext): Promise<DeskScreen> {
  const menu = await loadMenuConfig();
  return screen("market.charts", `<h3>Market › Charts</h3><p>Pick a timeframe. The chart opens with its own tools.</p>`, [
    tfRow(menu.chartTimeframes, ctx.timeframe),
  ]);
}

async function chartScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const menu = await loadMenuConfig();
  const timeframe = (ctx.timeframe && TIMEFRAMES.includes(ctx.timeframe) ? ctx.timeframe : "H1") as Timeframe;
  const prefs = await loadDeskPrefs(ctx.userId);
  let photo: DeskScreen["photo"];
  let bias = "neutral";
  let support = "level unavailable";
  let resistance = "level unavailable";
  let why = "Candle history was not available for this view.";
  try {
    const { candles } = await loadCandles(timeframe, 80);
    const swings = confirmedSwings(candles);
    bias = structureBias(swings);
    const low = lastSwing(swings, "low");
    const high = lastSwing(swings, "high");
    if (low) support = formatPrice(low.price);
    if (high) resistance = formatPrice(high.price);
    why = `This ${timeframe} view uses ${candles.length} stored candles. Structure bias is ${bias}.`;
    const png = await renderCandleChart({
      symbol: "XAUUSD",
      timeframe,
      provider: candles[0]?.provider ?? "market",
      candles,
      indicators: ctx.indicators !== false,
      levels: ctx.levels === false ? undefined : { support: low?.price, resistance: high?.price },
      generatedAt: formatDeskTime(new Date(), prefs.timezone),
    });
    photo = { buffer: png, filename: `xauusd-${timeframe}.png` };
  } catch {
    photo = undefined;
  }
  const html = [
    `<h3>Market › Charts › ${timeframe}</h3>`,
    `<p>${escapeText(why)}</p>`,
    `<details><summary>1. Trend</summary><p>Structure bias on this timeframe is ${escapeText(bias)}.</p></details>`,
    `<details><summary>2. Key levels</summary><p>Support ${support}. Resistance ${resistance}.</p></details>`,
    `<details><summary>3. Risk plan</summary><p>A chart is context. Stops belong on a stored signal, not on a glance.</p></details>`,
    `<details><summary>4. What invalidates it</summary><p>A close through the marked swing flips the bias. Wait for the next stored candle.</p></details>`,
  ].join("");
  return screen("market.chart", html, [
    tfRow(menu.chartTimeframes, timeframe),
    [
      { text: ctx.indicators === false ? "Indicators off" : "Indicators on", callback_data: "cht:ind" },
      { text: "Key levels", callback_data: "cht:lvl" },
      { text: "Why this view", callback_data: "cht:why" },
    ],
  ], photo);
}

function tfRow(frames: string[], active?: string): CopyButton[] {
  return frames.filter((frame) => TIMEFRAMES.includes(frame as Timeframe)).map((frame) => ({
    text: frame === active ? `· ${frame}` : frame,
    callback_data: `cht:tf:${frame}`,
  }));
}

async function moodScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const prefs = await loadDeskPrefs(ctx.userId);
  const pulse = await loadMarketPulse(prefs.timezone);
  let bias = "unavailable";
  let volatility = "unavailable";
  let support = "unavailable";
  let resistance = "unavailable";
  try {
    const { candles } = await loadCandles("H1", 80);
    const swings = confirmedSwings(candles);
    bias = structureBias(swings);
    const ranges = atr(candles.map((c) => c.high), candles.map((c) => c.low), candles.map((c) => c.close), 14);
    const lastAtr = [...ranges].reverse().find((value) => value !== null);
    if (lastAtr != null) volatility = formatPrice(lastAtr);
    const low = lastSwing(swings, "low");
    const high = lastSwing(swings, "high");
    if (low) support = formatPrice(low.price);
    if (high) resistance = formatPrice(high.price);
  } catch {
    // Keep graceful fallbacks.
  }
  let events = "No high-impact event is stored for the next stretch.";
  try {
    const rows = await fetchCalendar(6);
    if (rows.length) {
      events = rows.slice(0, 4).map((event) => `${formatDeskTime(event.time, prefs.timezone)} · ${escapeText(event.name)}`).join("<br>");
    }
  } catch {
    events = "Calendar feed is quiet. No event was invented.";
  }
  const html = `<h3>Market › Mood</h3><table bordered><tr><th>Session</th><td>${escapeText(pulse.session)}</td></tr><tr><th>Status</th><td>${escapeText(pulse.status)}</td></tr><tr><th>Bias</th><td>${escapeText(bias)}</td></tr><tr><th>Volatility</th><td>${escapeText(volatility)}</td></tr><tr><th>Support</th><td>${escapeText(support)}</td></tr><tr><th>Resistance</th><td>${escapeText(resistance)}</td></tr></table><details><summary>Upcoming high-impact events</summary><p>${events}</p></details>`;
  return screen("market.mood", html, [[{ text: "Refresh", callback_data: "mkt:mood" }]]);
}

async function calendarScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const prefs = await loadDeskPrefs(ctx.userId);
  let events: Awaited<ReturnType<typeof fetchCalendar>> = [];
  try {
    events = await fetchCalendar(12);
  } catch {
    return screen("market.calendar", `<h3>Market › Calendar</h3><p>The calendar feed is quiet. No event was invented.</p>`, []);
  }
  if (!events.length) {
    return screen("market.calendar", `<h3>Market › This week</h3><p>No high-impact event is listed right now.</p>`, []);
  }
  const times = events.map((event) => Date.parse(event.time)).filter((value) => Number.isFinite(value));
  const range = times.length
    ? `${formatDeskDay(new Date(Math.min(...times)), prefs.timezone)} to ${formatDeskDay(new Date(Math.max(...times)), prefs.timezone)}`
    : "This week";
  const groups = new Map<string, typeof events>();
  for (const event of events) {
    const day = formatDeskDay(event.time, prefs.timezone);
    groups.set(day, [...(groups.get(day) ?? []), event]);
  }
  const details = [...groups.entries()].map(([day, rows]) => {
    const table = rows.map((event) => `<tr><td>${formatDeskTime(event.time, prefs.timezone)}</td><td>${escapeText(event.currency ?? event.countryCode)}</td><td>${escapeText(event.name)}</td></tr>`).join("");
    return `<details><summary>${escapeText(day)}</summary><table bordered><tr><th>Time</th><th>Ccy</th><th>Event</th></tr>${table}</table></details>`;
  }).join("");
  return screen("market.calendar", `<h3>Market › This week</h3><p>${escapeText(range)}</p>${details}`, []);
}

async function newsScreen(ctx: ScreenContext): Promise<DeskScreen> {
  try {
    const items = await fetchNews(5);
    if (!items.length) return screen("market.news", `<h3>Market › News</h3><p>No headline is stored right now.</p>`, []);
    const list = items.map((item) => `<li><a href="${escapeText(item.url)}">${escapeText(item.title)}</a></li>`).join("");
    return screen("market.news", `<h3>Market › News</h3><ul>${list}</ul><details><summary>How the desk uses news</summary><p>Headlines are context. A signal still needs stored candles and the risk gate.</p></details>`, []);
  } catch {
    return screen("market.news", `<h3>Market › News</h3><p>The news feed is quiet. No headline was invented.</p>`, []);
  }
}

async function vipPlans(ctx: ScreenContext, id: string): Promise<DeskScreen> {
  const settings = await loadCommercialSettings();
  const membership = await currentMembership(ctx.userId);
  if (!planConfigured(settings)) {
    return screen(id, `<h3>VIP › Plans</h3><p>No subscription price is configured yet. The desk will not invent a Stars price.</p>`, []);
  }
  const table = settings.plans.map((plan) => `<tr><td>${escapeText(plan.name)}</td><td>${plan.starsPrice} Stars</td><td>${plan.durationDays ?? "open"} days</td></tr>`).join("");
  const buttons = settings.plans.map((plan) => [{ text: `Buy ${plan.name}`, callback_data: `mem:pay:${plan.code}`, style: "primary" as const }]);
  return screen(id, `<h3>VIP › ${id === "vip.renew" ? "Renew" : "Plans"}</h3><p>Status: <b>${membershipIsActive(membership) ? "VIP active" : "Free desk"}</b></p><table bordered><tr><th>Plan</th><th>Price</th><th>Length</th></tr>${table}</table>`, buttons);
}

async function vipStatus(ctx: ScreenContext): Promise<DeskScreen> {
  const membership = await currentMembership(ctx.userId);
  const prefs = await loadDeskPrefs(ctx.userId);
  if (!membershipIsActive(membership)) {
    return screen("vip.status", `<h3>VIP › Status</h3><p>VIP is not active on this account.</p>`, [[{ text: "See plans", callback_data: "vip:plans" }]]);
  }
  const until = membership?.expires_at ? formatDeskTime(membership.expires_at, prefs.timezone) : "open";
  return screen("vip.status", `<h3>VIP › Status</h3><p>VIP is active until <b>${escapeText(until)}</b>.</p>`, [[{ text: "Renew", callback_data: "vip:renew" }]]);
}

function vipBenefits(): DeskScreen {
  return screen("vip.benefits", `<h3>VIP › Benefits</h3><ul><li>Signal channel access while membership is active</li><li>The same desk screens, with VIP status on Home</li><li>Referral rewards follow the published commission rule</li></ul><details><summary>What VIP does not do</summary><p>VIP does not change a signal outcome and does not promise profit.</p></details>`, []);
}

async function profileScreen(ctx: ScreenContext): Promise<DeskScreen> {
  let photo: DeskScreen["photo"];
  try {
    photo = { buffer: await renderLiveCard("profile", { userId: ctx.userId, name: ctx.firstName, telegramUserId: ctx.telegramUserId }), filename: "profile.png" };
  } catch {
    photo = undefined;
  }
  return screen("me.profile", `<h3>Me › Profile</h3><p>${escapeText(ctx.firstName)}</p><details><summary>What this card uses</summary><p>Name, referrals and lessons come from stored rows only.</p></details>`, [[{ text: "My stats", callback_data: "me:stats" }]], photo);
}

async function statsScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const viewed = await sqlOne<{ n: string }>("select count(*)::text as n from signal_views where user_id = $1", [ctx.userId]).catch(() => ({ n: "0" }));
  const decided = await sql<{ outcome: string | null; status: string }>(
    `select s.outcome, s.status from signal_views v join signals s on s.id = v.signal_id
     where v.user_id = $1 and s.closed_at is not null order by s.closed_at desc`,
    [ctx.userId],
  ).catch(() => []);
  const wins = decided.filter((row) => (row.outcome ?? row.status).toLowerCase().includes("tp") || row.status === "TP3_HIT").length;
  const losses = decided.filter((row) => (row.outcome ?? row.status).toLowerCase().includes("stop") || row.status === "STOP_LOSS_HIT").length;
  const decidedCount = wins + losses;
  const winRate = decidedCount ? `${Math.round((wins / decidedCount) * 100)}%` : "Win rate waits for decided closes";
  let streak = 0;
  for (const row of decided) {
    const win = (row.outcome ?? row.status).toLowerCase().includes("tp") || row.status === "TP3_HIT";
    if (!win) break;
    streak += 1;
  }
  const dash = await referralDashboard(ctx.userId).catch(() => null);
  const earned = dash?.balances?.available ?? dash?.balances?.released ?? "0";
  const html = `<h3>Me › Stats</h3><table bordered><tr><th>Signals viewed</th><td>${viewed?.n ?? "0"}</td></tr><tr><th>Win rate</th><td>${winRate}</td></tr><tr><th>Streak</th><td>${streak}</td></tr><tr><th>Referral earnings</th><td>${escapeText(String(earned))} Stars</td></tr></table><details><summary>How these numbers are counted</summary><p>Win rate uses only decided closed signals you opened. Earnings use stored commission rows.</p></details>`;
  return screen("me.stats", html, [[{ text: "Profile card", callback_data: "me:profile" }]]);
}

async function referralsScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const dash = await referralDashboard(ctx.userId);
  const code = dash.code ?? referralCodeFor(ctx.telegramUserId);
  const link = referralDeepLink(env("TELEGRAM_BOT_USERNAME") || "TelesFxV3bot", code);
  const html = `<h3>Me › Referrals</h3><table bordered><tr><th>Joins</th><td>${dash.joins}</td></tr><tr><th>Paid</th><td>${dash.paidConversions}</td></tr><tr><th>Available</th><td>${dash.balances.available ?? dash.balances.released ?? "0"}</td></tr></table><p><code>${escapeText(link)}</code></p>`;
  return screen("me.referrals", html, [
    [{ text: "Copy link", copy_text: link }],
    [{ text: "Request payout", callback_data: "ref:payout" }],
  ]);
}

async function boardScreen(ctx: ScreenContext): Promise<DeskScreen> {
  let photo: DeskScreen["photo"];
  try {
    photo = { buffer: await renderLiveCard("leaderboard"), filename: "leaderboard.png" };
  } catch {
    photo = undefined;
  }
  const stats = await verifiedStats().catch(() => null);
  return screen("me.board", `<h3>Me › Leaderboard</h3><p>Decided closes: ${stats?.decided ?? 0}. Empty boards stay empty.</p>`, [], photo);
}

function settingsScreen(): DeskScreen {
  return screen("me.settings", `<h3>Me › Settings</h3><p>Language, notifications and timezone.</p>`, hubButtons([
    { label: "Language", callback: "set:lang" },
    { label: "Notifications", callback: "set:notify" },
    { label: "Timezone", callback: "set:tz" },
  ]));
}

function languageScreen(ctx: ScreenContext): DeskScreen {
  return screen("settings.language", `<h3>Me › Settings › Language</h3><p>Current: <b>${escapeText(ctx.locale)}</b></p>`, [[
    { text: "English", callback_data: "lang:en" },
    { text: "العربية", callback_data: "lang:ar" },
  ], [
    { text: "हिन्दी", callback_data: "lang:hi" },
    { text: "اردو", callback_data: "lang:ur" },
  ]]);
}

async function notifyScreen(ctx: ScreenContext): Promise<DeskScreen> {
  try {
    const specifier = ["@", "owner-panel", "notifications"].join("/");
    const mod = await import(specifier) as {
      notificationSettingsScreen?: (input: { userId: string }) => Promise<{ html: string; buttons: CopyButton[][] }>;
    };
    if (mod.notificationSettingsScreen) {
      const linked = await mod.notificationSettingsScreen({ userId: ctx.userId });
      return screen("settings.notify", linked.html, linked.buttons);
    }
  } catch {
    // The owner-panel package lands separately. Keep a friendly placeholder until then.
  }
  return screen("settings.notify", `<h3>Me › Settings › Notifications</h3><p>Notification choices will open here. New signal, TP or SL, market open, and VIP expiry can each be switched once that screen is connected.</p>`, []);
}

async function timezoneScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const prefs = await loadDeskPrefs(ctx.userId);
  return screen("settings.timezone", `<h3>Me › Settings › Timezone</h3><p>Current: <b>${escapeText(prefs.timezone)}</b></p>`, [[
    { text: "IST", callback_data: "tz:Asia/Kolkata" },
    { text: "UTC", callback_data: "tz:UTC" },
    { text: "London", callback_data: "tz:Europe/London" },
  ]]);
}

function academyScreen(): DeskScreen {
  return screen("academy", `<h3>Academy</h3><p>Short lessons on how this desk treats a signal.</p>`, [
    [{ text: "How a signal is read", callback_data: "aca:lesson:1" }],
  ]);
}

function lessonScreen(ctx: ScreenContext): DeskScreen {
  return screen("academy.lesson", `<h3>Academy › Lesson ${escapeText(ctx.lesson ?? "1")}</h3><p>A signal is a research record, not an order.</p><details><summary>Entry, stop, target</summary><p>Those three levels come from stored candles. If one candle touches both stop and target, the outcome stays ambiguous.</p></details><details><summary>Win rate</summary><p>Win rate uses only decided closed signals.</p></details>`, [
    [{ text: "Mark done", callback_data: "academy:done" }],
  ]);
}

async function supportScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const thread = await sqlOne<{ id: string }>(
    "insert into support_threads (user_id, topic) values ($1, 'general') returning id::text as id",
    [ctx.userId],
  ).catch(() => null);
  return screen("support", `<h3>Support</h3><p>Ticket ${escapeText(thread?.id ?? "pending")} is open. Send the detail in this chat.</p><details><summary>Payments</summary><p>Stars purchases are handled in Telegram. Use /paysupport for the payment note.</p></details>`, []);
}

async function ownerLinkScreen(ctx: ScreenContext): Promise<DeskScreen> {
  if (!ctx.owner && !(await isOwnerAsync(ctx.telegramUserId))) {
    return screen("home", `<h3>{e:lock} Owner panel</h3><p>This panel is limited to the owner.</p>`, homeFallbackButtons());
  }
  return screen("owner", `<h3>{e:settings} Owner panel</h3><p>Send <code>/panel</code> for stats, signals, broadcast, cards, menu, emoji, copy and prices.</p>`, []);
}

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}
