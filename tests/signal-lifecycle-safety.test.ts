import { describe, expect, it } from "vitest";
import { monitorCandle } from "@/lib/signals/lifecycle";
import { monitorOpenSignals } from "@/lib/signals/monitor";
import { createSignalFromProposal, loadSignalById, loadTargets, loadMonitorableSignals, saveTelegramMessage } from "@/lib/signals/store";
import { setSetting } from "@/lib/signals/settings";
import { drainBroadcastQueue } from "@/lib/broadcast/queue";
import { loadClosedSignalStats } from "@/lib/signals/stats";
import { sql } from "@/lib/db";
import { candle } from "./helpers/candles";
import type { SetupProposal } from "@/lib/analysis/setups";
const targets = [{index:1,price:102,hit:false},{index:2,price:104,hit:false},{index:3,price:106,hit:false}];
const base = {direction:"LONG" as const, status:"ACTIVE" as const, entry:100, stopLoss:98, targets};
const proposal:SetupProposal = {strategyCode:"trend_continuation",direction:"LONG",timeframe:"M15",entry:100,entryZoneLow:99.8,entryZoneHigh:100.2,stopLoss:98,tp1:102,tp2:104,tp3:106,rewardRisk:3,confidence:70,invalidation:"test",reasonCodes:[],evidence:{}};
const now = new Date("2026-01-01T01:30:00Z");
const eventCandle = candle({openTime:"2026-01-01T01:00:00Z",open:101,high:106.2,low:100.8,close:106});
async function fixture(status:"ACTIVE"|"PENDING_ENTRY", expiry="2026-01-02T00:00:00Z") {
  const signal = await createSignalFromProposal({proposalId:null,proposal,status,summary:"fixture",commentarySource:"template",providerCode:"fixture",dataTimestamp:"2026-01-01T00:00:00Z",expiresAt:expiry});
  await sql("update signals set published_at='2026-01-01T00:30:00Z' where id=$1",[signal.id]);
  return signal;
}
describe("lifecycle integrity",()=>{
  it("records each contiguous target or marks uncertainty",()=>{
    expect(monitorCandle(base,eventCandle,now).map(e=>e.toStatus)).toEqual(["TP1_HIT","TP2_HIT","TP3_HIT","CLOSED"]);
    expect(monitorCandle(base,{...eventCandle,low:97},now).map(e=>e.toStatus)).toEqual(["AMBIGUOUS"]);
  });
  it("does not reuse prepublication data, queues exactly one result per target, never edits, and holds on pause",async()=>{
    await setSetting("publication_enabled",true);
    const signal=await fixture("ACTIVE");
    await saveTelegramMessage(-100111,1,signal.id,"signal");
    const sent:string[]=[];
    const transport={sendMessage:async(_id:number,html:string)=>{sent.push(html);return {messageId:100+sent.length}},editMessage:async()=>{throw Error("must not edit")}};
    await monitorOpenSignals({now,candles:[{...eventCandle,openTime:"2026-01-01T00:15:00Z"}],transport});
    expect((await loadSignalById(signal.id))?.status).toBe("ACTIVE");
    await monitorOpenSignals({now,candles:[eventCandle],transport});
    await monitorOpenSignals({now,candles:[eventCandle],transport});
    expect((await loadSignalById(signal.id))?.status).toBe("CLOSED");
    expect((await loadTargets(signal.id)).every(t=>t.hit)).toBe(true);
    expect(sent).toHaveLength(0);
    await setSetting("publication_enabled",false);
    expect((await drainBroadcastQueue(transport,{spacingMs:0})).sent).toBe(0);
    await setSetting("publication_enabled",true);
    expect((await drainBroadcastQueue(transport,{spacingMs:0})).sent).toBe(3);
    expect((await drainBroadcastQueue(transport,{spacingMs:0})).sent).toBe(0);
    expect(sent[2]).toContain("Recorded level pips:");
    const jobs=await sql<{event_key:string; photo:string|null}>("select payload->>'eventKey' as event_key,payload->>'photoBase64' as photo from broadcast_jobs where payload->>'signalId'=$1 and kind='signal_result' order by id",[signal.id]);
    expect(jobs).toHaveLength(3);
    expect(new Set(jobs.map(j=>j.event_key)).size).toBe(3);
    expect(jobs.every(j=>j.photo&&Buffer.from(j.photo,'base64').subarray(0,8).toString('hex')==='89504e470d0a1a0a')).toBe(true);
  });
  it("keeps an armed break-even open but removes final BE from monitor and expires pending without a candle",async()=>{
    const signal=await fixture("ACTIVE");
    const waiting=await fixture("PENDING_ENTRY","2026-01-01T01:00:00Z");
    await monitorOpenSignals({now,candles:[{...eventCandle,high:102.2,close:102}]});
    expect((await loadSignalById(signal.id))?.status).toBe("BREAK_EVEN");
    expect((await loadClosedSignalStats()).some(r=>r.publicId===signal.public_id)).toBe(false);
    expect((await loadSignalById(waiting.id))?.status).toBe("EXPIRED");
    await monitorOpenSignals({now,candles:[{...eventCandle,openTime:"2026-01-01T01:15:00Z",open:101,high:101.2,low:99.8,close:100}]});
    expect((await loadClosedSignalStats()).some(r=>r.publicId===signal.public_id&&r.status==="BREAK_EVEN")).toBe(true);
    expect((await loadMonitorableSignals()).some(r=>r.id===signal.id)).toBe(false);
  });
});
describe("daily signal summary",()=>{
  it("defaults off, posts only verified channel stats when enabled, claims once",async()=>{
    const {maybeQueueDailySignalSummary}=await import("@/lib/signals/daily-summary");
    const signal=await fixture("ACTIVE");
    await saveTelegramMessage(-100222,12,signal.id,"signal");
    await sql("update signals set status='CLOSED',closed_at='2026-01-01T12:00:00Z',exit_price=106,pips=60,r_multiple=3,outcome='win' where id=$1",[signal.id]);
    const day=new Date("2026-01-01T19:00:00Z");
    await setSetting("publication_enabled",true);
    await setSetting("daily_signal_summary_enabled",false);
    expect(await maybeQueueDailySignalSummary(day)).toEqual({queued:0});
    await setSetting("daily_signal_summary_enabled",true);
    expect(await maybeQueueDailySignalSummary(day)).toEqual({queued:1});
    expect(await maybeQueueDailySignalSummary(day)).toEqual({queued:0});
    const messages=await sql<{html:string}>("select payload->>'html' html from broadcast_jobs where payload->>'publicId'='2026-01-01'");
    expect(messages[0].html).toContain("Wins:</td><td><code>1</code>");
    await setSetting("daily_signal_summary_enabled",false);
  });
});
