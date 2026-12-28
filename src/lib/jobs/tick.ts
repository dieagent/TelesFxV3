import { sql, sqlOne } from "@/lib/db";
import { persistMarketSnapshot, loadQuote } from "@/lib/market/service";
import { maybeDraftDailyBrief } from "@/lib/ai/features";
import { enqueueOwnerLog, flushOwnerLogQueue } from "@/lib/owner-log";
import { getBot } from "@/lib/bot/bot";
import { env } from "@/lib/config";
import { runMembershipJobs } from "@/lib/membership/jobs";
import { grammyTelegram } from "@/lib/membership/telegram";

async function membershipTick(): Promise<Record<string, number>> {
  const api = env("TELEGRAM_BOT_TOKEN") ? grammyTelegram(getBot().api) : null;
  return runMembershipJobs(api);
}

export async function runTick(): Promise<Record<string, unknown>> {
  const job = await sqlOne<{ id: string }>(
    "insert into background_jobs (name, status) values ('market-tick', 'running') returning id",
  );
  let membership: Record<string, number> = {};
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
      await sql("update price_alerts set is_active = false, triggered_at = now() where id = $1", [alert.id]);
      triggered += 1;
    }
    await maybeDraftDailyBrief();
    let logSent = 0;
    if (env("TELEGRAM_BOT_TOKEN")) {
      const bot = getBot();
      logSent = await flushOwnerLogQueue({
        getChat: (chatId) => bot.api.getChat(chatId),
        createForumTopic: (chatId, name) => bot.api.createForumTopic(chatId, name),
        sendMessage: (chatId, text, other) => bot.api.sendMessage(chatId, text, other),
        sendPhoto: async (chatId, photo, other) => {
          const { InputFile } = await import("grammy");
          return bot.api.sendPhoto(chatId, new InputFile(photo, "owner-log.png"), other);
        },
      });
    }
    await enqueueOwnerLog("health", `Tick ok. Quote mid ${quote.mid} at ${quote.sourceTimestamp}. Alerts triggered: ${triggered}.`);
    const detail = {
      mid: stored.quote.mid,
      sourceTimestamp: stored.quote.sourceTimestamp,
      storedCandles: stored.storedCandles,
      alertsTriggered: triggered,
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
  }
}
