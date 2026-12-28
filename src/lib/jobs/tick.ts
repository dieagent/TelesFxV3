import { sql, sqlOne } from "@/lib/db";
import { persistMarketSnapshot, loadQuote } from "@/lib/market/service";
import { maybeDraftDailyBrief } from "@/lib/ai/features";
import { enqueueOwnerLog, flushOwnerLogQueue } from "@/lib/owner-log";
import { getBot } from "@/lib/bot/bot";
import { env } from "@/lib/config";
import { claimJobLease, releaseJobLease } from "@/lib/jobs/lease";

export async function runTick(): Promise<Record<string, unknown>> {
  const holder = `tick-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const claimed = await claimJobLease("market-tick", holder);
  if (!claimed) {
    return { skipped: true, reason: "overlap" };
  }

  const job = await sqlOne<{ id: string }>(
    "insert into background_jobs (name, status) values ('market-tick', 'running') returning id",
  );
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
      ownerLogSent: logSent,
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
