import { sql, sqlOne } from "@/lib/db";
import { persistMarketSnapshot, loadQuote } from "@/lib/market/service";
import { maybeDraftDailyBrief } from "@/lib/ai/features";

export async function runTick(): Promise<Record<string, unknown>> {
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
      await sql("update price_alerts set is_active = false, triggered_at = now() where id = $1", [alert.id]);
      triggered += 1;
    }
    await maybeDraftDailyBrief();
    const detail = {
      mid: stored.quote.mid,
      sourceTimestamp: stored.quote.sourceTimestamp,
      storedCandles: stored.storedCandles,
      alertsTriggered: triggered,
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
    throw error;
  }
}
