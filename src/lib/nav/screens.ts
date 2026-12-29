import { formatPrice } from "@/lib/bot/format";
import { renderCandleChart } from "@/lib/charts/render";
import type { CopyButton, CopyLists, CopyValues } from "@/lib/copy/types";
import { env, isOwnerAsync, type Timeframe } from "@/lib/config";
import { sql, sqlOne } from "@/lib/db";
import { fetchNews } from "@/lib/market/biquote";
import { loadCalendarWeekView } from "@/lib/market/calendar";
import { buildMoodScreenModel } from "@/lib/market/mood-screen";
import { CHART_TIMEFRAMES, loadChartCaptionValues } from "@/lib/market/views";
import { loadPersonalStats, personalStatsCopyValues, personalStatsFallbackHtml } from "@/lib/me/personal-stats";
import { notificationSettingsScreen } from "@/owner-panel/notifications";
import { confirmedSwings, lastSwing, rangeBounds, structureBias } from "@/lib/analysis/structure";
import { displayPlanName } from "@/lib/bot/membership";
import { currentMembership, membershipIsActive } from "@/lib/membership/ledger";
import { loadCommercialSettings, planConfigured } from "@/lib/membership/settings";
import { referralDashboard } from "@/lib/membership/reports";
import { referralCodeFor, referralDeepLink } from "@/lib/referrals";
import { enabledButtons, loadMenuConfig } from "@/lib/nav/config";
import { PARENT } from "@/lib/nav/callbacks";
import { loadDeskPrefs } from "@/lib/nav/prefs";
import type { DeskScreen } from "@/lib/nav/types";
import { computeLiveProgress, liveProgressCopyValues, liveProgressFallbackHtml } from "@/lib/signals/live-progress";
import { rememberSignalScreen } from "@/lib/signals/live-refresh";
import { loadSignalByPublicId, loadTargets } from "@/lib/signals/store";
import { openLevelsLock } from "@/lib/signals/extras";
import { loadSignalSettings } from "@/lib/signals/settings";
import { formatDeskTime, startOfIstDay } from "@/lib/time/display";
import { formatGoldPrice } from "@/lib/format/price";
import {
  deskStatsLine,
  iconButton,
  istNow,
  lastClosedResult,
  loadBiasSafe,
  loadCardPhoto,
  loadSnapshotSafe,
  nextSessionLabel,
  shown,
  snapshotValues,
  styledNav,
} from "@/lib/nav/premium";
import { marketPrice, marketSpec } from "@/lib/market/instruments";
import { pipSizeFor } from "@/lib/signals/stats";
import { latestMid } from "@/lib/signals/live-refresh";
import { academyLessonSlug, loadDeskPage, supportSlug } from "@/lib/academy/pages";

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
  chartWhy?: boolean;
  /** One line about what the last tap did. */
  notice?: string;
};

function screen(
  id: string,
  html: string,
  buttons: CopyButton[][],
  photo?: DeskScreen["photo"],
  values?: DeskScreen["values"],
  extra?: { situation?: string; lists?: CopyLists },
): DeskScreen {
  const parent = PARENT[id] ?? null;
  const rows = [...buttons];
  if (id !== "home") rows.push(styledNav(parent));
  return { id, parent, html, buttons: rows, photo, values, situation: extra?.situation, lists: extra?.lists };
}

function hubButtons(items: Array<{ label: string; callback: string; emoji?: string; style?: CopyButton["style"] }>): CopyButton[][] {
  const rows: CopyButton[][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2).map((item) => iconButton(item.label, item.callback, item.emoji ?? "menu", item.style)));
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
  if (id === "hub.signals") return signalsHub(ctx);
  if (id === "hub.market") return marketHub(ctx);
  if (id === "hub.vip") return vipHub(ctx);
  if (id === "hub.me") return meHub(ctx);
  if (id === "signals.today") return signalsToday(ctx);
  if (id === "signals.results") return signalsResults(ctx);
  if (id === "signals.performance") return performanceScreen(ctx);
  if (id === "signals.summary") return dailySummaryScreen(ctx);
  if (id === "signals.alerts") return alertsScreen(ctx);
  if (id === "signals.alert_new") return newAlertScreen(ctx);
  if (id === "signals.detail") return signalDetail(ctx);
  if (id === "market.price") return priceScreen(ctx);
  if (id === "market.charts") return chartsMenu(ctx);
  if (id === "market.chart") return chartScreen(ctx);
  if (id === "market.mood") return moodScreen(ctx);
  if (id === "market.calendar") return calendarScreen(ctx);
  if (id === "market.news") return newsScreen(ctx);
  if (id === "vip.plans" || id === "vip.renew") return vipPlans(ctx, id);
  if (id === "vip.status") return vipStatus(ctx);
  if (id === "vip.benefits") return vipBenefits(ctx);
  if (id === "me.profile") return profileScreen(ctx);
  if (id === "me.stats") return statsScreen(ctx);
  if (id === "me.referrals") return referralsScreen(ctx);
  if (id === "me.board") return boardScreen(ctx);
  if (id === "me.settings") return settingsScreen();
  if (id === "settings.language") return languageScreen(ctx);
  if (id === "settings.notify") return notifyScreen(ctx);
  if (id === "settings.timezone") return timezoneScreen(ctx);
  if (id === "academy") return academyScreen(ctx);
  if (id === "academy.lesson") return lessonScreen(ctx);
  if (id === "support") return supportScreen(ctx);
  if (id.startsWith("support.")) return supportPageScreen(ctx, id.slice("support.".length));
  if (id.startsWith("owner") || id === "owner") return ownerLinkScreen(ctx);
  return screen("home", friendlyError(id), homeFallbackButtons());
}

function homeFallbackButtons(): CopyButton[][] {
  return [[iconButton("Home", "nav:home", "gold", "primary")]];
}

function friendlyError(id: string): string {
  return `<h3>{e:warning} This screen could not load</h3><p>{e:info} The desk hit a temporary problem opening <b>${escapeText(id)}</b>. Nothing was made up. Try Home and open it again.</p><footer>{e:time} ${escapeText(istNow())} · TELES FX V3</footer>`;
}

function escapeText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

async function membershipBadge(userId: string): Promise<string> {
  const membership = await currentMembership(userId);
  const active = membershipIsActive(membership);
  const expiring = active && membership?.expires_at
    ? new Date(membership.expires_at).getTime() - Date.now() < 3 * 24 * 3600_000
    : false;
  if (active) return expiring ? "VIP ending soon" : "VIP active";
  return "Free desk";
}

async function viewedCount(userId: string): Promise<string> {
  const viewed = await sqlOne<{ n: string }>("select count(*)::text as n from signal_views where user_id = $1", [userId]).catch(() => ({ n: "0" }));
  return viewed?.n ?? "0";
}

async function deskValues(ctx: ScreenContext, extra: CopyValues = {}): Promise<CopyValues> {
  const snapshot = await loadSnapshotSafe();
  const stats = await deskStatsLine();
  const dash = await referralDashboard(ctx.userId).catch(() => null);
  return snapshotValues(snapshot, {
    first_name: ctx.firstName,
    membership_status: await membershipBadge(ctx.userId),
    tf_bias: await loadBiasSafe(),
    last_result: await lastClosedResult(),
    viewed_count: await viewedCount(ctx.userId),
    referral_earnings: String(dash?.balances?.available ?? dash?.balances?.released ?? "0"),
    lesson_number: ctx.lesson ?? "1",
    ...stats,
    ...extra,
  });
}

async function homeScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const menu = await loadMenuConfig();
  const openSignal = await sqlOne<{ public_id: string }>(
    "select public_id from signals where status in ('ACTIVE','TP1_HIT','TP2_HIT','PENDING_ENTRY','BREAK_EVEN') order by id desc limit 1",
  ).catch(() => null);
  // Keep the first screen a navigational landing page, not a feature dump.
  const hubs = enabledButtons(menu.home.hubs);
  const buttons: CopyButton[][] = chunk(hubs.map((item) =>
    iconButton(item.id === "me" && item.label === "Me" ? "Account" : item.label, item.callback, item.emoji)), 2);
  if (ctx.owner) buttons.push([iconButton("Owner panel", "own:home", "settings")]);
  const values = await deskValues(ctx, {
    signal_count: openSignal ? "1+" : "0",
  });
  const html = [
    `<h1>{e:gold} TELES FX V3</h1>`,
    `<p>{e:welcome} Hey <b>${escapeText(ctx.firstName)}</b>. ${escapeText(String(values.session))} session.</p>`,
    `<p>{e:gold} XAUUSD ${escapeText(String(values.price))} · ${escapeText(String(values.market_status))}</p>`,
    `<table bordered compact><tr><th>{e:gold} Field</th><th>{e:stats} Value</th></tr><tr><td>{e:gold} Price</td><td>${escapeText(String(values.price))}</td></tr><tr><td>{e:up} Change</td><td>${escapeText(String(values.change))}</td></tr><tr><td>{e:chart_up} Day high</td><td>${escapeText(String(values.day_high))}</td></tr><tr><td>{e:chart_down} Day low</td><td>${escapeText(String(values.day_low))}</td></tr><tr><td>{e:session} Session</td><td>${escapeText(String(values.session))}</td></tr><tr><td>{e:analysis} Bias</td><td>${escapeText(String(values.tf_bias))}</td></tr></table>`,
    `<blockquote>{e:analysis} Wait for the close, not the wick.</blockquote>`,
    `<hr/>`,
    `<details><summary>{e:info} How to read this desk</summary><p>Price is the latest quote, shown to 2 decimals. When gold is shut, the desk says market closed and keeps the last real price.</p></details>`,
    `<footer>{e:time} ${escapeText(String(values.ist_time))} · TELES FX V3</footer>`,
  ].join("");
  return {
    id: "home",
    parent: null,
    html,
    buttons,
    photo: await loadCardPhoto("live_price"),
    situation: "home",
    values,
  };
}

async function signalsHub(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx, {
    signal_count: String((await sqlOne<{ n: string }>(
      "select count(*)::text as n from signals where status in ('ACTIVE','TP1_HIT','TP2_HIT','PENDING_ENTRY','BREAK_EVEN')",
    ).catch(() => ({ n: "0" })))?.n ?? "0"),
  });
  return screen("hub.signals", fallbackHub("Signals", values), hubButtons([
    { label: "Today", callback: "sig:today", emoji: "new_signal" },
    { label: "Results", callback: "sig:results", emoji: "stats" },
    { label: "Performance", callback: "sig:perf", emoji: "report" },
    { label: "Daily summary", callback: "sig:sum", emoji: "stats" },
    { label: "Alerts", callback: "sig:alerts", emoji: "alert" },
  ]), await loadCardPhoto("performance"), values);
}

async function marketHub(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx);
  return screen("hub.market", fallbackHub("Market", values), hubButtons([
    { label: "Live price", callback: "mkt:price", emoji: "gold" },
    { label: "Charts", callback: "mkt:charts", emoji: "chart_up" },
    { label: "Market mood", callback: "mkt:mood", emoji: "analysis" },
    { label: "Calendar", callback: "mkt:cal", emoji: "calendar" },
    { label: "News", callback: "mkt:news", emoji: "news" },
  ]), await loadCardPhoto("live_price"), values);
}

async function vipHub(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx);
  return screen("hub.vip", fallbackHub("VIP", values), hubButtons([
    { label: "Plans", callback: "vip:plans", emoji: "vip", style: "primary" },
    { label: "My status", callback: "vip:status", emoji: "premium" },
    { label: "Renew", callback: "vip:renew", emoji: "vip" },
    { label: "Benefits", callback: "vip:benefits", emoji: "gift" },
  ]), await loadCardPhoto("vip_member", { userId: ctx.userId, name: ctx.firstName, telegramUserId: ctx.telegramUserId }), values);
}

async function meHub(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx);
  const menu = await loadMenuConfig();
  const footer = enabledButtons(menu.home.footer);
  return screen("hub.me", fallbackHub("Account", values), hubButtons([
    { label: "Profile", callback: "me:profile", emoji: "profile" },
    { label: "My stats", callback: "me:stats", emoji: "stats" },
    { label: "Referrals", callback: "me:ref", emoji: "referral" },
    { label: "Leaderboard", callback: "me:board", emoji: "leaderboard" },
    { label: "Settings", callback: "me:set", emoji: "settings" },
    ...footer.map(item => ({ label: item.label, callback: item.callback, emoji: item.emoji })),
  ]), await loadCardPhoto("profile", { userId: ctx.userId, name: ctx.firstName, telegramUserId: ctx.telegramUserId }), values);
}

function fallbackHub(title: string, values: CopyValues): string {
  return `<h3>{e:menu} ${title}</h3><p>{e:gold} XAUUSD ${escapeText(String(values.price))} · ${escapeText(String(values.session))}</p><p>{e:stats} ${escapeText(String(values.stats_line))}</p><footer>{e:time} ${escapeText(String(values.ist_time))} · TELES FX V3</footer>`;
}

async function signalsToday(ctx: ScreenContext): Promise<DeskScreen> {
  let rows = await sql<{ public_id: string; symbol: string; status: string; direction: string; entry: string }>(
    "select public_id, (select symbol from instruments where id = signals.instrument_id) as symbol, status, direction, entry::text from signals where status in ('ACTIVE','TP1_HIT','TP2_HIT','PENDING_ENTRY','BREAK_EVEN','PENDING_APPROVAL') order by id desc limit 8",
  ).catch(() => []);
  const isLocked = await openLevelsLock(ctx);
  rows = rows.filter((row) => row.status !== "PENDING_APPROVAL" || !isLocked(row.symbol));
  const hidden = rows.filter((row) => isLocked(row.symbol));
  const values = await deskValues(ctx, { signal_count: String(rows.length) });
  if (rows.length && hidden.length === rows.length) {
    const list = rows.map((row) => `<tr><td>${escapeText(row.symbol)}<br>${escapeText(row.public_id)}</td><td>${row.status === "PENDING_ENTRY" ? "Waiting for entry" : "Running"}</td><td>VIP only</td></tr>`).join("");
    return screen("signals.today", `<h3>{e:vip} Open VIP signals</h3><table bordered><tr><th>Id</th><th>Status</th><th>Levels</th></tr>${list}</table><blockquote>{e:report} Every signal shows its full levels and result here once it ends.</blockquote>`, [
      [iconButton("See VIP plans", "vip:plans", "vip", "primary")],
      [iconButton("Results", "sig:results", "stats")],
    ], undefined, values, { situation: "signals.today_locked" });
  }
  if (!rows.length) {
    return screen("signals.today", `<h3>{e:info} Quiet signal desk</h3><p>{e:info} No active signal is on the desk right now.</p><p>{e:stats} Last result: ${escapeText(String(values.last_result))}</p><p>{e:time} ${escapeText(String(values.next_session))}</p>`, [
      [iconButton("Recent results", "sig:results", "stats"), iconButton("Daily summary", "sig:sum", "report")],
    ], undefined, values, { situation: "signals.empty" });
  }
  const shownRows = rows.filter((row) => !isLocked(row.symbol));
  const buttons = shownRows.map((row) => [iconButton(`${row.symbol} · ${row.direction === "SHORT" ? "SELL" : "BUY"}`, `sig:open:${row.public_id}`, "new_signal")]);
  if (hidden.length) buttons.push([iconButton("See VIP plans", "vip:plans", "vip", "primary")]);
  const table = rows.map((row) => `<tr><td>${escapeText(row.symbol)}</td><td>${isLocked(row.symbol) ? "VIP only" : escapeText(row.direction === "SHORT" ? "SELL" : "BUY")}</td><td>${isLocked(row.symbol) ? "VIP only" : marketPrice(Number(row.entry), row.symbol)}</td><td>${escapeText(row.status.replaceAll("_", " ").toLowerCase())}</td></tr>`).join("");
  return screen("signals.today", `<h3>{e:new_signal} Signals today</h3><table bordered><tr><th>Market</th><th>Side</th><th>Entry</th><th>Status</th></tr>${table}</table>`, buttons, await loadCardPhoto("signal_new", { signalId: shownRows[0].public_id }), values);
}

async function signalsResults(ctx: ScreenContext): Promise<DeskScreen> {
  const rows = await sql<{ public_id: string; symbol: string; status: string; outcome: string | null; pips: string | null }>(
    "select public_id, (select symbol from instruments where id = signals.instrument_id) as symbol, status, outcome, pips::text from signals where closed_at is not null and (published_at is not null or status <> 'CANCELLED') order by closed_at desc limit 8",
  ).catch(() => []);
  const values = await deskValues(ctx, { signal_count: String(rows.length) });
  if (!rows.length) {
    return screen("signals.results", `<h3>{e:stats} Results</h3><p>{e:info} No closed signal is on the desk yet.</p><p>{e:time} ${escapeText(String(values.next_session))}</p><p>{e:gold} Last price ${escapeText(String(values.price))}</p>`, [
      [iconButton("Today", "sig:today", "new_signal")],
    ], await loadCardPhoto("performance"), values);
  }
  const table = rows.map((row) => `<tr><td>${escapeText(row.symbol)}<br>${escapeText(row.public_id)}</td><td>${escapeText(shown(row.outcome ?? row.status, "closed"))}</td><td>${row.pips ? escapeText(row.pips) : "pips pending"}</td></tr>`).join("");
  const buttons = rows.map((row) => [iconButton(row.public_id, `sig:open:${row.public_id}`, "stats")]);
  return screen("signals.results", `<h3>{e:stats} Results</h3><table bordered><tr><th>Id</th><th>Outcome</th><th>Pips</th></tr>${table}</table>`, buttons, await loadCardPhoto("performance"), values);
}

async function performanceScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const period = ctx.period ?? "24H";
  const cutoff = new Date(Date.now()-(period==="24H"?24:period==="7D"?168:720)*3600_000).toISOString();
  const values = await deskValues(ctx, {
    ...await deskStatsLine(cutoff),
    period_label: period,
    win_rate_definition: "Only decided closed signals count. Ambiguous candles stay out.",
  });
  return screen("signals.performance", `<h3>{e:stats} Performance · ${period}</h3><p>{e:stats} ${escapeText(String(values.stats_line))}</p>`, [[
    iconButton(period === "24H" ? "· 24H" : "24H", "perf:24H", "stats", period === "24H" ? "primary" : undefined),
    iconButton(period === "7D" ? "· 7D" : "7D", "perf:7D", "report", period === "7D" ? "primary" : undefined),
    iconButton(period === "30D" ? "· 30D" : "30D", "perf:30D", "report", period === "30D" ? "primary" : undefined),
  ]], await loadCardPhoto("performance", { period }), values);
}

async function dailySummaryScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx, {
    ...await deskStatsLine(startOfIstDay()),
    summary_date: formatDeskTime(new Date(), "Asia/Kolkata"),
    period_label: "Today",
  });
  return screen("signals.summary", `<h1>{e:stats} Daily summary</h1><p>{e:stats} ${escapeText(String(values.stats_line))}</p><p>{e:info} Last result: ${escapeText(String(values.last_result))}</p>`, [
    [iconButton("Results", "sig:results", "stats"), iconButton("Performance", "sig:perf", "report")],
  ], await loadCardPhoto("summary", { userId: ctx.userId, name: ctx.firstName, period: "24H" }), values, { situation: "summary.daily" });
}

function noticeHtml(ctx: ScreenContext): string {
  return ctx.notice ? `<blockquote>{e:info} ${escapeText(ctx.notice)}</blockquote>` : "";
}

/** Uses its own situations: the stored copy variants tell people to type /alert and show no list. */
async function alertsScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const alerts = await sql<{ id: string; direction: string; price: string; is_active: boolean }>(
    "select id::text as id, direction, price::text, is_active from price_alerts where user_id = $1 order by is_active desc, id desc limit 12",
    [ctx.userId],
  ).catch(() => []);
  const values = await deskValues(ctx);
  const add = [iconButton("Set a price alert", "alp:new", "alert", "success")];
  const side = (direction: string) => (direction === "above" ? "Above" : "Below");
  const table = alerts.map((alert) => `<tr><td>{e:${alert.direction === "above" ? "chart_up" : "chart_down"}} ${side(alert.direction)}</td><td>${formatPrice(Number(alert.price))}</td><td>${alert.is_active ? "Waiting" : "Reached"}</td></tr>`).join("");
  const remove = alerts.filter((alert) => alert.is_active).map((alert) => iconButton(`Remove ${side(alert.direction).toLowerCase()} ${formatPrice(Number(alert.price))}`, `alp:del:${alert.id}`, "fail"));
  const rows: CopyButton[][] = [];
  for (let i = 0; i < remove.length; i += 2) rows.push(remove.slice(i, i + 2));
  return screen("signals.alerts", [
    "<h3>{e:alert} Price alerts</h3>",
    noticeHtml(ctx),
    `<p>{e:gold} Gold now <b>${escapeText(String(values.price))}</b></p>`,
    alerts.length ? `<table bordered><tr><th>Side</th><th>Price</th><th>Status</th></tr>${table}</table>` : "<p>No alert yet. Tap the button below and pick a level.</p>",
    "<details><summary>{e:info} How alerts work</summary><p>You get one message when gold reaches your level, then the alert turns off.</p></details>",
  ].join(""), [add, ...rows], await loadCardPhoto("live_price"), values, { situation: "alerts.buttons_list" });
}

async function newAlertScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const { alertChoices } = await import("@/lib/market/alert-buttons");
  const mid = (await loadSnapshotSafe())?.raw.mid ?? NaN;
  const choices = alertChoices(mid);
  const values = await deskValues(ctx);
  const column = (side: "above" | "below") => choices.filter((choice) => choice.side === side);
  const buttons: CopyButton[][] = [];
  const above = column("above");
  const below = column("below");
  for (let i = 0; i < Math.max(above.length, below.length); i += 1) {
    const row: CopyButton[] = [];
    if (above[i]) row.push(iconButton(`Above ${formatPrice(above[i].price)}`, `alp:set:above:${above[i].price}`, "chart_up", "success"));
    if (below[i]) row.push(iconButton(`Below ${formatPrice(below[i].price)}`, `alp:set:below:${below[i].price}`, "chart_down", "danger"));
    buttons.push(row);
  }
  return screen("signals.alert_new", [
    "<h3>{e:alert} Pick your level</h3>",
    noticeHtml(ctx),
    choices.length
      ? `<p>{e:gold} Gold now <b>${escapeText(String(values.price))}</b>. Tap a level and the alert is saved.</p>`
      : "<p>{e:info} The gold price is not available right now, so there are no levels to offer. Try again in a minute.</p>",
    "<details><summary>{e:info} Want an exact price?</summary><p>Send <code>/alert above 2675.50</code> or <code>/alert below 2620</code> with your own number.</p></details>",
  ].join(""), buttons, undefined, values, { situation: "alerts.buttons_new" });
}

async function signalDetail(ctx: ScreenContext): Promise<DeskScreen> {
  const publicId = ctx.signalId;
  const values = await deskValues(ctx);
  if (!publicId) return screen("signals.detail", `<h3>{e:new_signal} Signal detail</h3><p>{e:info} That signal id is missing. Open Today and pick a signal.</p>`, [], undefined, values);
  const signal = await loadSignalByPublicId(publicId);
  if (!signal || (!ctx.owner && ["DRAFT","VALIDATING","PENDING_APPROVAL","REJECTED"].includes(signal.status))) return screen("signals.detail", `<h3>{e:new_signal} Signal detail</h3><p>{e:info} No signal matches ${escapeText(publicId)}.</p>`, [], undefined, values);
  if (!signal.closed_at && (await openLevelsLock(ctx))(signal.symbol)) {
    return screen("signals.detail", `<h3>{e:vip} VIP signal ${escapeText(signal.public_id)}</h3><p>This signal is still open. Side, entry, stop and targets are for VIP members.</p><blockquote>{e:report} The full levels and the recorded result open here for everyone once it ends.</blockquote>`, [
      [iconButton("See VIP plans", "vip:plans", "vip", "primary")],
    ], undefined, values, { situation: "signals.detail_locked" });
  }
  await sql(
    "insert into signal_views (user_id, signal_id) values ($1,$2) on conflict (user_id, signal_id) do update set viewed_at = now()",
    [ctx.userId, signal.id],
  ).catch(() => undefined);
  await rememberSignalScreen(ctx.telegramUserId, signal.public_id);
  const targets = await loadTargets(signal.id);
  const snapshot = await loadSnapshotSafe();
  const settings = await loadSignalSettings().catch(() => null);
  const entry = Number(signal.entry);
  const stop = Number(signal.stop_loss);
  const tp1 = targets.find((target) => target.index === 1)?.price ?? targets[0]?.price ?? null;
  const tp2 = targets.find((target) => target.index === 2)?.price ?? null;
  const tp3 = targets.find((target) => target.index === 3)?.price ?? null;
  const price = signal.closed_at ? (signal.exit_price != null ? Number(signal.exit_price) : null) : signal.symbol && signal.symbol !== "XAUUSD" ? await latestMid(signal.symbol) : snapshot?.raw.mid ?? null;
  const direction = signal.direction === "SHORT" ? "SHORT" : "LONG";
  const progress = price !== null && tp1 !== null && [price,entry,stop,tp1].every(Number.isFinite) ? computeLiveProgress({
    direction,
    entry,
    stop,
    tp1,
    tp2,
    tp3,
    price,
    status: signal.status,
    pipSize: pipSizeFor(signal.symbol, settings?.pipSize ?? 0.1),
    digits: marketSpec(signal.symbol).digits,
  }) : null;
  const pending = "awaiting verified quote";
  const progressValues = progress ? liveProgressCopyValues(progress) : {progress_bar:pending,pct_from_stop:pending,pct_to_next:pending,pips_from_entry:pending,pips_to_next:pending,next_target:"TP1",next_target_price:tp1===null?"target pending":marketPrice(tp1, signal.symbol),now_price:price===null?pending:marketPrice(price, signal.symbol),progress_zone:pending,tp2:tp2===null?"no second target":marketPrice(tp2, signal.symbol),tp3:tp3===null?"no third target":marketPrice(tp3, signal.symbol)};
  const reward = signal.reward_risk && Number.isFinite(Number(signal.reward_risk))
    ? `${Number(signal.reward_risk).toFixed(2)} R`
    : "Reward to risk waits on these levels";
  const html = [
    `<h3>{e:new_signal} ${escapeText(marketSpec(signal.symbol).symbol)} · ${escapeText(signal.public_id)}</h3>`,
    `<table bordered compact><tr><th>Side</th><td>${direction}</td></tr><tr><th>Entry</th><td>${marketPrice(entry, signal.symbol)}</td></tr><tr><th>Stop</th><td>${marketPrice(stop, signal.symbol)}</td></tr><tr><th>TP1</th><td>${(tp1===null?"target pending":marketPrice(tp1, signal.symbol))}</td></tr><tr><th>TP2</th><td>${escapeText(progressValues.tp2)}</td></tr><tr><th>TP3</th><td>${escapeText(progressValues.tp3)}</td></tr><tr><th>Now</th><td>${escapeText(progressValues.now_price)}</td></tr><tr><th>Status</th><td>${escapeText(signal.status)}</td></tr></table>`,
    progress ? liveProgressFallbackHtml(progress) : `<p>{e:info} Live progress is waiting for a verified quote and target.</p>`,
    `<details><summary>{e:analysis} Trend</summary><p>${escapeText(signal.analysis_summary || "Trend notes appear with the signal when the engine records them.")}</p></details>`,
    `<details><summary>{e:chart_up} Key levels</summary><p>Entry ${marketPrice(entry, signal.symbol)}, stop ${marketPrice(stop, signal.symbol)}, TP1 ${(tp1===null?"target pending":marketPrice(tp1, signal.symbol))}, TP2 ${escapeText(progressValues.tp2)}, TP3 ${escapeText(progressValues.tp3)}.</p></details>`,
    `<details><summary>{e:risk} Risk plan</summary><p>Reward to risk on these levels is ${escapeText(reward)}. Size is your decision.</p></details>`,
    `<details><summary>{e:warning} What invalidates it</summary><p>${escapeText(signal.invalidation || "A close through the stop invalidates the idea.")}</p></details>`,
    `<footer>{e:time} ${escapeText(istNow())} · Updated from the live quote.</footer>`,
  ].join("");
  return screen("signals.detail", html, [[iconButton("Refresh", `sig:refresh:${signal.public_id}`, "time")]], await loadCardPhoto("signal_new", {signalId:signal.public_id}), {
    ...values,
    signal_id: signal.public_id,
    direction: direction === "SHORT" ? "SELL" : "BUY",
    entry: marketPrice(entry, signal.symbol),
    sl: marketPrice(stop, signal.symbol),
    tp1: (tp1===null?"target pending":marketPrice(tp1, signal.symbol)),
    signal_status: signal.status.replace(/_/g, " ").toLowerCase(),
    status: signal.status.replace(/_/g, " ").toLowerCase(),
    price: (price===null?pending:marketPrice(price, signal.symbol)),
    updated_at: signal.closed_at ? formatDeskTime(signal.closed_at) : shown(snapshot?.updatedCombined,"quote time pending"),
    ...progressValues,
  });
}

async function priceScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx);
  const html = `<h3>{e:gold} Live price</h3><p>{e:gold} ${escapeText(String(values.market_status))}</p><table bordered compact><tr><th>Field</th><th>Value</th></tr><tr><td>Mid</td><td>${escapeText(String(values.price))}</td></tr><tr><td>Bid</td><td>${escapeText(String(values.bid))}</td></tr><tr><td>Ask</td><td>${escapeText(String(values.ask))}</td></tr></table><footer>{e:time} ${escapeText(String(values.ist_time))}</footer>`;
  return screen("market.price", html, [[iconButton("Refresh", "mkt:price", "time"), iconButton("Charts", "mkt:charts", "chart_up")]], await loadCardPhoto("live_price"), values);
}

async function chartsMenu(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx);
  return screen("market.charts", `<h3>{e:chart_up} Charts</h3><p>{e:info} Pick a timeframe. The chart opens with its own tools.</p>`, [
    tfRow([...CHART_TIMEFRAMES], ctx.timeframe),
  ], await loadCardPhoto("live_price"), values);
}

const TF_LABELS: Record<string, string> = {
  M5: "M5 · 5 minute",
  M15: "M15 · 15 minute",
  M30: "M30 · 30 minute",
  H1: "H1 · 1 hour",
  H4: "H4 · 4 hour",
  D1: "D1 · daily",
};

const BIAS_LABELS: Record<string, string> = {
  bullish: "Bullish, higher highs and higher lows",
  bearish: "Bearish, lower highs and lower lows",
  neutral: "Sideways, no clear swing trend",
};

async function chartScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const timeframe = (ctx.timeframe && (CHART_TIMEFRAMES as readonly string[]).includes(ctx.timeframe) ? ctx.timeframe : "H1") as Timeframe;
  const prefs = await loadDeskPrefs(ctx.userId);
  let photo: DeskScreen["photo"];
  let biasKey = "";
  let support = "";
  let resistance = "";
  let captionPrice = "";
  let captionUpdated = "";
  let candleCount = 0;
  let available = false;
  try {
    const caption = await loadChartCaptionValues(timeframe);
    const candles = caption.candles;
    captionPrice = caption.price === "unavailable" ? "" : caption.price;
    captionUpdated = caption.updated_at;
    candleCount = candles.length;
    available = caption.available && candles.length > 0;
    const swings = confirmedSwings(candles);
    if (available) biasKey = structureBias(swings);
    const low = lastSwing(swings, "low");
    const high = lastSwing(swings, "high");
    const bounds = rangeBounds(candles, 30);
    const supportPrice = low?.price ?? bounds?.low ?? (candles.length ? Math.min(...candles.map((candle) => candle.low)) : null);
    const resistancePrice = high?.price ?? bounds?.high ?? (candles.length ? Math.max(...candles.map((candle) => candle.high)) : null);
    if (supportPrice != null) support = formatGoldPrice(supportPrice) ?? "";
    if (resistancePrice != null) resistance = formatGoldPrice(resistancePrice) ?? "";
    if (candles.length) {
      const png = await renderCandleChart({
        symbol: "XAUUSD",
        timeframe,
        provider: candles[0]?.provider ?? "market",
        candles,
        indicators: ctx.indicators !== false,
        levels: ctx.levels === false ? undefined : { support: supportPrice ?? undefined, resistance: resistancePrice ?? undefined },
        generatedAt: new Date().toISOString(),
        currentPrice: (await loadSnapshotSafe())?.raw.mid ?? null,
        timeZone: prefs.timezone,
      });
      photo = { buffer: png, filename: `xauusd-${timeframe}.png` };
    }
  } catch {
    photo = undefined;
  }
  const tfLabel = TF_LABELS[timeframe] ?? timeframe;
  const bias = biasKey ? BIAS_LABELS[biasKey] ?? biasKey : "Bias is waiting for fresh candles";
  const supportText = support || "Support is waiting for fresh candles";
  const resistanceText = resistance || "Resistance is waiting for fresh candles";
  const why = available
    ? `This ${tfLabel} view reads the latest ${candleCount} candles${captionPrice ? `, last close ${captionPrice}` : ""}. Bias comes from the confirmed swing highs and lows, and the key levels are the latest confirmed swings on this timeframe.`
    : `Fresh ${tfLabel} candles are on the way. The chart refreshes as soon as the feed answers.`;
  const indicatorsOn = ctx.indicators !== false;
  const levelsOn = ctx.levels !== false;
  const values = await deskValues(ctx, {
    timeframe: tfLabel,
    bias,
    support: supportText,
    resistance: resistanceText,
    why_view: why,
    candle_count: String(candleCount),
    price: shown(captionPrice, "quote pending"),
    updated_at: shown(captionUpdated, "update time pending"),
  });
  const html = [
    `<h3>{e:chart_up} Chart · ${escapeText(tfLabel)}</h3>`,
    `<p>{e:analysis} Bias: ${escapeText(bias)}</p>`,
    `<p>{e:chart_down} Support ${escapeText(supportText)} · {e:chart_up} Resistance ${escapeText(resistanceText)}</p>`,
    captionUpdated ? `<p>{e:gold} ${escapeText(captionPrice)} · {e:time} ${escapeText(captionUpdated)}</p>` : "",
    `<table bordered compact><tr><th>{e:chart_up} Field</th><th>{e:stats} Value</th></tr><tr><td>{e:time} Timeframe</td><td>${escapeText(tfLabel)}</td></tr><tr><td>{e:gold} Last close</td><td>${escapeText(String(values.price))}</td></tr><tr><td>{e:analysis} Bias</td><td>${escapeText(bias)}</td></tr><tr><td>{e:chart_down} Support</td><td>${escapeText(supportText)}</td></tr><tr><td>{e:chart_up} Resistance</td><td>${escapeText(resistanceText)}</td></tr><tr><td>{e:session} Session</td><td>${escapeText(String(values.session))}</td></tr></table>`,
    `<blockquote>{e:analysis} Wait for the candle to close.</blockquote>`,
    `<hr/>`,
    `<details><summary>{e:analysis} Trend</summary><p>Structure bias on this timeframe is ${escapeText(bias)}.</p></details>`,
    `<details><summary>{e:chart_up} Key levels</summary><p>Support ${escapeText(supportText)}. Resistance ${escapeText(resistanceText)}.</p></details>`,
    `<footer>{e:time} ${escapeText(String(values.ist_time))} · TELES FX V3 · times in IST</footer>`,
  ].join("");
  const built = screen("market.chart", html, [
    tfRow([...CHART_TIMEFRAMES], timeframe),
    [
      { text: indicatorsOn ? "Indicators on" : "Indicators off", callback_data: "cht:ind", icon_key: "stats", style: indicatorsOn ? "success" : undefined },
      { text: levelsOn ? "Key levels on" : "Key levels off", callback_data: "cht:lvl", icon_key: "analysis", style: levelsOn ? "success" : undefined },
    ],
    [{ text: "Why this view", callback_data: "cht:why", icon_key: "info" }],
  ], photo, values);
  built.appendHtml = ctx.chartWhy
    ? `<blockquote>{e:info} ${escapeText(why)}</blockquote>`
    : `<details><summary>{e:info} Why this view</summary><p>${escapeText(why)}</p></details>`;
  return built;
}

function tfRow(frames: string[], active?: string): CopyButton[] {
  return frames.filter((frame) => (CHART_TIMEFRAMES as readonly string[]).includes(frame)).map((frame) => ({
    text: frame,
    callback_data: `cht:tf:${frame}`,
    icon_key: frame === active ? "ok" : "chart_up",
    ...(frame === active ? { style: "primary" as const } : {}),
  }));
}

async function moodScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const model = await buildMoodScreenModel(String(ctx.telegramUserId));
  const values = await deskValues(ctx, model.values);
  return screen("market.mood", model.html, [[iconButton("Refresh", "mkt:mood", "time")]], await loadCardPhoto("live_price"), values);
}

async function calendarScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const prefs = await loadDeskPrefs(ctx.userId);
  const valuesBase = await deskValues(ctx);
  let week;
  try {
    week = await loadCalendarWeekView({ timeZone: prefs.timezone });
  } catch {
    return screen("market.calendar", `<h3>{e:calendar} Calendar</h3><p>{e:info} The calendar feed is quiet. No event was added by hand.</p><p>{e:time} ${escapeText(nextSessionLabel())}</p>`, [], await loadCardPhoto("calendar"), {
      ...valuesBase,
      range_label: "this week",
      event_count: "0",
      timezone_label: "IST",
    });
  }
  const values: CopyValues = {
    ...valuesBase,
    range_label: week.weekRange.replaceAll("–", " to "),
    event_count: String(week.eventCount),
    timezone_label: week.timezone === "Asia/Kolkata" ? "IST" : week.timezone,
  };
  if (!week.eventCount) {
    return screen("market.calendar", `<h3>{e:calendar} This week</h3><p>{e:info} No event is listed for ${escapeText(String(values.range_label))}.</p><p>{e:gold} Last price ${escapeText(String(values.price))}</p><p>{e:time} ${escapeText(String(values.next_session))}</p>`, [], await loadCardPhoto("calendar"), values);
  }
  const details = week.days.map((day) => {
    const table = day.events.map((event) => {
      const extras = [
        event.forecast != null ? `Forecast ${event.forecast}` : null,
        event.previous != null ? `Previous ${event.previous}` : null,
        event.actual != null ? `Actual ${event.actual}` : null,
      ].filter(Boolean).join(" · ");
      return `<tr><td>${escapeText(event.timeLabel)}</td><td>${escapeText(event.impactLabel)}</td><td>${escapeText(event.currency)}</td><td>${escapeText(event.name)}${extras ? `<br>${escapeText(extras)}` : ""}</td></tr>`;
    }).join("");
    return `<details><summary>{e:calendar} ${escapeText(day.label)}</summary><table bordered><tr><th>Time</th><th>Impact</th><th>Ccy</th><th>Event</th></tr>${table}</table></details>`;
  }).join("");
  return screen("market.calendar", `<h3>{e:calendar} This week</h3><p>{e:time} ${escapeText(String(values.range_label))} · ${escapeText(String(values.timezone_label))}</p>${details}`, [], await loadCardPhoto("calendar"), values);
}

async function newsScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx);
  const buttons = [[iconButton("Refresh", "mkt:news", "loading")]];
  const built = screen("market.news", "<h3>{e:news} Market news</h3><p>Market headlines are context, not trading instructions.</p>", buttons, undefined, values);
  // Rich copy variants replace the fallback HTML. Always append the actual provider
  // headlines so they remain visible on every one of the rotating variants.
  try {
    const items = await fetchNews(5);
    built.values = { ...values, news_sources: items.length ? [...new Set(items.map(item => item.publisher ?? item.source))].join(", ") : "No current headlines" };
    built.appendHtml = items.length ? "<h3>Latest sourced headlines</h3>" + items.map(item => {
      const when = item.publishedAt ? formatDeskTime(item.publishedAt) : "Time unavailable";
      const label = item.source === "biquote" ? "Gold market" : "Official macro context";
      return `<p><b><a href="${escapeText(item.url)}">${escapeText(item.title)}</a></b><br>${escapeText(item.publisher ?? item.source)} · ${escapeText(String(when))} · ${label}</p>`;
    }).join("") : "<p>No current headline was returned by the verified feeds. Tap Refresh to try again.</p>";
  } catch {
    built.values = { ...values, news_sources: "Feed temporarily unavailable" };
    built.appendHtml = "<p>{e:info} News feeds are temporarily unavailable. No headline was added by hand. Tap Refresh to retry.</p>";
  }
  return built;
}

async function vipPlans(ctx: ScreenContext, id: string): Promise<DeskScreen> {
  const settings = await loadCommercialSettings();
  const values = await deskValues(ctx);
  if (!planConfigured(settings)) {
    return screen(id, `<h3>{e:vip} VIP plans</h3><p>{e:info} No subscription price is configured yet. Plan prices appear here once they are configured.</p>`, [[{ ...iconButton("See benefits", "vip:benefits", "gift") }]], await loadCardPhoto("vip_member", { userId: ctx.userId, name: ctx.firstName, telegramUserId: ctx.telegramUserId }), {
      ...values,
      plan_rows: "Plan prices are shown in Stars on this screen.",
      plan_name: "VIP",
      stars_price: "price pending",
      plan_days: "length pending",
    });
  }
  const plans = settings.plans.map((plan) => ({ ...plan, name: displayPlanName(plan.name) }));
  const table = plans.map((plan) => `<tr><td>${escapeText(plan.name)}</td><td>${plan.starsPrice} Stars</td><td>${plan.durationDays ?? "open"} days</td></tr>`).join("");
  const buttons = plans.map((plan) => [iconButton(`Buy ${plan.name}`, `mem:pay:${plan.code}`, "vip", "primary")]);
  return screen(id, `<h3>{e:vip} ${id === "vip.renew" ? "Renew" : "Plans"}</h3><p>{e:premium} Status: <b>${escapeText(String(values.membership_status))}</b></p><table bordered><tr><th>Plan</th><th>Price</th><th>Length</th></tr>${table}</table>`, buttons, await loadCardPhoto("vip_member", { userId: ctx.userId, name: ctx.firstName, telegramUserId: ctx.telegramUserId }), {
    ...values,
    plan_rows: plans.map((plan) => `${plan.name}: ${plan.starsPrice} Stars`).join(" · "),
    plan_name: plans[0]?.name ?? "VIP",
    stars_price: String(plans[0]?.starsPrice ?? "price pending"),
    plan_days: String(plans[0]?.durationDays ?? "open"),
  });
}

async function vipStatus(ctx: ScreenContext): Promise<DeskScreen> {
  const membership = await currentMembership(ctx.userId);
  const prefs = await loadDeskPrefs(ctx.userId);
  const values = await deskValues(ctx);
  if (!membershipIsActive(membership)) {
    return screen("vip.status", `<h3>{e:vip} VIP status</h3><p>{e:info} VIP is not active on this account.</p><p>{e:gold} Free desk still shows the live quote ${escapeText(String(values.price))}.</p>`, [[iconButton("See plans", "vip:plans", "vip", "primary")]], await loadCardPhoto("vip_member", { userId: ctx.userId, name: ctx.firstName, telegramUserId: ctx.telegramUserId }), {
      ...values,
      expires_at: "no active expiry",
      auto_renew: "off",
    });
  }
  const until = membership?.expires_at ? formatDeskTime(membership.expires_at, prefs.timezone) : "open membership";
  return screen("vip.status", `<h3>{e:vip} VIP status</h3><p>{e:ok} VIP is active until <b>${escapeText(until)}</b>.</p>`, [[iconButton("Renew", "vip:renew", "vip", "primary")]], await loadCardPhoto("vip_member", { userId: ctx.userId, name: ctx.firstName, telegramUserId: ctx.telegramUserId }), {
    ...values,
    expires_at: until,
    auto_renew: (membership as { auto_renew?: boolean | null } | null)?.auto_renew === false ? "Off" : "On",
  });
}

async function vipBenefits(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx);
  return screen("vip.benefits", `<h3>{e:gift} VIP benefits</h3><ul><li>{e:vip} Signal channel access while membership is active</li><li>{e:gold} The same desk screens, with VIP status on Home</li><li>{e:referral} Referral rewards follow the published commission rule</li></ul><details><summary>{e:risk} What VIP does not do</summary><p>VIP does not change a signal outcome and does not promise profit.</p></details>`, [], await loadCardPhoto("vip_member", { userId: ctx.userId, name: ctx.firstName, telegramUserId: ctx.telegramUserId }), values);
}

async function profileScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx);
  return screen("me.profile", `<h3>{e:profile} Profile</h3><p>{e:welcome} ${escapeText(ctx.firstName)}</p><details><summary>{e:info} What this card uses</summary><p>Name, referrals and lessons come from your desk activity.</p></details>`, [[iconButton("My stats", "me:stats", "stats")]], await loadCardPhoto("profile", { userId: ctx.userId, name: ctx.firstName, telegramUserId: ctx.telegramUserId }), values);
}

async function statsScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const prefs = await loadDeskPrefs(ctx.userId);
  const stats = await loadPersonalStats(ctx.userId, prefs.timezone);
  const personal = personalStatsCopyValues(stats);
  const values = await deskValues(ctx, {
    ...personal,
    viewed_count: personal.signals_seen,
    streak_count: personal.personal_wins,
  });
  return screen("me.stats", personalStatsFallbackHtml(stats), [[iconButton("Profile card", "me:profile", "profile")]], await loadCardPhoto("profile", { userId: ctx.userId, name: ctx.firstName, telegramUserId: ctx.telegramUserId }), values);
}

async function referralsScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const dash = await referralDashboard(ctx.userId);
  const code = dash.code ?? referralCodeFor(ctx.telegramUserId);
  const link = referralDeepLink(env("TELEGRAM_BOT_USERNAME") || "TelesFxV3bot", code);
  const values = await deskValues(ctx, {
    referral_count: String(dash.joins),
    qualified_count: String(dash.paidConversions),
    commission_available: String(dash.balances.available ?? dash.balances.released ?? "0"),
    referral_link: link,
  });
  const html = `<h3>{e:referral} Referrals</h3><table bordered><tr><th>Joins</th><td>${dash.joins}</td></tr><tr><th>Paid</th><td>${dash.paidConversions}</td></tr><tr><th>Available</th><td>${dash.balances.available ?? dash.balances.released ?? "0"}</td></tr></table><p><code>${escapeText(link)}</code></p>`;
  return screen("me.referrals", html, [
    [{ text: "🔗 Copy link", copy_text: link, icon_key: "website" }],
    [iconButton("Request payout", "ref:payout", "money", "primary")],
  ], undefined, values);
}

async function boardScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx);
  return screen("me.board", `<h3>{e:leaderboard} Leaderboard</h3><p>{e:stats} ${escapeText(String(values.stats_line))}</p>`, [], await loadCardPhoto("leaderboard"), values);
}

function settingsScreen(): DeskScreen {
  return screen("me.settings", `<h3>{e:settings} Settings</h3><p>{e:info} Language, notifications and timezone.</p>`, hubButtons([
    { label: "Language", callback: "set:lang", emoji: "language" },
    { label: "Notifications", callback: "set:notify", emoji: "alert" },
    { label: "Timezone", callback: "set:tz", emoji: "time" },
  ]));
}

const LANGUAGE_NAMES: Record<string, string> = { en: "English", ar: "العربية", hi: "हिन्दी", ur: "اردو" };

function languageScreen(ctx: ScreenContext): DeskScreen {
  const language = screen("settings.language", `<h3>{e:language} Language</h3><p>{e:info} Current: <b>${escapeText(ctx.locale)}</b></p>`, [[
    iconButton("English", "lang:en", "language"),
    iconButton("العربية", "lang:ar", "language"),
  ], [
    iconButton("हिन्दी", "lang:hi", "language"),
    iconButton("اردو", "lang:ur", "language"),
  ]]);
  language.values = { language_name: LANGUAGE_NAMES[ctx.locale] ?? ctx.locale };
  return language;
}

async function notifyScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const linked = await notificationSettingsScreen({ userId: ctx.userId });
  return screen("settings.notify", linked.html, linked.buttons);
}

async function timezoneScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const prefs = await loadDeskPrefs(ctx.userId);
  const tz = screen("settings.timezone", `<h3>{e:time} Timezone</h3><p>{e:info} Current: <b>${escapeText(prefs.timezone)}</b></p>`, [[
    iconButton("IST", "tz:Asia/Kolkata", "time", "primary"),
    iconButton("UTC", "tz:UTC", "time"),
    iconButton("London", "tz:Europe/London", "time"),
  ]]);
  tz.values = { timezone: prefs.timezone === "Asia/Kolkata" ? "IST (Asia/Kolkata)" : prefs.timezone };
  return tz;
}

async function academyScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx, { page_lead: "Gold basics, signals, risk, sessions, glossary, and FAQ.", page_body: "Open a lesson. These pages are education, not financial advice." });
  return screen("academy", `<h3>{e:academy} Academy</h3><p>{e:info} Gold basics, signals, risk, sessions, glossary, and FAQ.</p><details><summary>{e:risk} Risk note</summary><p>These pages are education, not financial advice. Gold can move against you.</p></details>`, hubButtons([
    { label: "Gold basics", callback: "aca:lesson:gold", emoji: "gold" },
    { label: "Read signals", callback: "aca:lesson:signals", emoji: "new_signal" },
    { label: "Risk", callback: "aca:lesson:risk", emoji: "risk" },
    { label: "Sessions", callback: "aca:lesson:sessions", emoji: "calendar" },
    { label: "Glossary", callback: "aca:lesson:glossary", emoji: "info" },
    { label: "FAQ", callback: "aca:lesson:faq", emoji: "academy" },
  ]), await loadCardPhoto("character"), values);
}

async function lessonScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const slug = academyLessonSlug(ctx.lesson);
  const page = await loadDeskPage("academy", slug);
  const values = await deskValues(ctx, { page_lead: page.lead, page_body: page.body_html, lesson_number: slug });
  return screen("academy.lesson", `<h3>{e:academy} ${escapeText(page.title)}</h3><p>${escapeText(page.lead)}</p>${page.body_html}`, [
    [iconButton("Mark done", "academy:done", "ok", "success")],
  ], await loadCardPhoto("character"), values, { situation: `academy.${slug}` });
}

async function supportScreen(ctx: ScreenContext): Promise<DeskScreen> {
  const values = await deskValues(ctx, { page_lead: "Contact, Stars payments, refunds, terms, and how VIP works.", page_body: "Open a topic. Never share passwords, login codes, or wallet seed phrases." });
  return screen("support", `<h3>{e:support} Support</h3><p>{e:info} Contact, Stars payments, refunds, terms, and how VIP works.</p><details><summary>{e:lock} Stay safe</summary><p>Never share passwords, login codes, or wallet seed phrases.</p></details>`, hubButtons([
    { label: "Contact", callback: "sup:contact", emoji: "support" },
    { label: "Stars help", callback: "sup:stars", emoji: "money" },
    { label: "Refunds", callback: "sup:refund", emoji: "money" },
    { label: "Terms", callback: "sup:terms", emoji: "shield" },
    { label: "How VIP works", callback: "sup:vip", emoji: "vip" },
  ]), await loadCardPhoto("character"), values);
}

async function supportPageScreen(ctx: ScreenContext, rawSlug: string): Promise<DeskScreen> {
  const slug = supportSlug(rawSlug);
  const page = await loadDeskPage("support", slug);
  let body = page.body_html;
  if (slug === "terms") {
    const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'terms_text'").catch(() => null);
    if (typeof row?.value === "string" && row.value.trim()) {
      body = row.value.split(/\n{2,}/).map(part => `<p>${escapeText(part).replace(/\n/g, "<br>")}</p>`).join("");
    }
  }
  const values = await deskValues(ctx, { page_lead: page.lead, page_body: body });
  const buttons = slug === "contact"
    ? [[iconButton("Open ticket", "sup:ticket", "support", "primary")]]
    : slug === "vip"
      ? [[iconButton("VIP hub", "hub:vip", "vip", "primary")]]
      : [];
  return {
    id: `support.${slug}`,
    parent: "support",
    html: `<h3>{e:support} ${escapeText(page.title)}</h3><p>${escapeText(page.lead)}</p>${body}`,
    buttons: [...buttons, styledNav("support")],
    photo: await loadCardPhoto("character"),
    values,
    situation: `support.${slug}`,
  };
}

async function ownerLinkScreen(ctx: ScreenContext): Promise<DeskScreen> {
  if (!ctx.owner && !(await isOwnerAsync(ctx.telegramUserId))) {
    return screen("home", `<h3>{e:lock} Owner panel</h3><p>{e:info} This panel is limited to the owner.</p>`, homeFallbackButtons());
  }
  return screen("owner", `<h3>{e:settings} Owner panel</h3><p>{e:info} Open <code>/panel</code> for stats, signals, broadcast, settings and users.</p>`, [[iconButton("Open panel", "own:home", "settings", "primary")]]);
}

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}
