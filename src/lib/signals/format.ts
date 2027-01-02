import { escapeHtml } from "@/lib/bot/format";
import { marketPrice, marketSpec } from "@/lib/market/instruments";
import { formatAbsoluteTime } from "@/lib/format/time";
import type { SignalRow } from "@/lib/signals/store";
import { classifyOutcome, summarizeClosedSignals, type ClosedSignalStat, type VerifiedStats } from "@/lib/signals/stats";

const label = (value:string)=>escapeHtml(value.replaceAll("_"," "));
const side = (direction:SignalRow["direction"]) => direction==="LONG"?"BUY":"SELL";
const code = (value:unknown) => `<code>${escapeHtml(String(value??"Unavailable"))}</code>`;
const cell=(name:string,value:string)=>`<tr><td>${name}</td><td>${value}</td></tr>`;
const table=(rows:string[])=>`<table>${rows.join("")}</table>`;
const signed=(n:number)=> (n>0?"+":"")+n;
const riskFooter="<footer>{e:risk_guard} Research signal only. No order placed or profit guaranteed.</footer>";

export function formatSignalPost(input: {
  signal: SignalRow;
  targets: Array<{ index: number; price: number }>;
  brand?: string;
}): string {
  const s=input.signal;
  const dir=side(s.direction);
  const zone=s.entry_zone_low&&s.entry_zone_high
    ? `${marketPrice(Number(s.entry_zone_low),s.symbol)} – ${marketPrice(Number(s.entry_zone_high),s.symbol)}`
    : marketPrice(Number(s.entry),s.symbol);
  return [
    `<h3>{e:new_signal} New ${escapeHtml(marketSpec(s.symbol).name)} signal</h3><p><b>{e:${s.direction==="LONG"?"buy":"sell"}} ${marketSpec(s.symbol).symbol} · ${dir}</b> · ${code(s.public_id)}<br>${label(s.timeframe)} · ${label(s.strategy_code)}</p>`,
    table([cell("{e:gold} Entry zone",code(zone)),cell("{e:risk_guard} Stop loss",code(marketPrice(Number(s.stop_loss),s.symbol))),
      ...[1,2,3].map(i=>cell(`{e:tp} Take profit ${i}`,code(marketPrice(input.targets.find(t=>t.index===i)?.price,s.symbol)))),
      cell("{e:stats} Reward / risk",code(s.reward_risk)), ...(s.confidence?[cell("{e:analysis} Confidence",code(s.confidence))]:[])]),
    `<blockquote>{e:time} Waiting for the entry zone. Levels are monitored from recorded market candles.</blockquote>`,
    ...(s.source_evidence?.closeAfter?[`<blockquote>{e:info} Daily signal. The stop stays where it is, also after a target. ${s.source_evidence?.closeOnStrength?"It also closes after the first daily close above the day before's high. ":""}It closes by itself on ${escapeHtml(formatAbsoluteTime(String(s.source_evidence.closeAfter))??"the time limit")} at the latest.</blockquote>`]:[]),
    s.analysis_summary||s.invalidation ? `<details><summary>{e:analysis} Setup breakdown</summary>${s.analysis_summary?`<p>${escapeHtml(s.analysis_summary)}</p>`:""}${s.invalidation?`<p><b>Invalidation:</b> ${escapeHtml(s.invalidation)}</p>`:""}</details>`:"",
    `<footer>${escapeHtml(input.brand??"TELES FX V3")} · ${escapeHtml(formatAbsoluteTime(String(s.data_timestamp))??"Time unavailable")} · ${escapeHtml(s.provider_code)}</footer>`,riskFooter,
  ].join("");
}
const eventCopy: Record<string,{icon:string;title:string;note:string}> = {
  ACTIVE:{icon:"ok",title:"Entry activated",note:"The entry level was touched. Target and stop tracking is now active."},
  TP1_HIT:{icon:"tp",title:"Take profit 1 reached",note:"First target recorded. Remaining targets are monitored."},
  TP2_HIT:{icon:"tp",title:"Take profit 2 reached",note:"Second target recorded. Remaining target tracking continues."},
  TP3_HIT:{icon:"tp_big",title:"Take profit 3 reached",note:"Final target recorded."},
  STOP_LOSS_HIT:{icon:"sl",title:"Stop loss reached",note:"The recorded stop was touched. This research signal is closed."},
  BREAK_EVEN:{icon:"breakeven",title:"Closed at break-even",note:"The entry-level stop was touched. No additional level gain or loss is recorded."},
  CLOSED:{icon:"done",title:"Signal closed",note:"Lifecycle tracking is complete."},
  EXPIRED:{icon:"time",title:"Signal expired",note:"The entry window closed without a recorded activation."},
  INVALIDATED:{icon:"warning",title:"Setup invalidated",note:"The setup no longer meets its entry conditions."},
  CANCELLED:{icon:"warning",title:"Signal cancelled",note:"Tracking was cancelled."},
  AMBIGUOUS:{icon:"warning",title:"Outcome under review",note:"Candle order is uncertain. No win or loss is assigned."},
};
const earlyCopy = {
  CLOSED:{icon:"done",title:"Signal closed early",note:"The desk closed this signal at the live price, before its next target or stop. Tracking has ended."},
  CANCELLED:{icon:"warning",title:"Signal cancelled",note:"The desk cancelled this signal before the entry was touched. No result is recorded."},
};
export function formatResultPost(input: {
  signal: SignalRow; status:string; price:number|null; eventKey?:string; eventPips?:number; eventR?:number|null;
}):string {
  const arm=input.eventKey?.startsWith("be-arm:");
  const strength=Boolean(input.eventKey?.startsWith("strength:"));
  const timed=Boolean(input.eventKey?.startsWith("time:"));
  const early=strength||timed||Boolean(input.eventKey?.startsWith("owner-close:"));
  const copy=strength?{icon:"done",title:"Closed on strength",note:"A daily candle closed above the day before's high, so the rest of the signal ends at the last candle price. Tracking has ended."}:timed?{icon:"time",title:"Closed by time limit",note:"The planned holding time is over, so the signal ends at the last candle price. Tracking has ended."}:early?earlyCopy[input.status==="CLOSED"?"CLOSED":"CANCELLED"]:arm?{icon:"risk_guard",title:"Stop moved to entry",note:"Break-even protection armed. The trade remains open; this is not a close."}:
    eventCopy[input.status]??{icon:"info",title:label(input.status),note:"Recorded lifecycle update."};
  const measure=!arm&&/^(TP[123]_HIT|STOP_LOSS_HIT|CLOSED|BREAK_EVEN)$/.test(input.status);
  const pips=input.eventPips??(input.signal.pips==null?NaN:Number(input.signal.pips));
  const r=input.eventR??(input.signal.r_multiple==null?null:Number(input.signal.r_multiple));
  const rows=[cell("{e:gold} Entry",code(marketPrice(Number(input.signal.entry),input.signal.symbol)))];
  if(!early||input.price!==null)rows.push(cell(arm?"{e:risk_guard} New stop":early?"{e:gold} Close price":"{e:gold} Recorded level",code(marketPrice(input.price,input.signal.symbol))));
  if(measure&&Number.isFinite(pips))rows.push(cell("{e:stats} Recorded level pips:",code(signed(pips))));
  if(measure&&r!==null&&Number.isFinite(r))rows.push(cell("{e:stats} R multiple",code(signed(r)+"R")));
  return [
    `<h3>{e:${copy.icon}} ${copy.title}</h3><p><b>${marketSpec(input.signal.symbol).symbol} · ${side(input.signal.direction)}</b> · ${code(input.signal.public_id)}</p>`,
    table(rows),`<blockquote>${escapeHtml(copy.note)}</blockquote>`,
    `<footer>TELES FX V3 · Recorded ${early?"price":"candle"} levels, not account returns.</footer>`,
  ].join("");
}

export function formatDailySummary(day:string,stats:VerifiedStats):string {
  return [
    `<h3>{e:stats} Daily signal summary</h3><p><b>TELES FX V3</b> · ${escapeHtml(day)} IST</p>`,
    table([cell("{e:report} Decided",code(stats.decided)),cell("{e:ok} Wins:",code(stats.wins)),cell("{e:sl} Losses",code(stats.losses)),
      cell("{e:breakeven} Break-even",code(stats.breakevens)),cell("{e:warning} Ambiguous",code(stats.ambiguous)),
      cell("{e:stats} Win rate",code(stats.winRate===null?"No decided closes":stats.winRate+"%")),
      cell("{e:profit} Net pips",code(stats.totalPips===null?"No verified P/L":signed(stats.totalPips)))]),
    "<blockquote>Break-even and ambiguous records excluded from win rate. These are candle-based research outcomes, not account returns.</blockquote>",
    "<footer>{e:risk_guard} Verified channel history only · TELES FX V3</footer>",
  ].join("");
}

const WEEK_ROWS=10;
export function formatWeeklyResults(period:string,rows:ClosedSignalStat[]):string {
  const stats=summarizeClosedSignals(rows);
  const icon={win:"ok",loss:"sl",breakeven:"breakeven",ambiguous:"warning",open:"info"} as const;
  const word={win:"Win",loss:"Loss",breakeven:"Break-even",ambiguous:"Under review",open:"Open"} as const;
  const list=rows.slice(-WEEK_ROWS).map(row=>{
    const outcome=classifyOutcome(row.status,row.rMultiple);
    return `<tr><td>${escapeHtml(row.publicId)}</td><td>${marketSpec(row.symbol).symbol} ${side(row.direction)}</td><td>{e:${icon[outcome]}} ${word[outcome]}</td><td>${outcome==="ambiguous"||row.pips===null?"not counted":code(signed(row.pips))}</td></tr>`;
  }).join("");
  return [
    `<h3>{e:report} Weekly signal results</h3><p><b>TELES FX V3</b> · ${escapeHtml(period)} IST</p>`,
    table([cell("{e:ok} Wins",code(stats.wins)),cell("{e:sl} Losses",code(stats.losses)),cell("{e:breakeven} Break-even",code(stats.breakevens)),
      cell("{e:stats} Win rate",code(stats.winRate===null?"No decided closes":stats.winRate+"%")),
      cell("{e:profit} Net pips",code(stats.totalPips===null?"No verified P/L":signed(stats.totalPips)))]),
    `<details><summary>{e:new_signal} Every signal of the week</summary><table><tr><th>Id</th><th>Market</th><th>Result</th><th>Pips</th></tr>${list}</table>${rows.length>WEEK_ROWS?`<p>Latest ${WEEK_ROWS} of ${rows.length} signals. The totals above count all of them.</p>`:""}</details>`,
    "<blockquote>Wins and losses are both shown. Break-even and unclear signals stay out of the win rate.</blockquote>",
    "<footer>{e:risk_guard} Recorded candle results, not account returns · TELES FX V3</footer>",
  ].join("");
}

export function formatApprovalCard(input: {signal: SignalRow; targets:Array<{index:number;price:number}>;reasons?:string[]}):string {
  return "<h3>{e:alert} Pending approval</h3>"+formatSignalPost({signal:input.signal,targets:input.targets})+
    `<p>${input.reasons?.length?"Gate: "+escapeHtml(input.reasons.join("; ")):"Validation: APPROVED"}</p><footer>Approve publishes only if publication is enabled and the gate still passes.</footer>`;
}
