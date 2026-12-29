import { sql, sqlOne, withTransaction } from "@/lib/db";
import { enqueueBroadcast } from "@/lib/broadcast/queue";
import { sampleBuilt } from "@/lib/cards/v5-render";
import { renderGlass } from "@/lib/cards/v7-glass";
import { extraEnabled } from "@/lib/signals/extras";
import { formatWeeklyResults } from "@/lib/signals/format";
import { loadSignalSettings } from "@/lib/signals/settings";
import { loadClosedSignalStats, summarizeClosedSignals, type ClosedSignalStat } from "@/lib/signals/stats";

const DAY = 86_400_000;
const IST = 330 * 60_000;

export type WeekWindow = { start: number; end: number; label: string };

function dayLabel(ms: number): string {
  return new Date(ms + IST).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** The last finished week, Sunday to Saturday in IST. The gold market is closed when it ends. */
export function finishedWeek(now: Date): WeekWindow {
  const ist = new Date(now.getTime() + IST);
  const today = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST;
  const end = today - ist.getUTCDay() * DAY;
  const start = end - 7 * DAY;
  return { start, end, label: `${dayLabel(start)} to ${dayLabel(end - DAY)}` };
}

export async function renderWeeklyCard(label: string, rows: ClosedSignalStat[], sample = false): Promise<Buffer> {
  const stats = summarizeClosedSignals(rows);
  const { width } = sampleBuilt("summary");
  return renderGlass({
    card: {
      id: "weekly",
      period: `${label} · IST`,
      total: stats.totalPips,
      bars: rows.filter((row) => row.pips !== null && row.status !== "AMBIGUOUS").map((row) => row.pips),
      stats: [
        { label: "Wins", value: String(stats.wins) },
        { label: "Losses", value: String(stats.losses) },
        { label: "Break-even", value: String(stats.breakevens) },
        { label: "Win rate", value: stats.winRate === null ? "No closes" : `${stats.winRate}%` },
      ],
    },
    brand: { name: "TELES", suffix: "FX", domain: "telesads.org", sample },
    width,
    height: 860,
    variant: "A",
  });
}

/** Recorded results only, per channel: a channel never gets a result of a signal it was not sent. */
export async function maybeQueueWeeklyResults(now = new Date()): Promise<{ queued: number }> {
  if (!(await extraEnabled("weekly"))) return { queued: 0 };
  const settings = await loadSignalSettings();
  if (!settings.publicationEnabled || settings.killSwitch) return { queued: 0 };
  const ist = new Date(now.getTime() + IST);
  // Sunday, 10 AM to 10 PM IST: a missed run still posts the same day, never days later.
  if (ist.getUTCDay() !== 0 || ist.getUTCHours() < 10 || ist.getUTCHours() >= 22) return { queued: 0 };
  const week = finishedWeek(now);
  const start = new Date(week.start).toISOString();
  const end = new Date(week.end).toISOString();
  const rows = (await loadClosedSignalStats(start)).filter((row) => row.closedAt && new Date(row.closedAt).getTime() < week.end);
  if (!rows.length) return { queued: 0 };
  const sent = await sql<{ public_id: string; chat_id: string }>(
    `select distinct s.public_id, m.chat_id::text from signals s
     join telegram_messages m on m.signal_id = s.id
     where m.kind in ('signal','signal_teaser') and m.chat_id < 0 and s.closed_at >= $1::timestamptz and s.closed_at < $2::timestamptz`,
    [start, end],
  );
  let queued = 0;
  for (const channel of new Set(sent.map((row) => row.chat_id))) {
    const ids = new Set(sent.filter((row) => row.chat_id === channel).map((row) => row.public_id));
    const own = rows.filter((row) => ids.has(row.publicId));
    const claimKey = `weekly_results:${end.slice(0, 10)}:${channel}`;
    if (await sqlOne("select key from system_settings where key = $1", [claimKey])) continue;
    const png = await renderWeeklyCard(week.label, own).catch(() => null);
    queued += await withTransaction(async () => {
      const claim = await sqlOne(
        "insert into system_settings (key, value, updated_at) values ($1, 'true'::jsonb, now()) on conflict (key) do nothing returning key",
        [claimKey],
      );
      if (!claim) return 0;
      await enqueueBroadcast(
        {
          kind: "signal_update",
          signalId: "0",
          publicId: `week-${end.slice(0, 10)}`,
          html: formatWeeklyResults(week.label, own),
          ...(png ? { photoBase64: png.toString("base64"), photoName: `weekly-${end.slice(0, 10)}.png` } : {}),
        },
        [Number(channel)],
      );
      return 1;
    });
  }
  return { queued };
}
