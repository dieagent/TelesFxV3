import type { Bot, Context } from "grammy";
import { isOwnerAsync, type Timeframe } from "@/lib/config";
import { CHART_TIMEFRAMES } from "@/lib/market/aggregate";
import { sql } from "@/lib/db";
import { setLocale } from "@/lib/users";
import { PARENT, screenForCallback } from "@/lib/nav/callbacks";
import { saveDeskPrefs } from "@/lib/nav/prefs";
import { formatPrice } from "@/lib/bot/format";
import { loadSnapshotSafe } from "@/lib/nav/premium";
import { presentDesk } from "@/lib/nav/present";
import { buildScreen, type ScreenContext } from "@/lib/nav/screens";

export async function openScreen(bot: Bot, ctx: Context, screenId: string, extra: Partial<ScreenContext> = {}): Promise<void> {
  if (!ctx.from) return;
  const user = extra.userId
    ? { id: extra.userId, locale: extra.locale ?? "en" }
    : null;
  const screenCtx: ScreenContext = {
    userId: extra.userId ?? user?.id ?? "0",
    telegramUserId: ctx.from.id,
    firstName: extra.firstName ?? ctx.from.first_name ?? "trader",
    locale: extra.locale ?? "en",
    owner: extra.owner ?? await isOwnerAsync(ctx.from.id),
    timeframe: extra.timeframe,
    chartWhy: extra.chartWhy,
    indicators: extra.indicators,
    levels: extra.levels,
    period: extra.period,
    signalId: extra.signalId,
    lesson: extra.lesson,
    notice: extra.notice,
  };
  if (screenId.startsWith("owner") && !screenCtx.owner) {
    await presentDesk(bot, ctx, await buildScreen("home", screenCtx));
    return;
  }
  const screen = await buildScreen(screenId, screenCtx);
  await presentDesk(bot, ctx, screen);
}

export async function handleNavCallback(
  bot: Bot,
  ctx: Context,
  data: string,
  base: ScreenContext,
): Promise<boolean> {
  if (data === "nav:home" || data === "menu:home") {
    await openScreen(bot, ctx, "home", base);
    return true;
  }
  if (data === "own:home" || data === "menu:owner") {
    const { openOwnerPanel } = await import("@/owner-panel");
    await openOwnerPanel(bot, ctx);
    return true;
  }
  if (data === "nav:back") {
    const chatId = ctx.chat?.id;
    const last = chatId ? await lastScreen(chatId) : null;
    if (last === "academy.lesson") {
      await openScreen(bot, ctx, "academy", base);
      return true;
    }
    if (last?.startsWith("support.")) {
      await openScreen(bot, ctx, "support", base);
      return true;
    }
    const currentParent = last ? PARENT[last] : "home";
    await openScreen(bot, ctx, currentParent ?? "home", base);
    return true;
  }
  if (data.startsWith("lang:") || data.startsWith("set:lang:")) {
    const locale = data.startsWith("lang:") ? data.slice(5) : data.slice(9);
    await setLocale(base.userId, locale);
    await openScreen(bot, ctx, "settings.language", { ...base, locale });
    return true;
  }
  if (data.startsWith("notify:")) {
    const { notificationKeyFromCallback } = await import("@/owner-panel/notifications");
    const { toggleNotificationPref } = await import("@/notifications/store");
    const key = notificationKeyFromCallback(data);
    if (key) await toggleNotificationPref(base.userId, key);
    await openScreen(bot, ctx, "settings.notify", base);
    return true;
  }
  if (data.startsWith("tz:")) {
    await saveDeskPrefs(base.userId, { timezone: data.slice(3) });
    await openScreen(bot, ctx, "settings.timezone", base);
    return true;
  }
  if (data === "academy:done") {
    await sql(
      `insert into education_progress (user_id, lesson_code) values ($1, 'basics')
       on conflict (user_id, lesson_code) do nothing`,
      [base.userId],
    );
    await openScreen(bot, ctx, "academy", base);
    return true;
  }
  if (data === "cht:ind" || data === "cht:lvl" || data === "cht:why" || data.startsWith("cht:tf:") || data.startsWith("chart:")) {
    const chatPrefs = await chartPrefs(ctx.chat?.id);
    let timeframe = chatPrefs.timeframe;
    let indicators = chatPrefs.indicators;
    let levels = chatPrefs.levels;
    if (data.startsWith("cht:tf:")) timeframe = data.slice(7).toUpperCase() as Timeframe;
    if (data.startsWith("chart:")) timeframe = data.slice(6).toUpperCase() as Timeframe;
    if (!(CHART_TIMEFRAMES as readonly string[]).includes(timeframe)) timeframe = "H1";
    if (data === "cht:ind") indicators = !indicators;
    if (data === "cht:lvl") levels = !levels;
    let chartWhy = chatPrefs.why;
    if (data === "cht:why") chartWhy = !chartWhy;
    await saveChartPrefs(ctx.chat?.id, { timeframe, indicators, levels, why: chartWhy });
    await openScreen(bot, ctx, "market.chart", { ...base, timeframe, indicators, levels, chartWhy });
    return true;
  }
  if (data.startsWith("perf:")) {
    const period = data.slice(5);
    await openScreen(bot, ctx, "signals.performance", {
      ...base,
      period: period === "7D" || period === "30D" ? period : "24H",
    });
    return true;
  }
  if (data.startsWith("sig:open:") || data.startsWith("sig:refresh:")) {
    const signalId = data.split(":")[2];
    await openScreen(bot, ctx, "signals.detail", { ...base, signalId });
    return true;
  }
  if (data.startsWith("alp:set:") || data.startsWith("alp:del:")) {
    const alerts = await import("@/lib/market/alert-buttons");
    let notice: string;
    let next = "signals.alerts";
    if (data.startsWith("alp:del:")) {
      notice = (await alerts.removePriceAlert(base.userId, data.slice("alp:del:".length))) ? "Alert removed." : "That alert is already gone.";
    } else {
      const choice = alerts.parseAlertChoice(data);
      const mid = (await loadSnapshotSafe())?.raw.mid ?? null;
      const result = choice ? await alerts.savePriceAlert(base.userId, choice, mid) : "crossed";
      const level = choice ? `${choice.side} ${formatPrice(choice.price)}` : "";
      notice = {
        saved: `Alert saved: ${level}. You get one message when gold reaches it.`,
        exists: `You already have an alert ${level}.`,
        crossed: "Gold has already passed that level. Pick a new one.",
        full: `You already have ${alerts.MAX_ACTIVE_ALERTS} active alerts. Remove one first.`,
      }[result];
      if (result === "crossed") next = "signals.alert_new";
    }
    await openScreen(bot, ctx, next, { ...base, notice });
    return true;
  }
  if (data.startsWith("aca:lesson:")) {
    await openScreen(bot, ctx, "academy.lesson", { ...base, lesson: data.slice("aca:lesson:".length) });
    return true;
  }
  if (data === "sup:ticket") {
    await sql(
      "insert into support_threads (user_id, topic) values ($1, 'general')",
      [base.userId],
    ).catch(() => undefined);
    await openScreen(bot, ctx, "support.contact", base);
    return true;
  }
  if (data.startsWith("sup:") && data !== "sup:home") {
    await openScreen(bot, ctx, `support.${data.slice(4)}`, base);
    return true;
  }
  const screenId = screenForCallback(data);
  if (!screenId) return false;
  await openScreen(bot, ctx, screenId, base);
  return true;
}

async function lastScreen(chatId: number): Promise<string | null> {
  const { sqlOne } = await import("@/lib/db");
  const row = await sqlOne<{ last_screen: string | null }>(
    "select last_screen from chat_nav_state where chat_id = $1",
    [chatId],
  ).catch(() => null);
  return row?.last_screen ?? null;
}

async function chartPrefs(chatId: number | undefined): Promise<{ timeframe: Timeframe; indicators: boolean; levels: boolean; why: boolean }> {
  if (!chatId) return { timeframe: "H1", indicators: true, levels: true, why: false };
  const { sqlOne } = await import("@/lib/db");
  const row = await sqlOne<{ prefs: { timeframe?: Timeframe; indicators?: boolean; levels?: boolean; why?: boolean } }>(
    "select prefs from chat_nav_state where chat_id = $1",
    [chatId],
  ).catch(() => null);
  return {
    timeframe: row?.prefs?.timeframe && (CHART_TIMEFRAMES as readonly string[]).includes(row.prefs.timeframe) ? row.prefs.timeframe : "H1",
    indicators: row?.prefs?.indicators !== false,
    levels: row?.prefs?.levels !== false,
    why: row?.prefs?.why === true,
  };
}

async function saveChartPrefs(chatId: number | undefined, prefs: { timeframe: Timeframe; indicators: boolean; levels: boolean; why?: boolean }): Promise<void> {
  if (!chatId) return;
  await sql(
    `insert into chat_nav_state (chat_id, prefs, updated_at) values ($1, $2::jsonb, now())
     on conflict (chat_id) do update set prefs = chat_nav_state.prefs || excluded.prefs, updated_at = now()`,
    [chatId, JSON.stringify(prefs)],
  ).catch(() => undefined);
}
