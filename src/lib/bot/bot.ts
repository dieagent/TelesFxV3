import { sendRichDesk } from "@/copy/sendRich";
import { Bot, InlineKeyboard, InputFile, type Context } from "grammy";
import { isOwnerAsync, TIMEFRAMES, type Timeframe } from "@/lib/config";
import { claimOwner, refreshOwnerIds, rememberChatId } from "@/lib/owner-ids";
import { sql, sqlOne } from "@/lib/db";
import { renderCandleChart } from "@/lib/charts/render";
import { loadCandles, loadQuote, persistMarketSnapshot } from "@/lib/market/service";
import { fetchCalendar, fetchNews } from "@/lib/market/biquote";
import { isInVipChannel } from "@/lib/membership/channel";
import { acceptRisk, attributeReferral, setLocale, upsertTelegramUser } from "@/lib/users";
import { parseStartPayload, referralCodeFor } from "@/lib/referrals";
import { approvalKeyboard, backMenu, chartMenu, languageMenu, ownerMenu, performanceMenu } from "@/lib/bot/keyboards";
import { formatPrice } from "@/lib/bot/format";
import { renderLiveCard } from "@/lib/cards/renderLive";
import { discardDraft, listTemplateKinds, loadTemplate, loadTheme, publishDraft, saveDraft, setPath } from "@/lib/cards/store";
import { answerDeskQuestion, draftMarketBrief, ownerCopilot, triageSupport } from "@/lib/ai/features";
import { isAiEnabled, setAiEnabled } from "@/lib/ai/flag";
import { businessSummary } from "@/lib/business";
import { enqueueOwnerLog, ownerLogGroupId, setOwnerLogGroupId } from "@/lib/owner-log";
import { resetRegisteredUpdates, trackBotHandlers } from "@/lib/bot/events";
import { canonicalCallback } from "@/lib/bot/callbacks";
import { ensurePrivateDeskTopics } from "@/lib/bot/topics";
import { copyCaption, sendCopy } from "@/lib/copy/send";
import { discardCopyDraft, publishCopyDraft, renderCopy, saveCopyDraft } from "@/lib/copy/store";
import { sessionLabel } from "@/lib/sessions";
import { approveSignal, editSignalLevels, pendingApprovalCards, rejectSignal } from "@/lib/signals/approval";
import { sendApprovalCard } from "@/lib/signals/approval-card";
import { loadSignalSettings, setSetting } from "@/lib/signals/settings";
import { changePublicationSetting } from "@/lib/signals/automation";
import { verifiedStats } from "@/lib/signals/stats";
import { botTransport } from "@/lib/telegram/transport";
import { registerMembershipHandlers } from "@/lib/bot/membership";
import { registerEmojiHandlers } from "@/lib/emoji/commands";
import { registerChannelEmojiCommand } from "@/lib/telegram/channel-emoji-command";
import { cachedBotToken, resolveBotToken } from "@/lib/telegram/token";
import { consumeOwnerPanelText, registerOwnerPanel } from "@/owner-panel";
import { registerNotificationSettings } from "@/notifications";

let botSingleton: Bot | null = null;
let botTokenUsed = "";

export function resetBot(): void {
  botSingleton = null;
  botTokenUsed = "";
}

export async function getBotAsync(): Promise<Bot> {
  await resolveBotToken();
  return getBot();
}

export function getBot(): Bot {
  const token = cachedBotToken();
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  if (botSingleton && botTokenUsed === token) return botSingleton;
  const bot = new Bot(token);
  resetRegisteredUpdates();
  trackBotHandlers(bot);
  bot.use(async (ctx, next) => {
    await next();
    if (ctx.callbackQuery) {
      await ctx.answerCallbackQuery().catch(() => undefined);
    }
  });
  // The consent gate runs before every private-chat feature handler (including
  // membership, owner UI and old callbacks), not only /start.
  bot.use(async (ctx, next) => {
    if (!ctx.from) return next();
    if (ctx.preCheckoutQuery) {
      const user = await userFromCtx(ctx);
      if (!user.risk_accepted_at) {
        await ctx.answerPreCheckoutQuery(false, { error_message: "Please open the bot and accept the risk agreement before checkout." });
        return;
      }
      return next();
    }
    if (ctx.chat?.type !== "private" || (!ctx.message && !ctx.callbackQuery) || ctx.message?.successful_payment) return next();
    const text = ctx.message?.text ?? "";
    // /start preserves referrals; terms and payment help remain available before consent.
    if (/^\/(?:start|terms|paysupport|claim)(?:@\w+)?(?:\s|$)/i.test(text)) return next();
    const user = await userFromCtx(ctx);
    if (user.risk_accepted_at) return next();
    const raw = ctx.callbackQuery && "data" in ctx.callbackQuery ? String(ctx.callbackQuery.data) : "";
    const action = canonicalCallback(raw);
    if (ctx.callbackQuery) await ctx.answerCallbackQuery().catch(() => undefined);
    if (action === "onboard:accept") {
      await acceptRisk(user.id);
      const { openScreen } = await import("@/lib/nav/open");
      await openScreen(bot, ctx, "home", { userId: user.id, firstName: ctx.from.first_name ?? "trader", locale: user.locale });
      return;
    }
    if (action === "ob:risk:decline") {
      await sendCopy(bot, ctx, "onboarding.agreement_declined", {}, {}, user.locale);
      return;
    }
    if (raw === "ob:terms" || raw === "legal:terms") {
      await showAgreementTerms(bot, ctx, user.locale);
      return;
    }
    if (action.startsWith("lang:")) {
      const locale = action.slice(5);
      if (["en", "ar", "hi", "ur"].includes(locale)) {
        await setLocale(user.id, locale);
        await showAgreement(bot, ctx, locale);
        return;
      }
    }
    await showAgreement(bot, ctx, user.locale);
  });
  registerMembershipHandlers(bot);
  registerEmojiHandlers(bot);
  registerChannelEmojiCommand(bot);
  registerOwnerPanel(bot);
  registerNotificationSettings(bot);
  bot.on("purchased_paid_media", async () => {
    // Paid media purchases are acknowledged by Telegram. No desk entitlement is granted here.
  });
  register(bot);
  botSingleton = bot;
  botTokenUsed = token;
  return bot;
}

async function userFromCtx(ctx: { api?: Pick<Bot["api"], "getChatMember">; from?: { id: number; username?: string; first_name?: string; last_name?: string; language_code?: string; is_premium?: boolean } }) {
  if (!ctx.from) throw new Error("missing telegram user");
  const telegramUserId = ctx.from.id;
  return upsertTelegramUser({
    telegramUserId: ctx.from.id,
    username: ctx.from.username,
    firstName: ctx.from.first_name,
    lastName: ctx.from.last_name,
    languageCode: ctx.from.language_code,
    isPremium: ctx.from.is_premium,
    inVipChannel: ctx.api ? () => isInVipChannel(ctx.api!, telegramUserId) : undefined,
  });
}

async function showAgreement(bot: Bot, ctx: Context, locale: string): Promise<void> {
  await sendCopy(bot, ctx, "onboarding.agreement", { first_name: ctx.from?.first_name ?? "trader" }, {}, locale);
}

async function showAgreementTerms(bot: Bot, ctx: Context, locale: string): Promise<void> {
  const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'terms_text'");
  const terms = typeof row?.value === "string" && row.value.trim() ? row.value : "Terms are not configured yet. Ask the owner before purchasing.";
  await sendCopy(bot, ctx, "onboarding.agreement_terms", { terms_full: terms }, {}, locale);
}

async function deskValues(userId: string, firstName: string): Promise<Record<string, string>> {
  let price = "unavailable";
  let marketStatus = "unavailable";
  try {
    const loaded = await loadQuote();
    price = formatPrice(loaded.quote.mid);
    marketStatus = loaded.statusLabel;
  } catch {
    price = "unavailable";
  }
  const membership = await sqlOne<{ status: string }>(
    "select status from memberships where user_id = $1 order by id desc limit 1",
    [userId],
  );
  return {
    first_name: firstName,
    price,
    market_status: marketStatus,
    membership_status: membership?.status ?? "none",
  };
}

function ownerKeyboard(keyboard: InlineKeyboard | undefined, owner: boolean): InlineKeyboard | undefined {
  if (!owner) return keyboard;
  const next = keyboard ?? new InlineKeyboard();
  next.row().text("Owner desk", "menu:owner").danger();
  return next;
}

function register(bot: Bot) {
  bot.command("start", async (ctx) => {
    if (!ctx.from) return;
    const user = await userFromCtx(ctx);
    const parsed = parseStartPayload(ctx.message?.text);
    if (parsed.kind === "referral") {
      await attributeReferral(user.id, parsed.code, ctx.from.id);
    }
    if (ctx.chat.type === "private") {
      await ensurePrivateDeskTopics(bot, ctx.chat.id, user.id);
    }
    if (!user.risk_accepted_at) {
      await showAgreement(bot, ctx, user.locale);
      return;
    }
    const { deepLinkScreen } = await import("@/lib/nav/callbacks");
    const { openScreen } = await import("@/lib/nav/open");
    const screen = parsed.kind === "screen" ? deepLinkScreen(parsed.screen) ?? "home" : "home";
    await openScreen(bot, ctx, screen, {
      userId: user.id,
      firstName: ctx.from.first_name ?? "trader",
      locale: user.locale,
    });
  });

  bot.command("menu", async (ctx) => {
    if (!ctx.from) return;
    const user = await userFromCtx(ctx);
    const { openScreen } = await import("@/lib/nav/open");
    await openScreen(bot, ctx, "home", { userId: user.id, firstName: ctx.from.first_name ?? "trader", locale: user.locale });
  });

  bot.command("price", async (ctx) => {
    if (!ctx.from) return;
    const user = await userFromCtx(ctx);
    const { openScreen } = await import("@/lib/nav/open");
    await openScreen(bot, ctx, "market.price", { userId: user.id, firstName: ctx.from.first_name ?? "trader", locale: user.locale });
  });

  bot.on("callback_query:data", async (ctx) => {
    const data = canonicalCallback(ctx.callbackQuery.data);
    const user = await userFromCtx(ctx);
    await ctx.answerCallbackQuery();
    const chatId = ctx.chat?.id;
    if (!chatId || !ctx.from) return;

    if (data.startsWith("emoji:")) return;
    if (data.startsWith("cardgallery:")) {
      const position=Number(data.slice(12));
      if (Number.isInteger(position)) await (await import("@/lib/cards/gallery")).showGallery(bot,ctx,position);
      return;
    }

    if (data.startsWith("vipch:")) {
      if (!await isOwnerAsync(ctx.from.id)) {
        const { openScreen } = await import("@/lib/nav/open");
        await openScreen(bot, ctx, "home", { userId: user.id, firstName: ctx.from.first_name ?? "trader", locale: user.locale });
        return;
      }
      const { confirmVipChannel, declineVipChannel } = await import("@/lib/membership/channel");
      const chatId = Number(data.split(":")[2]);
      const channelApi = {
        getChatMember: async (id: number | string, userId: number) => (await bot.api.getChatMember(id, userId)) as unknown as Record<string, unknown>,
        getChatMemberCount: (id: number | string) => bot.api.getChatMemberCount(id),
      };
      if (data.startsWith("vipch:yes:") && Number.isFinite(chatId)) {
        await confirmVipChannel({ bot, api: channelApi, botId: ctx.me.id, chatId, actorTelegramId: ctx.from.id });
        return;
      }
      if (data.startsWith("vipch:no:") && Number.isFinite(chatId)) {
        await declineVipChannel({ bot, chatId, actorTelegramId: ctx.from.id });
        return;
      }
    }

    const { handleNavCallback } = await import("@/lib/nav/open");
    const navHandled = await handleNavCallback(bot, ctx, data, {
      userId: user.id,
      telegramUserId: ctx.from.id,
      firstName: ctx.from.first_name ?? "trader",
      locale: user.locale,
      owner: await isOwnerAsync(ctx.from.id),
    });
    if (navHandled) return;

    if (data.startsWith("lang:")) {
      const locale = data.slice(5);
      await setLocale(user.id, locale);
      await sendCopy(bot, ctx, "settings.language_saved", { language_name: locale }, {}, locale);
      if (!user.risk_accepted_at) {
        await sendCopy(bot, ctx, "onboarding.risk_ack", {}, {}, locale);
        return;
      }
      const values = await deskValues(user.id, ctx.from.first_name ?? "trader");
      await sendCopy(bot, ctx, "menu.main", values, {}, locale);
      return;
    }

    if (data === "ob:terms") {
      await showAgreementTerms(bot, ctx, user.locale);
      return;
    }

    if (data === "legal:risk" || data === "ob:start") {
      await sendCopy(bot, ctx, "onboarding.risk_ack", {}, {}, user.locale);
      return;
    }

    if (data === "ob:risk:decline") {
      await sendCopy(bot, ctx, "onboarding.risk_declined", {}, {}, user.locale);
      return;
    }

    if (data === "onboard:accept") {
      await acceptRisk(user.id);
      const { openScreen } = await import("@/lib/nav/open");
      await openScreen(bot, ctx, "home", { userId: user.id, firstName: ctx.from.first_name ?? "trader", locale: user.locale });
      return;
    }

    if (data === "menu:home") {
      const values = await deskValues(user.id, ctx.from.first_name ?? "trader");
      const rendered = await renderCopy("menu.main", values, {}, user.locale);
      const { keyboardFromCopy } = await import("@/lib/copy/keyboard");
      await sendCopy(bot, ctx, "menu.main", values, {}, user.locale, ownerKeyboard(keyboardFromCopy(rendered.buttons), await isOwnerAsync(ctx.from.id)));
      return;
    }

    if (data === "menu:market") {
      try {
        const { quote, stale } = await loadQuote();
        const png = await renderLiveCard("price");
        const caption = await copyCaption("market.live_price", {
          price: formatPrice(quote.mid),
          bid: formatPrice(quote.bid),
          ask: formatPrice(quote.ask),
          spread: formatPrice(quote.spread),
          change: "unavailable",
          change_pct: "unavailable",
          session: sessionLabel(),
          updated_at: quote.sourceTimestamp,
          data_source: `${quote.provider}/${quote.sourceLabel}${stale ? " · delayed" : ""}`,
        }, {}, user.locale);
        await ctx.replyWithPhoto(new InputFile(png, "xauusd-price.png"), {
          caption: caption.caption,
          parse_mode: "HTML",
          reply_markup: caption.keyboard ?? chartMenu(),
        });
        await sendCopy(bot, ctx, "market.snapshot", {
          price: formatPrice(quote.mid),
          bid: formatPrice(quote.bid),
          ask: formatPrice(quote.ask),
          spread: formatPrice(quote.spread),
          day_high: "—",
          day_low: "—",
          change: "unavailable",
          change_pct: "unavailable",
          session: sessionLabel(),
          market_status: stale ? "delayed" : "live",
          updated_at: quote.sourceTimestamp,
          data_source: `${quote.provider}/${quote.sourceLabel}`,
        }, {}, user.locale);
      } catch {
        await sendCopy(bot, ctx, "market.unavailable", {}, {}, user.locale);
      }
      return;
    }

    if (data === "menu:chart") {
      await sendCopy(bot, ctx, "charts.menu", {}, {}, user.locale);
      return;
    }

    if (data.startsWith("chart:")) {
      const timeframe = data.slice(6) as Timeframe;
      if (!TIMEFRAMES.includes(timeframe)) {
        await sendCopy(bot, ctx, "charts.menu", {}, {}, user.locale);
        return;
      }
      try {
        const { candles } = await loadCandles(timeframe, 80);
        const png = await renderCandleChart({
          symbol: "XAUUSD",
          timeframe,
          provider: candles[0]?.provider ?? "unknown",
          candles,
        });
        const last = candles.at(-1);
        const first = candles[0];
        const changePct = first && last && first.close ? (((last.close - first.close) / first.close) * 100).toFixed(2) : "unavailable";
        const caption = await copyCaption("charts.ready", {
          timeframe,
          price: last ? formatPrice(last.close) : "unavailable",
          change_pct: changePct === "unavailable" ? "unavailable" : `${changePct}%`,
          candle_count: String(candles.length),
          updated_at: last?.openTime ?? "time unavailable",
          data_source: candles[0]?.provider ?? "unknown",
        }, {}, user.locale);
        await ctx.replyWithPhoto(new InputFile(png, `xauusd-${timeframe}.png`), {
          caption: caption.caption,
          parse_mode: "HTML",
          reply_markup: caption.keyboard ?? chartMenu(),
        });
      } catch {
        await sendCopy(bot, ctx, "charts.failed", {}, {}, user.locale);
      }
      return;
    }

    if (data === "menu:signals") {
      const rows = await sql<{ public_id: string; symbol: string; is_open: boolean; status: string; direction: string; entry: string; entry_zone_low: string | null; entry_zone_high: string | null }>(
        "select public_id, (select symbol from instruments where id = signals.instrument_id) as symbol, closed_at is null as is_open, status, direction, entry, entry_zone_low, entry_zone_high from signals where closed_at is not null or published_at is not null order by id desc limit 8",
      ).then(async (found) => {
        const { openLevelsLock } = await import("@/lib/signals/extras");
        const isLocked = await openLevelsLock({ userId: user.id, owner: await isOwnerAsync(ctx.from.id) });
        return found.filter((row) => !row.is_open || !isLocked(row.symbol));
      });
      if (!rows.length) {
        await sendCopy(bot, ctx, "signal.list_empty", {}, {}, user.locale);
        return;
      }
      await sendCopy(bot, ctx, "signal.list_active", { updated_at: new Date().toISOString() }, {
        signal_rows: rows.map((row) => ({
          signal_id: row.public_id,
          direction: row.direction,
          direction_icon: row.direction === "SHORT" ? "🔴" : "🟢",
          entry_low: row.entry_zone_low ?? row.entry,
          entry_high: row.entry_zone_high ?? row.entry,
          signal_status: row.status,
        })),
      }, user.locale);
      return;
    }

    if (data.startsWith("sig:")) {
      if (!await isOwnerAsync(ctx.from.id)) {
        await ctx.reply("Signal approval is restricted to the owner.", { reply_markup: new InlineKeyboard().text("Back", "nav:back").text("Home", "nav:home") });
        const tapped = ctx.callbackQuery.message && "message_id" in ctx.callbackQuery.message ? ctx.callbackQuery.message.message_id : null;
        if (ctx.chat?.id && tapped) await bot.api.deleteMessage(ctx.chat.id, tapped).catch(() => undefined);
        return;
      }
      const [, action, publicId] = data.split(":");
      const transport = botTransport(bot);
      if (action === "approve" && publicId) {
        const result = await approveSignal(publicId, ctx.from.id, transport);
        await ctx.reply(result.message, { reply_markup: new InlineKeyboard().text("Back", "nav:back").text("Home", "nav:home") });
        const tapped = ctx.callbackQuery.message && "message_id" in ctx.callbackQuery.message ? ctx.callbackQuery.message.message_id : null;
        if (ctx.chat?.id && tapped) await bot.api.deleteMessage(ctx.chat.id, tapped).catch(() => undefined);
        return;
      }
      if (action === "reject" && publicId) {
        const result = await rejectSignal(publicId, ctx.from.id);
        await ctx.reply(result.message, { reply_markup: new InlineKeyboard().text("Back", "nav:back").text("Home", "nav:home") });
        return;
      }
    }

    if (data === "menu:calendar") {
      try {
        const events = await fetchCalendar(8);
        const png = await renderLiveCard("calendar");
        if (!events.length) {
          await ctx.replyWithPhoto(new InputFile(png, "calendar.png"), { reply_markup: backMenu() });
          await sendCopy(bot, ctx, "calendar.empty", { range_label: "today" }, {}, user.locale);
          return;
        }
        await ctx.replyWithPhoto(new InputFile(png, "calendar.png"));
        await sendCopy(bot, ctx, "calendar.today", {
          date: new Date().toISOString().slice(0, 10),
          timezone: "UTC",
          calendar_source: events[0]?.source ?? "biquote",
        }, {
          event_rows: events.map((event) => ({
            impact_icon: event.importance === "high" ? "🔴" : event.importance === "medium" ? "🟠" : "🟡",
            event_time: event.time,
            currency: event.currency ?? event.countryCode,
            event_name: event.name,
            forecast: event.forecast ?? "awaited",
            previous: event.previous ?? "awaited",
            actual: event.actual ?? "awaited",
          })),
        }, user.locale);
      } catch {
        await sendCopy(bot, ctx, "calendar.unavailable", {}, {}, user.locale);
      }
      return;
    }

    if (data === "menu:performance" || data.startsWith("perf:")) {
      const period = data.startsWith("perf:") ? (data.slice(5) as "24H" | "7D" | "30D") : "24H";
      try {
        const png = await renderLiveCard("performance", { period });
        await ctx.replyWithPhoto(new InputFile(png, "performance.png"), { reply_markup: performanceMenu() });
      } catch {
        await sendCopy(bot, ctx, "performance.empty", { period_label: period }, {}, user.locale);
      }
      return;
    }

    if (data === "menu:profile") {
      const png = await renderLiveCard("profile", { userId: user.id, name: ctx.from.first_name ?? "Member", telegramUserId: ctx.from.id });
      await ctx.replyWithPhoto(new InputFile(png, "profile.png"), { reply_markup: backMenu() });
      return;
    }

    if (data === "menu:board") {
      const png = await renderLiveCard("leaderboard");
      await ctx.replyWithPhoto(new InputFile(png, "leaderboard.png"), { reply_markup: backMenu() });
      return;
    }

    if (data === "menu:news") {
      try {
        const items = await fetchNews(5);
        if (!items.length) {
          await sendCopy(bot, ctx, "news.empty", {}, {}, user.locale);
          return;
        }
        await sendCopy(bot, ctx, "news.latest", {
          news_sources: [...new Set(items.map((item) => item.publisher ?? item.source))].join(", "),
        }, {
          news_rows: items.map((item) => ({
            news_title: item.title,
            news_url: item.url,
            news_source: item.publisher ?? item.source,
            published_at: item.publishedAt ?? "time unavailable",
          })),
        }, user.locale);
      } catch {
        await sendCopy(bot, ctx, "news.unavailable", {}, {}, user.locale);
      }
      return;
    }

    if (data === "menu:alerts") {
      const alerts = await sql<{ id: string; direction: string; price: string; is_active: boolean }>(
        "select id::text as id, direction, price, is_active from price_alerts where user_id = $1 order by id desc limit 8",
        [user.id],
      );
      if (!alerts.length) {
        await sendCopy(bot, ctx, "alerts.empty", {}, {}, user.locale);
        return;
      }
      await sendCopy(bot, ctx, "alerts.list", {}, {
        alert_rows: alerts.map((alert) => ({
          alert_id: alert.id,
          alert_condition: alert.direction,
          alert_price: alert.price,
          alert_status: alert.is_active ? "active" : "done",
        })),
      }, user.locale);
      return;
    }

    if (data === "menu:academy") {
      await sendCopy(bot, ctx, "academy.what_is_xauusd", {}, {}, user.locale);
      await sendCopy(bot, ctx, "academy.lesson", {
        lesson_number: "1",
        lesson_title: "How this desk treats a signal",
        lesson_body: "A signal is a research record, not an order. Entry, stop, and targets come from stored candles. If one candle touches both stop and target, the outcome stays ambiguous. Win rate uses only decided closed signals.",
        lessons_total: "1",
      }, {}, user.locale);
      return;
    }

    if (data === "academy:done") {
      await sql(
        `insert into education_progress (user_id, lesson_code) values ($1, 'basics')
         on conflict (user_id, lesson_code) do nothing`,
        [user.id],
      );
      await sendCopy(bot, ctx, "academy.complete", {}, {}, user.locale);
      return;
    }

    if (data === "menu:referrals" || data === "menu:membership" || data.startsWith("ref:") || data.startsWith("mem:") || data.startsWith("own:")) {
      return;
    }

    if (data === "menu:support") {
      const thread = await sqlOne<{ id: string }>(
        "insert into support_threads (user_id, topic) values ($1, 'general') returning id::text as id",
        [user.id],
      );
      await sendCopy(bot, ctx, "support.ticket_opened", {
        ticket_id: thread?.id ?? "pending",
        first_name: ctx.from.first_name ?? "trader",
      }, {}, user.locale);
      return;
    }

    if (data === "menu:language") {
      await sendCopy(bot, ctx, "settings.language", { language_name: user.locale }, {}, user.locale, languageMenu());
      return;
    }

    if (data.startsWith("owner:") || data.startsWith("adm:") || data === "menu:owner") {
      if (!await isOwnerAsync(ctx.from.id)) {
        await sendCopy(bot, ctx, "admin.denied", {}, {}, user.locale);
        return;
      }
      if (data === "menu:owner") {
        const pending = await sqlOne<{ n: string }>("select count(*)::text as n from signals where status = 'PENDING_APPROVAL'");
        const payouts = await sqlOne<{ n: string }>("select count(*)::text as n from payout_records where status = 'requested'");
        const tickets = await sqlOne<{ n: string }>("select count(*)::text as n from support_threads where status = 'open'");
        await sendCopy(bot, ctx, "menu.main_owner", {
          first_name: ctx.from.first_name ?? "Owner",
          system_status: "online",
          pending_signals: pending?.n ?? "0",
          pending_payouts: payouts?.n ?? "0",
          open_tickets: tickets?.n ?? "0",
        }, {}, user.locale, ownerMenu());
        return;
      }
      if (data === "owner:health") {
        const health = await sqlOne<{ status: string; detail: string; created_at: string }>(
          "select status, detail, created_at from data_health_events order by id desc limit 1",
        );
        const ai = await isAiEnabled();
        await sendCopy(bot, ctx, "admin.health", {
          market_feed_status: health ? `${health.status}: ${health.detail}` : "no health rows yet",
          calendar_feed_status: "checked on request",
          news_feed_status: "checked on request",
          database_status: "reachable",
          ai_status: ai ? "on" : "off",
          last_signal_at: "not recorded",
          checked_at: new Date().toISOString(),
        }, {}, user.locale);
        return;
      }
      if (data === "owner:refresh") {
        try {
          const result = await persistMarketSnapshot();
          await ctx.reply(`Stored quote mid ${formatPrice(result.quote.mid)} and ${result.storedCandles} candle upserts.`, { reply_markup: ownerMenu() });
        } catch (error) {
          await ctx.reply(`Refresh failed: ${error instanceof Error ? error.message : "error"}`, { reply_markup: ownerMenu() });
        }
        return;
      }
      if (data === "owner:kill") {
        const current = await sqlOne<{ value: boolean }>("select value from system_settings where key = 'kill_switch'");
        const next = !(current?.value === true);
        await changePublicationSetting("kill_switch", next, ctx.from.id);
        await ctx.reply(`Kill switch is now ${next ? "ON" : "OFF"}.`, { reply_markup: ownerMenu() });
        const tapped = ctx.callbackQuery.message && "message_id" in ctx.callbackQuery.message ? ctx.callbackQuery.message.message_id : null;
        if (ctx.chat?.id && tapped) await bot.api.deleteMessage(ctx.chat.id, tapped).catch(() => undefined);
        return;
      }
      if (data === "owner:ai-status" || data === "owner:ai") {
        if (data === "owner:ai") {
          const enabled = await isAiEnabled();
          await setAiEnabled(!enabled, ctx.from.id);
        }
        const enabled = await isAiEnabled();
        await sendCopy(bot, ctx, enabled ? "admin.ai_enabled" : "admin.ai_disabled", {}, {}, user.locale);
        return;
      }
      if (data === "owner:card") {
        const png = await renderLiveCard("owner");
        await ctx.replyWithPhoto(new InputFile(png, "owner.png"), { reply_markup: ownerMenu() });
        return;
      }
      if (data === "owner:brief") {
        const brief = await draftMarketBrief();
        await ctx.reply(brief.text, { reply_markup: ownerMenu() });
        return;
      }
      if (data === "owner:pending") {
        const cards = await pendingApprovalCards();
        const tapped = ctx.callbackQuery.message && "message_id" in ctx.callbackQuery.message ? ctx.callbackQuery.message.message_id : null;
        if (!cards.length) {
          await ctx.reply("No signals are waiting for approval.", { reply_markup: ownerMenu() });
          if (ctx.chat?.id && tapped) await bot.api.deleteMessage(ctx.chat.id, tapped).catch(() => undefined);
          return;
        }
        for (const card of cards) {
          await sendApprovalCard(bot, chatId, card);
        }
        if (ctx.chat?.id && tapped) await bot.api.deleteMessage(ctx.chat.id, tapped).catch(() => undefined);
        return;
      }
      if (data === "owner:mode") {
        const settings = await loadSignalSettings();
        const next = settings.publishMode === "manual" ? "auto" : "manual";
        await changePublicationSetting("signal_publish_mode", next, ctx.from.id);
        await ctx.reply(`Signal publish mode is now ${next}. Manual keeps approve/reject in this chat. Auto still requires publication to be enabled.`, { reply_markup: ownerMenu() });
        return;
      }
      if (data === "owner:publication") {
        const settings = await loadSignalSettings();
        const next = !settings.publicationEnabled;
        await changePublicationSetting("publication_enabled", next, ctx.from.id);
        await ctx.reply(`Publication is now ${next ? "ON" : "OFF"}. The kill switch still blocks new posts when it is on.`, { reply_markup: ownerMenu() });
        return;
      }
      if (data === "owner:stats") {
        const stats = await verifiedStats();
        await ctx.reply(
          [
            "Verified closed-signal stats",
            `Decided: ${stats.decided} · wins ${stats.wins} · losses ${stats.losses}`,
            `Win rate: ${stats.winRate === null ? "unavailable" : `${stats.winRate}%`}`,
            stats.winRateDefinition,
            `Pips: ${stats.totalPips ?? "unavailable"} · total R: ${stats.totalR ?? "unavailable"} · avg R: ${stats.averageR ?? "unavailable"}`,
            `Break-even: ${stats.breakevens} · ambiguous: ${stats.ambiguous}`,
          ].join("\n"),
          { reply_markup: ownerMenu() },
        );
        return;
      }
      if (data === "owner:cards") {
        const kinds = await listTemplateKinds();
        await sendCopy(bot, ctx, "admin.card_editor", {}, {}, user.locale, ownerMenu());
        await ctx.reply(`Card templates: ${kinds.join(", ")}\nPreview: /cardpreview price\nEdit: /cardedit price copy.title Gold\nThen /cardsave price or /carddiscard price\nCopy: /copypreview menu.main`, { reply_markup: ownerMenu() });
        return;
      }
      if (data === "owner:business") {
        await ctx.reply(await businessSummary(), { reply_markup: ownerMenu() });
        await enqueueOwnerLog("admin", `Business settings viewed by ${ctx.from.id}`);
        return;
      }
      if (data === "owner:log") {
        const group = await ownerLogGroupId();
        await ctx.reply(group ? `Owner log group: ${group}` : "Owner log group is not set. Add the bot to the private group and send /setloggroup there.", { reply_markup: ownerMenu() });
        return;
      }
      await sendCopy(bot, ctx, "menu.feature_locked", { feature_name: data }, {}, user.locale);
      return;
    }

    const { openScreen } = await import("@/lib/nav/open");
    await openScreen(bot, ctx, "home", { userId: user.id, firstName: ctx.from.first_name ?? "trader", locale: user.locale });
  });

  bot.catch(async (error) => {
    console.error("bot handler failed", error.error instanceof Error ? error.error.message : "error");
    const ctx = error.ctx;
    if (ctx.chat?.type === "private" && ctx.from) {
      try {
        const user = await userFromCtx(ctx);
        const { openScreen } = await import("@/lib/nav/open");
        await openScreen(bot, ctx, "home", { userId: user.id, firstName: ctx.from.first_name ?? "trader", locale: user.locale });
      } catch {
        // The friendly fallback itself failed; the webhook still returns.
      }
    }
  });

  bot.command("ask", async (ctx) => {
    const question = ctx.message?.text?.replace(/^\/ask(?:@\w+)?\s*/, "") ?? "";
    const answer = await answerDeskQuestion(question || "Give the latest quote.");
    await ctx.reply(answer.text);
  });

  bot.command("copilot", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id)) {
      await ctx.reply("Owner only.");
      return;
    }
    const question = ctx.message?.text?.replace(/^\/copilot(?:@\w+)?\s*/, "") ?? "";
    const answer = await ownerCopilot(question || "Summarise desk counts.");
    await ctx.reply(answer.text);
  });

  bot.command("cardpreview", async (ctx) => {
    if (!ctx.from || !await isOwnerAsync(ctx.from.id)) return;
    const kind = ctx.message?.text?.split(/\s+/)[1] ?? "all";
    const { showGallery, galleryIndex } = await import("@/lib/cards/gallery");
    await showGallery(bot,ctx,kind === "all" ? 0 : galleryIndex(kind));
  });

  bot.command("cardedit", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id) || !ctx.from) return;
    const parts = ctx.message?.text?.split(/\s+/) ?? [];
    const kind = parts[1];
    const path = parts[2];
    const value = parts.slice(3).join(" ");
    if (!kind || !path || !value) {
      await ctx.reply("Use /cardedit price copy.title Gold Desk");
      return;
    }
    const template = await loadTemplate(kind, true) as unknown as Record<string, unknown>;
    const theme = await loadTheme();
    if (path.startsWith("theme.")) setPath(theme as unknown as Record<string, unknown>, path.slice(6), value);
    else setPath(template, path, value);
    await saveDraft(kind, template as never, path.startsWith("theme.") ? theme : null, ctx.from.id);
    const { showGallery,galleryIndex } = await import("@/lib/cards/gallery");
    await showGallery(bot,ctx,galleryIndex(kind));
  });

  bot.command("cardsave", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id)) return;
    const kind = ctx.message?.text?.split(/\s+/)[1];
    if (!kind) return;
    await publishDraft(kind);
    await ctx.reply(`Saved ${kind}.`);
  });

  bot.command("carddiscard", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id)) return;
    const kind = ctx.message?.text?.split(/\s+/)[1];
    if (!kind) return;
    await discardDraft(kind);
    await ctx.reply(`Discarded draft for ${kind}.`);
  });

  bot.command("copypreview", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id) || !ctx.from) return;
    const key = ctx.message?.text?.split(/\s+/)[1] ?? "menu.main";
    const user = await userFromCtx(ctx);
    const rendered = await renderCopy(key, await deskValues(user.id, ctx.from.first_name ?? "Owner"), {}, user.locale, true);
    await ctx.reply(rendered.text, { parse_mode: rendered.parseMode ?? undefined });
  });

  bot.command("copyedit", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id) || !ctx.from) return;
    const text = ctx.message?.text ?? "";
    const match = text.match(/^\/copyedit(?:@\w+)?\s+(\S+)\s+([\s\S]+)$/);
    if (!match) {
      await ctx.reply("Use /copyedit menu.main <new HTML body>");
      return;
    }
    await saveCopyDraft(match[1], match[2], ctx.from.id);
    await ctx.reply(`Draft saved for ${match[1]}. Preview with /copypreview ${match[1]}, then /copysave ${match[1]} or /copydiscard ${match[1]}.`);
  });

  bot.command("copysave", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id)) return;
    const key = ctx.message?.text?.split(/\s+/)[1];
    if (!key) return;
    await publishCopyDraft(key);
    await ctx.reply(`Saved copy ${key}.`);
  });

  bot.command("copydiscard", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id)) return;
    const key = ctx.message?.text?.split(/\s+/)[1];
    if (!key) return;
    await discardCopyDraft(key);
    await ctx.reply(`Discarded copy draft ${key}.`);
  });

  bot.command("claim", async (ctx) => {
    if (!ctx.from) return;
    const code = ctx.message?.text?.split(/\s+/)[1] ?? "";
    const ok = code ? await claimOwner(ctx.from.id, code) : false;
    await ctx.reply(ok ? "Owner access claimed." : "Claim code is invalid or already used.");
  });

  bot.on("my_chat_member", async (ctx) => {
    const update = ctx.myChatMember;
    const status = update.new_chat_member.status;
    if (status !== "administrator" && status !== "member" && status !== "creator") return;
    const chat = update.chat;
    if (chat.type === "channel") {
      const { handleBotChannelMembership } = await import("@/lib/membership/channel");
      await handleBotChannelMembership({
        bot,
        api: {
          getChatMember: async (chatId, userId) => (await bot.api.getChatMember(chatId, userId)) as unknown as Record<string, unknown>,
          getChatMemberCount: (chatId) => bot.api.getChatMemberCount(chatId),
          getChat: async (chatId) => {
            const info = await bot.api.getChat(chatId);
            return { title: "title" in info ? info.title : undefined, type: info.type };
          },
        },
        botId: ctx.me.id,
        chatId: chat.id,
        chatType: chat.type,
        title: "title" in chat ? chat.title : null,
        newStatus: status,
      });
      return;
    }
    if (chat.type === "group" || chat.type === "supergroup") {
      await rememberChatId("owner_log_group_id", String(chat.id));
    }
  });

  bot.on("channel_post", async (ctx) => {
    if (ctx.chat?.type === "channel") await rememberChatId("signal_channel_id", String(ctx.chat.id));
  });

  bot.command("setloggroup", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id) || !ctx.chat) return;
    if (ctx.chat.type === "private") {
      await ctx.reply("Run /setloggroup inside the private owner log group.");
      return;
    }
    if (!ctx.from) return;
    await setOwnerLogGroupId(String(ctx.chat.id), ctx.from.id);
    await ctx.reply("This chat is now the owner log group.");
  });

  bot.command("signaledit", async (ctx) => {
    if (!await isOwnerAsync(ctx.from?.id) || !ctx.from) return;
    const match = ctx.message?.text?.match(/^\/signaledit(?:@\w+)?\s+(TFX-\d{8}-\d{4})\s+entry\s+([0-9.]+)\s+sl\s+([0-9.]+)\s+tp1\s+([0-9.]+)(?:\s+tp2\s+([0-9.]+))?(?:\s+tp3\s+([0-9.]+))?/i);
    if (!match) {
      await ctx.reply("Use /signaledit TFX-YYYYMMDD-0001 entry 2650.5 sl 2644 tp1 2657 tp2 2663 tp3 2670");
      return;
    }
    const result = await editSignalLevels(match[1].toUpperCase(), ctx.from.id, {
      entry: Number(match[2]),
      stopLoss: Number(match[3]),
      tp1: Number(match[4]),
      tp2: match[5] ? Number(match[5]) : null,
      tp3: match[6] ? Number(match[6]) : null,
    });
    await ctx.reply(result.message, { reply_markup: result.ok ? approvalKeyboard(match[1].toUpperCase()) : ownerMenu() });
  });

  bot.command("alert", async (ctx) => {
    const user = await userFromCtx(ctx);
    const match = ctx.message?.text?.match(/^\/alert(?:@\w+)?\s+(above|below)\s+([0-9]+(?:\.[0-9]+)?)/i);
    if (!match) {
      const { openScreen } = await import("@/lib/nav/open");
      await openScreen(bot, ctx, "signals.alert_new", { userId: user.id, firstName: ctx.from?.first_name ?? "trader", locale: user.locale });
      return;
    }
    const instrument = await sqlOne<{ id: string }>("select id from instruments where symbol = 'XAUUSD'");
    if (!instrument) throw new Error("instrument missing");
    await sql(
      "insert into price_alerts (user_id, instrument_id, direction, price) values ($1,$2,$3,$4)",
      [user.id, instrument.id, match[1].toLowerCase(), match[2]],
    );
    await sendCopy(bot, ctx, "alerts.created", {
      alert_condition: match[1].toLowerCase(),
      alert_price: match[2],
    }, {}, user.locale);
  });

  bot.on("message:photo", async (ctx) => {
    if (!ctx.from) return;
    if (ctx.chat?.id) {
      await sendRichDesk(bot, ctx.chat.id, {
        situation: "support.photo_received",
        fallbackHtml: "<h3>{e:support} Photo received</h3><p>Open Support if you want the desk to review it.</p>",
        buttons: [[{ text: "Back", callback_data: "nav:back" }, { text: "Home", callback_data: "nav:home" }]],
      });
    }
  });

  bot.on("message:text", async (ctx) => {
    if (await consumeOwnerPanelText(bot, ctx)) return;
    if (ctx.message.text.startsWith("/")) {
      const command = ctx.message.text.split(/\s+/)[0].replace(/^\//, "").replace(/@.*$/, "").toLowerCase();
      const user = await userFromCtx(ctx);
      const commandScreens: Record<string, string> = {
        vip: "hub.vip",
        plans: "vip.plans",
        referrals: "me.referrals",
        referral: "me.referrals",
        help: "support",
        support: "support",
        signals: "hub.signals",
        market: "hub.market",
        charts: "market.charts",
        calendar: "market.calendar",
        news: "market.news",
        profile: "me.profile",
        settings: "me.settings",
        academy: "academy",
      };
      const { openScreen } = await import("@/lib/nav/open");
      const target = commandScreens[command];
      if (target) {
        await openScreen(bot, ctx, target, { userId: user.id, firstName: ctx.from?.first_name ?? "trader", locale: user.locale });
        return;
      }
      if (ctx.chat?.id) {
        const sentId = await sendRichDesk(bot, ctx.chat.id, {
          situation: "menu.unknown_command",
          fallbackHtml: "<h3>{e:info} Command not recognised</h3><p>That command is not on the desk menu. Tap Home to jump back in.</p>",
          buttons: [[{ text: "Back", callback_data: "nav:back" }, { text: "Home", callback_data: "nav:home" }]],
        });
        const { scheduleCleanup } = await import("@/lib/nav/present");
        if (sentId) await scheduleCleanup(ctx.chat.id, sentId, 8);
        await scheduleCleanup(ctx.chat.id, ctx.message.message_id, 8);
      }
      return;
    }
    const user = await userFromCtx(ctx);
    const thread = await sqlOne<{ id: string }>(
      "select id from support_threads where user_id = $1 and status = 'open' order by id desc limit 1",
      [user.id],
    );
    if (!thread) return;
    await sql("update support_threads set updated_at = now() where id = $1", [thread.id]);
    const triage = await triageSupport(ctx.message.text);
    for (const owner of await refreshOwnerIds()) {
      // One unreachable owner must not stop the member's confirmation.
      await bot.api.sendMessage(owner, `Support from ${ctx.from.id}: ${ctx.message.text}\n${triage.text}`.slice(0, 4000)).catch(() => undefined);
    }
    await sendCopy(bot, ctx, "support.ticket_received", { ticket_id: thread.id }, {}, user.locale);
  });
}
