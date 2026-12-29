import { sql, sqlOne, withTransaction } from "@/lib/db";
import { enqueueBroadcast } from "@/lib/broadcast/queue";
import { loadSignalSettings } from "@/lib/signals/settings";
import { loadClosedSignalStats, summarizeClosedSignals } from "@/lib/signals/stats";
import { escapeHtml } from "@/lib/bot/format";

/** Previous IST day's verified, channel-specific signal outcomes; never posts from demo/unpublished records. */
export async function maybeQueueDailySignalSummary(now = new Date()): Promise<{ queued: number }> {
  const settings = await loadSignalSettings();
  if (!settings.publicationEnabled || settings.killSwitch) return { queued: 0 };
  const enabled = await sqlOne<{ value: unknown }>("select value from system_settings where key='daily_signal_summary_enabled'");
  if (enabled?.value !== true) return { queued: 0 };
  const ist = new Date(now.getTime() + 330 * 60_000);
  if (ist.getUTCHours() > 1 || (ist.getUTCHours() === 0 && ist.getUTCMinutes() < 10)) return { queued: 0 };
  const end = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60_000;
  const start = end - 86_400_000;
  const day = new Date(start + 330 * 60_000).toISOString().slice(0, 10);
  const rows = (await loadClosedSignalStats(new Date(start).toISOString())).filter(row => row.closedAt && new Date(row.closedAt).getTime() < end);
  if (!rows.length) return { queued: 0 };
  const published = await sql<{ public_id: string; chat_id: string }>(`
    select distinct s.public_id, m.chat_id::text from signals s
    join telegram_messages m on m.signal_id=s.id
    where m.kind='signal' and m.chat_id<0 and s.closed_at >= $1::timestamptz and s.closed_at<$2::timestamptz
  `, [new Date(start).toISOString(), new Date(end).toISOString()]);
  const channels = [...new Set(published.map(row => row.chat_id))];
  let queued = 0;
  for (const channel of channels) {
    const ids = new Set(published.filter(row => row.chat_id===channel).map(row => row.public_id));
    const stats = summarizeClosedSignals(rows.filter(row => ids.has(row.publicId)));
    const html = [
      "<b>TELES FX V3 · Daily signal summary</b>",
      `${escapeHtml(day)} · IST`,
      `Decided: ${stats.decided} · Wins: ${stats.wins} · Losses: ${stats.losses}`,
      `Break-even: ${stats.breakevens} · Ambiguous: ${stats.ambiguous}`,
      `Win rate: ${stats.winRate === null ? "No decided closes" : stats.winRate + "%"}`,
      `Net pips: ${stats.totalPips == null ? "No verified P/L" : stats.totalPips}`,
      "Break-even and ambiguous records excluded from win rate. Candle-based research outcomes, not account returns.",
    ].join("\n");
    queued += await withTransaction(async () => {
      const claim = await sqlOne("insert into system_settings(key,value,updated_at) values($1,'true'::jsonb,now()) on conflict(key) do nothing returning key", [`daily_signal_summary:${day}:${channel}`]);
      if (!claim) return 0;
      await enqueueBroadcast({ kind: "signal_update", signalId: "0", publicId: day, html }, [Number(channel)]);
      return 1;
    });
  }
  return { queued };
}
