import { sql, sqlOne } from "@/lib/db";
import { persistMarketSnapshot, loadQuote } from "@/lib/market/service";
import { maybeDraftDailyBrief } from "@/lib/ai/features";
import { enqueueOwnerLog, flushOwnerLogQueue } from "@/lib/owner-log";
import { getBot } from "@/lib/bot/bot";
import { resolveBotToken } from "@/lib/telegram/token";
import { refreshOwnerIds } from "@/lib/owner-ids";
import { claimJobLease, releaseJobLease } from "@/lib/jobs/lease";
import { drainBroadcastQueue } from "@/lib/broadcast/queue";
import { runSignalEngine } from "@/lib/signals/engine";
import { monitorOpenSignals } from "@/lib/signals/monitor";
import { formatApprovalCard } from "@/lib/signals/format";
import { loadTargets } from "@/lib/signals/store";
import { optionalBotTransport } from "@/lib/telegram/transport";
import { InlineKeyboard } from "grammy";
import { runMembershipJobs } from "@/lib/membership/jobs";
import { grammyTelegram } from "@/lib/membership/telegram";

async function notifyOwners(publicId: string): Promise<void> {
  const token = await resolveBotToken();
  if (!token) return;
  const bot = getBot();
  const signal = await sqlOne<{
    public_id: string;
    direction: string;
    status: string;
    entry: string;
    stop_loss: string;
    timeframe: string;
    strategy_code: string;
    reward_risk: string | null;
    analysis_summary: string | null;
    invalidation: string | null;
    provider_code: string;
    data_timestamp: string;
    entry_zone_low: string | null;
    entry_zone_high: string | null;
    confidence: string | null;
    id: string;
  }>("select * from signals where public_id = $1", [publicId]);
  if (!signal) return;
  const targets = await loadTargets(signal.id);
  const html = formatApprovalCard({ signal: signal as never, targets });
  const keyboard = new InlineKeyboard()
    .text("Approve", `sig:approve:${publicId}`)
    .text("Reject", `sig:reject:${publicId}`);
  for (const owner of await refreshOwnerIds()) {
    try {
      await bot.api.sendMessage(owner, html, { parse_mode: "HTML", reply_markup: keyboard });
    } catch {
      // Owner delivery failure is recorded by the next health tick; the signal stays pending.
    }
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
  try {
    const stored = await persistMarketSnapshot();
    const { quote } = await loadQuote();
    const alerts = await sql<{ id: string; direction: string; price: string; user_id: string }>(
      "select id, direction, price, user_id from price_alerts where is_active = true",
    );
    let triggered = 0;
    for (const alert of alerts) {
      const price = Number(alert.price);
      const hit = alert.direction === "above" ? quote.mid >= price : quote.mid <= price;
      if (!hit) continue;
      const updated = await sql<{ id: string }>(
        "update price_alerts set is_active = false, triggered_at = now() where id = $1 and is_active = true returning id",
        [alert.id],
      );
      if (updated.length) triggered += 1;
    }
    await maybeDraftDailyBrief();
    await resolveBotToken();
    const transport = optionalBotTransport();
    let engine: Record<string, unknown> = { skipped: true };
    try {
      engine = await runSignalEngine({
        transport,
        notifyOwner: async (signal) => notifyOwners(signal.public_id),
      });
    } catch (error) {
      engine = { error: error instanceof Error ? error.message : "engine_error" };
    }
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
    const broadcast = await drainBroadcastQueue(transport);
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
      monitor,
      liveSignalScreens,
      broadcast,
      marketOpenNotices,
      newsPublication,
      dailySignalSummary,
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
    await releaseJobLease("market-tick", holder).catch(() => undefined);
  }
}
