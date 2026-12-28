import { Bot, InlineKeyboard, InputFile } from "grammy";
import { env, isOwner, type Timeframe } from "@/lib/config";
import { sql, sqlOne } from "@/lib/db";
import { renderCandleChart } from "@/lib/charts/render";
import { loadCandles, persistMarketSnapshot } from "@/lib/market/service";
import { acceptRisk, attributeReferral, setLocale, upsertTelegramUser } from "@/lib/users";
import { parseStartPayload, referralCodeFor } from "@/lib/referrals";
import { t } from "@/lib/i18n";
import { backMenu, chartMenu, languageMenu, mainMenu, onboardingKeyboard, ownerMenu, performanceMenu } from "@/lib/bot/keyboards";
import { escapeHtml, formatPrice } from "@/lib/bot/format";
import { renderLiveCard } from "@/lib/cards/renderLive";
import { discardDraft, listTemplateKinds, loadTemplate, loadTheme, publishDraft, saveDraft, setPath } from "@/lib/cards/store";
import { answerDeskQuestion, draftMarketBrief, ownerCopilot, summarizeNews, triageSupport } from "@/lib/ai/features";
import { isAiEnabled, setAiEnabled } from "@/lib/ai/flag";
import { businessSummary } from "@/lib/business";
import { enqueueOwnerLog, ownerLogGroupId, setOwnerLogGroupId } from "@/lib/owner-log";

let botSingleton: Bot | null = null;

export function getBot(): Bot {
  if (botSingleton) return botSingleton;
  const token = env("TELEGRAM_BOT_TOKEN");
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  const bot = new Bot(token);
  register(bot);
  botSingleton = bot;
  return bot;
}

async function userFromCtx(ctx: { from?: { id: number; username?: string; first_name?: string; last_name?: string; language_code?: string; is_premium?: boolean } }) {
  if (!ctx.from) throw new Error("missing telegram user");
  return upsertTelegramUser({
    telegramUserId: ctx.from.id,
    username: ctx.from.username,
    firstName: ctx.from.first_name,
    lastName: ctx.from.last_name,
    languageCode: ctx.from.language_code,
    isPremium: ctx.from.is_premium,
  });
}

async function sendRichOrHtml(
  bot: Bot,
  chatId: number,
  html: string,
  keyboard?: InlineKeyboard,
) {
  try {
    await bot.api.sendRichMessage(chatId, { html }, keyboard ? { reply_markup: keyboard } : undefined);
  } catch {
    await bot.api.sendMessage(chatId, html, { parse_mode: "HTML", reply_markup: keyboard });
  }
}

function register(bot: Bot) {
  bot.command("start", async (ctx) => {
    if (!ctx.from) return;
    const user = await userFromCtx(ctx);
    const parsed = parseStartPayload(ctx.message?.text);
    if (parsed.kind === "referral") {
      await attributeReferral(user.id, parsed.code, ctx.from.id);
    }
    if (!user.risk_accepted_at) {
      await ctx.reply(
        `<b>${escapeHtml(t(user.locale, "welcome"))}</b>\n\n${escapeHtml(t(user.locale, "risk"))}\n\nChoose a language, then accept the risk notice.`,
        { parse_mode: "HTML", reply_markup: languageMenu() },
      );
      return;
    }
    await sendRichOrHtml(bot, ctx.chat.id, `<h2>TELES FX V3</h2><p>${escapeHtml(t(user.locale, "menu"))}</p>`, mainMenu(isOwner(ctx.from.id)));
  });

  bot.command("menu", async (ctx) => {
    const user = await userFromCtx(ctx);
    await ctx.reply(t(user.locale, "menu"), { reply_markup: mainMenu(isOwner(ctx.from?.id)) });
  });

  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data;
    const user = await userFromCtx(ctx);
    await ctx.answerCallbackQuery();
    const chatId = ctx.chat?.id;
    if (!chatId) return;

    if (data.startsWith("lang:")) {
      const locale = data.slice(5);
      await setLocale(user.id, locale);
      if (!user.risk_accepted_at) {
        await ctx.reply(t(locale, "risk"), { reply_markup: onboardingKeyboard() });
        return;
      }
      await ctx.reply(t(locale, "menu"), { reply_markup: mainMenu(isOwner(ctx.from.id)) });
      return;
    }

    if (data === "onboard:accept") {
      await acceptRisk(user.id);
      await ctx.reply("Desk unlocked.", { reply_markup: mainMenu(isOwner(ctx.from.id)) });
      return;
    }

    if (data === "menu:home") {
      await ctx.reply(t(user.locale, "menu"), { reply_markup: mainMenu(isOwner(ctx.from.id)) });
      return;
    }

    if (data === "menu:market") {
      try {
        const png = await renderLiveCard("price");
        await ctx.replyWithPhoto(new InputFile(png, "xauusd-price.png"), {
          caption: "Live XAUUSD snapshot from the configured market-data provider.",
          reply_markup: chartMenu(),
        });
      } catch (error) {
        await ctx.reply(`${t(user.locale, "unavailable")}\n${escapeHtml(error instanceof Error ? error.message : "error")}`, {
          parse_mode: "HTML",
          reply_markup: backMenu(),
        });
      }
      return;
    }

    if (data === "menu:chart") {
      await ctx.reply("Choose a timeframe. The image is drawn from stored provider candles.", { reply_markup: chartMenu() });
      return;
    }

    if (data.startsWith("chart:")) {
      const timeframe = data.slice(6) as Timeframe;
      try {
        const { candles } = await loadCandles(timeframe, 80);
        const png = await renderCandleChart({
          symbol: "XAUUSD",
          timeframe,
          provider: candles[0]?.provider ?? "unknown",
          candles,
        });
        await ctx.replyWithPhoto(new InputFile(png, `xauusd-${timeframe}.png`), {
          caption: `XAUUSD ${timeframe} · ${candles.length} candles · ${candles.at(-1)?.openTime ?? "no timestamp"}`,
          reply_markup: chartMenu(),
        });
      } catch (error) {
        await ctx.reply(`Chart unavailable: ${error instanceof Error ? error.message : "error"}`, { reply_markup: backMenu() });
      }
      return;
    }

    if (data === "menu:signals") {
      const rows = await sql<{ public_id: string; status: string; direction: string; entry: string }>(
        "select public_id, status, direction, entry from signals order by id desc limit 8",
      );
      const text = rows.length
        ? rows.map((row) => `${row.public_id} · ${row.direction} · ${row.status} · entry ${row.entry}`).join("\n")
        : "No stored signals yet. Nothing is invented to fill this list.";
      await ctx.reply(text, { reply_markup: backMenu() });
      return;
    }

    if (data === "menu:calendar") {
      try {
        const png = await renderLiveCard("calendar");
        await ctx.replyWithPhoto(new InputFile(png, "calendar.png"), { reply_markup: backMenu() });
      } catch (error) {
        await ctx.reply(`Calendar unavailable: ${error instanceof Error ? error.message : "error"}`, { reply_markup: backMenu() });
      }
      return;
    }

    if (data === "menu:performance" || data.startsWith("perf:")) {
      const period = data.startsWith("perf:") ? (data.slice(5) as "24H" | "7D" | "30D") : "24H";
      try {
        const png = await renderLiveCard("performance", { period });
        await ctx.replyWithPhoto(new InputFile(png, "performance.png"), { reply_markup: performanceMenu() });
      } catch (error) {
        await ctx.reply(`Performance card unavailable: ${error instanceof Error ? error.message : "error"}`, { reply_markup: backMenu() });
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
      const summary = await summarizeNews();
      await ctx.reply(summary.text, { reply_markup: backMenu() });
      return;
    }

    if (data === "menu:alerts") {
      const alerts = await sql<{ direction: string; price: string; is_active: boolean }>(
        "select direction, price, is_active from price_alerts where user_id = $1 order by id desc limit 8",
        [user.id],
      );
      const text = alerts.length
        ? alerts.map((alert) => `${alert.direction} ${alert.price} · ${alert.is_active ? "active" : "done"}`).join("\n")
        : "No alerts yet. Send /alert above 3600 or /alert below 3500 using a real price you choose.";
      await ctx.reply(text, { reply_markup: backMenu() });
      return;
    }

    if (data === "menu:academy") {
      await ctx.reply(
        [
          "Academy",
          "1. A signal is a research record, not an order.",
          "2. Entry, stop, and targets are calculated from stored candles.",
          "3. If one candle touches both stop and target, the outcome stays ambiguous.",
          "4. Win rate uses only decided closed signals.",
        ].join("\n"),
        {
          reply_markup: new InlineKeyboard().text("Mark lesson read", "academy:done").row().text("Main desk", "menu:home"),
        },
      );
      return;
    }

    if (data === "academy:done") {
      await sql(
        `insert into education_progress (user_id, lesson_code) values ($1, 'basics')
         on conflict (user_id, lesson_code) do nothing`,
        [user.id],
      );
      await ctx.reply("Lesson recorded.", { reply_markup: backMenu() });
      return;
    }

    if (data === "menu:referrals") {
      const code = referralCodeFor(ctx.from.id);
      const count = await sqlOne<{ n: string }>(
        `select count(*)::text as n
         from referral_attributions a
         join referral_partners p on p.id = a.partner_id
         where p.code = $1`,
        [code],
      );
      const username = env("TELEGRAM_BOT_USERNAME");
      const link = username ? `https://t.me/${username}?start=ref_${code}` : `start payload ref_${code}`;
      await ctx.reply(
        `Your referral code: ${code}\nLink: ${link}\nVerified attributed joins: ${count?.n ?? "0"}\nCommission is shown only after the owner configures a rule.`,
        { reply_markup: backMenu() },
      );
      return;
    }

    if (data === "menu:membership") {
      const plan = await sqlOne<{ name: string; stars_price: number | null; is_active: boolean }>(
        "select name, stars_price, is_active from subscription_plans where is_active = true order by id desc limit 1",
      );
      const membership = await sqlOne<{ status: string; expires_at: string | null }>(
        "select status, expires_at from memberships where user_id = $1 order by id desc limit 1",
        [user.id],
      );
      const priceLine = plan?.stars_price
        ? `${plan.name}: ${plan.stars_price} Stars`
        : "No subscription price is configured yet.";
      await ctx.reply(
        `Membership: ${membership?.status ?? "none"}\nExpiry: ${membership?.expires_at ?? "n/a"}\n${priceLine}`,
        { reply_markup: backMenu() },
      );
      return;
    }

    if (data === "menu:support") {
      await sql("insert into support_threads (user_id, topic) values ($1, 'general')", [user.id]);
      await ctx.reply("Support thread opened. Reply here with your question. This is not a trading desk.", { reply_markup: backMenu() });
      return;
    }

    if (data === "menu:language") {
      await ctx.reply("Language", { reply_markup: languageMenu() });
      return;
    }

    if (data.startsWith("owner:") || data === "menu:owner") {
      if (!isOwner(ctx.from.id)) {
        await ctx.reply("Owner desk is restricted.");
        return;
      }
      if (data === "menu:owner") {
        await ctx.reply("Owner desk", { reply_markup: ownerMenu() });
        return;
      }
      if (data === "owner:health") {
        const health = await sqlOne<{ status: string; detail: string; created_at: string }>(
          "select status, detail, created_at from data_health_events order by id desc limit 1",
        );
        const kill = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'kill_switch'");
        await ctx.reply(
          `Last health: ${health ? `${health.status} · ${health.detail} · ${health.created_at}` : "no health rows yet"}\nKill switch: ${JSON.stringify(kill?.value ?? false)}`,
          { reply_markup: ownerMenu() },
        );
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
        await sql("update system_settings set value = $1::jsonb, updated_at = now() where key = 'kill_switch'", [JSON.stringify(next)]);
        await sql("insert into audit_logs (actor_telegram_id, action, detail) values ($1,$2,$3::jsonb)", [
          ctx.from.id,
          "kill_switch",
          JSON.stringify({ enabled: next }),
        ]);
        await enqueueOwnerLog("admin", `Kill switch set to ${next ? "ON" : "OFF"} by ${ctx.from.id}`);
        await ctx.reply(`Kill switch is now ${next ? "ON" : "OFF"}.`, { reply_markup: ownerMenu() });
        return;
      }
      if (data === "owner:members") {
        const count = await sqlOne<{ n: string }>("select count(*)::text as n from users");
        await ctx.reply(`Stored users: ${count?.n ?? "0"}`, { reply_markup: ownerMenu() });
        return;
      }
      if (data === "owner:ai") {
        const enabled = await isAiEnabled();
        await setAiEnabled(!enabled, ctx.from.id);
        await ctx.reply(`AI is now ${enabled ? "OFF" : "ON"}. Core desk flows do not depend on AI.`, { reply_markup: ownerMenu() });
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
      if (data === "owner:cards") {
        const kinds = await listTemplateKinds();
        await ctx.reply(`Card templates: ${kinds.join(", ")}\nPreview: /cardpreview price\nEdit: /cardedit price copy.title Gold\nThen /cardsave price or /carddiscard price`, { reply_markup: ownerMenu() });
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
      }
    }
  });

  bot.command("ask", async (ctx) => {
    const question = ctx.message?.text?.replace(/^\/ask(?:@\w+)?\s*/, "") ?? "";
    const answer = await answerDeskQuestion(question || "Give the latest quote.");
    await ctx.reply(answer.text);
  });

  bot.command("copilot", async (ctx) => {
    if (!isOwner(ctx.from?.id)) {
      await ctx.reply("Owner only.");
      return;
    }
    const question = ctx.message?.text?.replace(/^\/copilot(?:@\w+)?\s*/, "") ?? "";
    const answer = await ownerCopilot(question || "Summarise desk counts.");
    await ctx.reply(answer.text);
  });

  bot.command("cardpreview", async (ctx) => {
    if (!isOwner(ctx.from?.id)) return;
    const kind = ctx.message?.text?.split(/\s+/)[1] ?? "price";
    const png = await renderLiveCard(kind, { draft: true, userId: (await userFromCtx(ctx)).id, name: ctx.from?.first_name ?? "Owner", telegramUserId: ctx.from?.id });
    await ctx.replyWithPhoto(new InputFile(png, `${kind}-preview.png`), { caption: `Preview for ${kind}. Not saved until /cardsave ${kind}.` });
  });

  bot.command("cardedit", async (ctx) => {
    if (!isOwner(ctx.from?.id) || !ctx.from) return;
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
    const png = await renderLiveCard(kind, { draft: true });
    await ctx.replyWithPhoto(new InputFile(png, `${kind}-draft.png`), { caption: `Draft preview. /cardsave ${kind} to publish.` });
  });

  bot.command("cardsave", async (ctx) => {
    if (!isOwner(ctx.from?.id)) return;
    const kind = ctx.message?.text?.split(/\s+/)[1];
    if (!kind) return;
    await publishDraft(kind);
    await ctx.reply(`Saved ${kind}.`);
  });

  bot.command("carddiscard", async (ctx) => {
    if (!isOwner(ctx.from?.id)) return;
    const kind = ctx.message?.text?.split(/\s+/)[1];
    if (!kind) return;
    await discardDraft(kind);
    await ctx.reply(`Discarded draft for ${kind}.`);
  });

  bot.command("setloggroup", async (ctx) => {
    if (!isOwner(ctx.from?.id) || !ctx.chat) return;
    if (ctx.chat.type === "private") {
      await ctx.reply("Run /setloggroup inside the private owner log group.");
      return;
    }
    if (!ctx.from) return;
    await setOwnerLogGroupId(String(ctx.chat.id), ctx.from.id);
    await ctx.reply("This chat is now the owner log group.");
  });

  bot.on("message:successful_payment", async (ctx) => {
    const payment = ctx.message.successful_payment;
    await enqueueOwnerLog(
      "payments",
      `Stars payment ${payment.telegram_payment_charge_id}: ${payment.total_amount} ${payment.currency} from ${ctx.from?.id ?? "unknown"}`,
    );
  });

  bot.on("message:refunded_payment", async (ctx) => {
    const payment = ctx.message.refunded_payment;
    await enqueueOwnerLog("payments", `Refund ${payment.telegram_payment_charge_id}: ${payment.total_amount} ${payment.currency}`);
  });

  bot.command("alert", async (ctx) => {
    const user = await userFromCtx(ctx);
    const match = ctx.message?.text?.match(/^\/alert(?:@\w+)?\s+(above|below)\s+([0-9]+(?:\.[0-9]+)?)/i);
    if (!match) {
      await ctx.reply("Use /alert above 3600 or /alert below 3500.");
      return;
    }
    const instrument = await sqlOne<{ id: string }>("select id from instruments where symbol = 'XAUUSD'");
    if (!instrument) throw new Error("instrument missing");
    await sql(
      "insert into price_alerts (user_id, instrument_id, direction, price) values ($1,$2,$3,$4)",
      [user.id, instrument.id, match[1].toLowerCase(), match[2]],
    );
    await ctx.reply(`Alert saved: ${match[1].toLowerCase()} ${match[2]}`);
  });

  bot.on("message:text", async (ctx) => {
    if (ctx.message.text.startsWith("/")) return;
    const user = await userFromCtx(ctx);
    const thread = await sqlOne<{ id: string }>(
      "select id from support_threads where user_id = $1 and status = 'open' order by id desc limit 1",
      [user.id],
    );
    if (!thread) return;
    await sql("update support_threads set updated_at = now() where id = $1", [thread.id]);
    const triage = await triageSupport(ctx.message.text);
    const owners = env("OWNER_TELEGRAM_IDS").split(",").map((value) => value.trim()).filter(Boolean);
    for (const owner of owners) {
      await bot.api.sendMessage(owner, `Support from ${ctx.from.id}: ${ctx.message.text}\n${triage.text}`);
    }
    await ctx.reply("Support message stored.");
  });
}
