import { sql, sqlOne, withTransaction } from "@/lib/db";
import { enqueueBroadcast } from "@/lib/broadcast/queue";
import { loadSignalSettings } from "@/lib/signals/settings";
import { loadClosedSignalStats, summarizeClosedSignals } from "@/lib/signals/stats";
import { sampleBuilt } from "@/lib/cards/v5-render";
import { renderGlass } from "@/lib/cards/v7-glass";
import { formatDailySummary } from "@/lib/signals/format";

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
    where m.kind in ('signal','signal_teaser') and m.chat_id<0 and s.closed_at >= $1::timestamptz and s.closed_at<$2::timestamptz
  `, [new Date(start).toISOString(), new Date(end).toISOString()]);
  const channels = [...new Set(published.map(row => row.chat_id))];
  let queued = 0;
  for (const channel of channels) {
    const ids = new Set(published.filter(row => row.chat_id===channel).map(row => row.public_id));
    const stats = summarizeClosedSignals(rows.filter(row => ids.has(row.publicId)));
    const html = formatDailySummary(day, stats);
    // The summary image is derived from this exact channel's verified rows, not global or sample stats.
    const png = await (async()=>{
      const b=sampleBuilt("summary");
      const card=b.data.cards.find(c=>c.id==="summary")!;
      Object.assign(card,{title:"DAILY SUMMARY",name:"TELES FX V3",period:day+" · IST",stats:[
        {label:"DECIDED",value:String(stats.decided)},
        {label:"WIN RATE",value:stats.winRate===null?"Unavailable":stats.winRate+"%"},
        {label:"NET PIPS",value:stats.totalPips===null?"Unavailable":String(stats.totalPips)},
        {label:"WINS",value:String(stats.wins)},
        {label:"LOSSES",value:String(stats.losses)},
        {label:"BREAK-EVEN",value:String(stats.breakevens)},
      ]});
      return renderGlass({card,brand:{name:"TELES",suffix:"FX",domain:"telesads.org",sample:false},width:b.width,height:b.height,variant:b.variant});
    })().catch(()=>null);
    queued += await withTransaction(async () => {
      const claim = await sqlOne("insert into system_settings(key,value,updated_at) values($1,'true'::jsonb,now()) on conflict(key) do nothing returning key", [`daily_signal_summary:${day}:${channel}`]);
      if (!claim) return 0;
      await enqueueBroadcast({ kind: "signal_update", signalId: "0", publicId: day, html, ...(png?{photoBase64:png.toString("base64"),photoName:`summary-${day}.png`}:{}) }, [Number(channel)]);
      return 1;
    });
  }
  return { queued };
}
