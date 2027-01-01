import { sql, sqlOne } from "@/lib/db";
import { persistMarketSnapshot, loadQuote } from "@/lib/market/service";
import { maybeDraftDailyBrief } from "@/lib/ai/features";
import { enqueueOwnerLog, flushOwnerLogQueue } from "@/lib/owner-log";
import { getBot } from "@/lib/bot/bot";
import { resolveBotToken } from "@/lib/telegram/token";
import { refreshOwnerIds } from "@/lib/owner-ids";
import { claimJobLease, releaseJobLease, renewJobLease } from "@/lib/jobs/lease";
import { drainBroadcastQueue } from "@/lib/broadcast/queue";
import { runMarkets } from "@/lib/jobs/markets";
import { loadMarketLists } from "@/lib/market/instruments";
import { saveMarketStates } from "@/lib/market/state";
import { applyPublicChoice, switchOnAskedExtras, switchOnAskedStrategies } from "@/lib/signals/extras";
import { runSignalEngine } from "@/lib/signals/engine";
import { monitorOpenSignals } from "@/lib/signals/monitor";
import { sendApprovalCard } from "@/lib/signals/approval-card";
import { loadSignalByPublicId, loadTargets } from "@/lib/signals/store";
import { triggerPriceAlerts } from "@/lib/market/price-alerts";
import { optionalBotTransport } from "@/lib/telegram/transport";
import { runMembershipJobs } from "@/lib/membership/jobs";
import { grammyTelegram } from "@/lib/membership/telegram";

async function notifyOwners(publicId: string): Promise<void> {
  const token = await resolveBotToken();
  if (!token) return;
  const bot = getBot();
  const signal = await loadSignalByPublicId(publicId);
  if (!signal) return;
  const targets = await loadTargets(signal.id);
  for (const owner of await refreshOwnerIds()) {
    await sendApprovalCard(bot, owner, { signal, targets });
  }
}

async function membershipTick(): Promise<Record<string, number>> {
  const api = (await resolveBotToken()) ? grammyTelegram(getBot().api) : null;
  return runMembershipJobs(api);
}

export async function runTick(): Promise<Record<string, unknown>> {
  const holder = `tick-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const claimed = await claimJobLease("market-tick", holder);
  if (!claimed) {
    return { skipped: true, reason: "overlap" };
  }

  const keepLease = async () => {
    if (!(await renewJobLease("market-tick", holder))) throw new Error("This tick ran too long and a newer one took over.");
  };

  const job = await sqlOne<{ id: string }>(
    "insert into background_jobs (name, status) values ('market-tick', 'running') returning id",
  );
  let membership: Record<string, number> = {};
  try {
    const { flushCleanup } = await import("@/lib/nav/present");
    const tokenReady = await resolveBotToken();
    if (tokenReady) await flushCleanup(getBot());
  } catch {
    // Cleanup is best-effort and must not block the tick.
  }
  try {
    membership = await membershipTick();
  } catch (error) {
    membership = { error: 1 };
    await sql("insert into data_health_events (provider_code, status, detail) values ('membership', 'error', $1)", [
      error instanceof Error ? error.message : "membership jobs failed",
    ]);
  }
  await switchOnAskedStrategies().then(switchOnAskedExtras).then(applyPublicChoice).catch((error) => enqueueOwnerLog("errors", `Asked settings could not be switched on: ${error instanceof Error ? error.message : "failed"}`).catch(() => undefined));
  try {
    const stored = await persistMarketSnapshot();
    const { quote } = await loadQuote();
    const alertBot = (await resolveBotToken()) ? getBot() : null;
    const { triggered } = await triggerPriceAlerts(alertBot, quote.mid);
    await maybeDraftDailyBrief();
    await resolveBotToken();
    const transport = optionalBotTransport();
    let engine: Record<string, unknown> = { skipped: true };
    const lists = await loadMarketLists();
    await keepLease();
    if (lists.public.includes("XAUUSD") || lists.vip.includes("XAUUSD")) try {
      engine = await runSignalEngine({
        transport,
        notifyOwner: async (signal) => notifyOwners(signal.public_id),
      });
    } catch (error) {
      engine = { error: error instanceof Error ? error.message : "engine_error" };
    }
    await saveMarketStates({ XAUUSD: { price: quote.mid, at: quote.sourceTimestamp, live: stored.status === "live", note: stored.status === "live" ? "Feed is good" : stored.status === "market_closed" ? "Market closed" : "Price is delayed", checkedAt: new Date().toISOString() } }).catch(() => undefined);
    await keepLease();
    let markets: Record<string, unknown> = { skipped: true };
    try {
      markets = await runMarkets({ transport, notifyOwner: async (signal) => notifyOwners(signal.public_id) });
    } catch (error) {
      markets = { error: error instanceof Error ? error.message : "markets_error" };
    }
    await keepLease();
    let monitor: Record<string, unknown> = { skipped: true };
    try {
      monitor = await monitorOpenSignals({ transport });
    } catch (error) {
      monitor = { error: error instanceof Error ? error.message : "monitor_error" };
    }
    let liveSignalScreens = 0;
    try {
      if (await resolveBotToken()) {
        const { refreshOpenSignalScreens } = await import("@/lib/signals/live-refresh");
        liveSignalScreens = await refreshOpenSignalScreens(getBot());
      }
    } catch {
      liveSignalScreens = 0;
    }
    let dailySignalSummary: Record<string, unknown> = { skipped: true };
    try {
      const { maybeQueueDailySignalSummary } = await import("@/lib/signals/daily-summary");
      dailySignalSummary = await maybeQueueDailySignalSummary();
    } catch {
      dailySignalSummary = { error: "daily_summary_unavailable" };
    }
    let weeklyResults: Record<string, unknown> = { skipped: true };
    try {
      const { maybeQueueWeeklyResults } = await import("@/lib/signals/weekly-summary");
      weeklyResults = await maybeQueueWeeklyResults();
    } catch {
      weeklyResults = { error: "weekly_results_unavailable" };
    }
    await keepLease();
    const broadcast = await drainBroadcastQueue(transport);
    await keepLease();
    let marketOpenNotices = 0;
    try {
      const { maybeNotifyMarketOpen } = await import("@/notifications/market-open");
      marketOpenNotices = await maybeNotifyMarketOpen();
    } catch {
      marketOpenNotices = 0;
    }
    let newsPublication: Record<string, unknown> = { skipped: true };
    try {
      const { maybePublishMarketNews } = await import("@/notifications/news-publication");
      newsPublication = await maybePublishMarketNews(transport);
    } catch {
      // News outages must not block market, membership or signal processing.
      newsPublication = { error: "market_news_unavailable" };
    }
    let channelAlerts: Record<string, unknown> = { skipped: true };
    try {
      const { maybeSendChannelAlerts } = await import("@/notifications/channel-alerts");
      channelAlerts = await maybeSendChannelAlerts(transport);
    } catch (error) {
      channelAlerts = { error: error instanceof Error ? error.message : "channel_alerts_error" };
    }
    let logSent = 0;
    if (await resolveBotToken()) {
      const bot = getBot();
      logSent = await flushOwnerLogQueue({
        getChat: (chatId) => bot.api.getChat(chatId),
        createForumTopic: (chatId, name) => bot.api.createForumTopic(chatId, name),
        sendMessage: (chatId, text, other) => bot.api.sendMessage(chatId, text, other),
        sendRichMessage: (chatId, rich, other) => bot.api.sendRichMessage(chatId, rich, other),
        sendPhoto: async (chatId, photo, other) => {
          const { InputFile } = await import("grammy");
          return bot.api.sendPhoto(chatId, new InputFile(photo, "owner-log.png"), other);
        },
      });
    }
    const lastHealth = await sqlOne<{ updated_at: string }>(
      "select updated_at from system_settings where key = 'last_health_log_at'",
    );
    const healthDue = !lastHealth || Date.now() - new Date(lastHealth.updated_at).getTime() > 15 * 60 * 1000;
    if (healthDue) {
      await enqueueOwnerLog("health", `Tick ok. Quote mid ${quote.mid} at ${quote.sourceTimestamp}. Alerts triggered: ${triggered}.`);
      await sql(
        `insert into system_settings (key, value, updated_at) values ('last_health_log_at', 'true'::jsonb, now())
         on conflict (key) do update set value = excluded.value, updated_at = now()`,
      );
    }
    const detail = {
      mid: stored.quote.mid,
      sourceTimestamp: stored.quote.sourceTimestamp,
      storedCandles: stored.storedCandles,
      alertsTriggered: triggered,
      engine,
      markets,
      monitor,
      channelAlerts,
      liveSignalScreens,
      broadcast,
      marketOpenNotices,
      newsPublication,
      dailySignalSummary,
      weeklyResults,
      ownerLogSent: logSent,
      membership,
    };
    if (job) {
      await sql("update background_jobs set status = 'ok', detail = $2::jsonb, finished_at = now() where id = $1", [
        job.id,
        JSON.stringify(detail),
      ]);
    }
    return detail;
  } catch (error) {
    if (job) {
      await sql("update background_jobs set status = 'error', detail = $2::jsonb, finished_at = now() where id = $1", [
        job.id,
        JSON.stringify({ error: error instanceof Error ? error.message : "error" }),
      ]);
    }
    await enqueueOwnerLog("errors", error instanceof Error ? error.message : "tick failed");
    throw error;
  } finally {
    // Here, so the owner also hears about it when the tick itself keeps failing.
    try {
      const { maybeTellOwner } = await import("@/notifications/owner-check");
      if (await renewJobLease("market-tick", holder)) await maybeTellOwner((await resolveBotToken()) ? optionalBotTransport() : null);
    } catch (error) {
      await enqueueOwnerLog("errors", `The private BTC and ETH check failed: ${error instanceof Error ? error.message : "unknown"}`).catch(() => undefined);
    }
    await releaseJobLease("market-tick", holder).catch(() => undefined);
  }
}
