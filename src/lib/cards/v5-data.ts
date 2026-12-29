import { readFileSync } from "node:fs";
import path from "node:path";
import { loadCandles, loadQuote } from "@/lib/market/service";
import { liveProfileCard, liveRecapCard } from "@/lib/cards/live";
import { currentMembership, membershipIsActive } from "@/lib/membership/ledger";
import { loadSignalSettings } from "@/lib/signals/settings";
import { loadCommercialSettings } from "@/lib/membership/settings";
import { loadStoredCandles } from "@/lib/market/store";
import type { Timeframe } from "@/lib/config";
import { safeCardName } from "@/lib/cards/v5-assets";
import { sql, sqlOne } from "@/lib/db";
import { sessionLabel } from "@/lib/sessions";
import { formatAbsoluteTime } from "@/lib/format/time";
import { startOfIstDay } from "@/lib/time/display";
import { loadDisplayTimeZone } from "@/lib/settings/display";
import { marketSpec } from "@/lib/market/instruments";
import { loadClosedSignalStats, summarizeClosedSignals, pipsFor, rMultipleFor, pipSizeFor } from "@/lib/signals/stats";

export const V5_KINDS = [
  "signal_tp",
  "signal_sl",
  "signal_new",
  "live_price",
  "performance",
  "summary",
  "vip_member",
  "profile",
  "milestone",
  "character",
  "leaderboard",
] as const;

export type V5Kind = (typeof V5_KINDS)[number];

const ALIASES: Record<string, V5Kind> = {
  price: "live_price",
  recap: "summary",
  result: "signal_tp",
};

export function resolveV5Kind(kind: string): V5Kind | null {
  if ((V5_KINDS as readonly string[]).includes(kind)) return kind as V5Kind;
  return ALIASES[kind] ?? null;
}

type CardData = {
  brand: Record<string, unknown>;
  ratios: Record<string, { width: number; height: number }>;
  cards: Array<Record<string, unknown> & { id: string; ratio: string }>;
  locks: Record<string, string>;
  hero: { picked?: string; default?: string };
  output?: { deviceScaleFactor?: number };
};

export function loadV5Catalog(): CardData {
  const file = path.join(process.cwd(), "cards/v5/data.json");
  return JSON.parse(readFileSync(file, "utf8")) as CardData;
}

export function applyTemplate(card: Record<string, unknown>, template: Record<string, unknown>): void {
  const copy = template.copy && typeof template.copy === "object" ? template.copy as Record<string, unknown> : {};
  for (const [key, value] of Object.entries(copy)) {
    if (typeof value === "string" && value.trim()) card[key] = value;
  }
  if (typeof template.art === "string") card.art = template.art;
  if (template.labels && typeof template.labels === "object") card.labels = template.labels;
  if (typeof template.eyebrow === "string") card.eyebrow = template.eyebrow;
}

export async function buildV5Data(
  kind: V5Kind,
  context: { userId?: string; name?: string; telegramUserId?: number; period?: "24H" | "7D" | "30D"; signalId?: string; eventKey?: string; template?: Record<string, unknown> } = {},
): Promise<{ data: CardData; variant: string; width: number; height: number }> {
  const data = loadV5Catalog();
  data.brand.sample = false;
  data.brand.disclaimer = "Trading involves risk. Signals do not guarantee profit.";
  const card = data.cards.find((item) => item.id === kind);
  if (!card) throw new Error(`v5 card ${kind} is missing`);
  if (context.template) applyTemplate(card, context.template);
  await overlayLive(card, kind, context);
  const ratio = data.ratios[card.ratio];
  const size = cardDimensions(kind,ratio,card);
  return {
    data,
    variant: data.locks[kind] || "A",
    width: size.width,
    height: size.height,
  };
}

export function cardDimensions(kind: V5Kind, ratio: {width:number;height:number}, card: Record<string,unknown>) {
  const rows=Array.isArray(card.members)?card.members.length:0;
  const height=kind==="leaderboard"?Math.max(520,380+Math.min(5,rows)*122):kind==="profile"?950:kind==="vip_member"?845:kind==="summary"?1030:kind==="milestone"?810:kind==="character"?1160:ratio.height;
  return {width:ratio.width,height};
}

type CardContext = { userId?: string; name?: string; telegramUserId?: number; period?: "24H" | "7D" | "30D"; signalId?: string; eventKey?: string };

function unavailable(kind: string): never {
  throw new Error("No verified data for " + kind);
}

function numeric(value: unknown): number | null {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function candleRows(candles: Awaited<ReturnType<typeof loadStoredCandles>>) {
  return candles.filter(c => [c.open,c.high,c.low,c.close].every(x => Number.isFinite(x) && x > 0) && c.high >= Math.max(c.open,c.close) && c.low <= Math.min(c.open,c.close))
    .map(c => ({ o:c.open, h:c.high, l:c.low, c:c.close, t:c.openTime }));
}

async function overlayLive(card: Record<string, unknown>, kind: V5Kind, context: CardContext): Promise<void> {
  const timeZone = await loadDisplayTimeZone();
  if (kind === "live_price") {
    const loaded = await loadQuote();
    const { quote } = loaded;
    const { candles } = await loadCandles("H1", 24);
    const bars = candleRows(candles);
    if (bars.length < 2 || !Number.isFinite(quote.mid) || quote.mid <= 0) unavailable(kind);
    card.price = Number(quote.mid.toFixed(2));
    card.previousClose = bars[0].o;
    card.high = Math.max(quote.mid, ...bars.map(c => c.h));
    card.low = Math.min(quote.mid, ...bars.map(c => c.l));
    card.series = bars.map(c => c.c);
    card.candles = bars;
    card.session = sessionLabel();
    card.status = loaded.statusLabel.toUpperCase();
    card.symbol = "XAUUSD";
    card.timestamp = formatAbsoluteTime(quote.sourceTimestamp, timeZone) ?? sessionLabel();
    return;
  }
  if (kind === "performance" || kind === "summary" || kind === "milestone") {
    const period = context.period ?? (kind === "summary" ? "24H" : "30D");
    const hours = period === "24H" ? 24 : period === "7D" ? 168 : 720;
    const cutoff = kind === "summary" ? new Date(startOfIstDay()) : new Date(Date.now() - hours * 3600_000);
    const closed = await loadClosedSignalStats(cutoff.toISOString());
    const stats = summarizeClosedSignals(closed);
    const verified = closed.filter(row => row.pips !== null && ["CLOSED","STOP_LOSS_HIT","TP3_HIT","BREAK_EVEN"].includes(row.status));
    if (!stats.decided || stats.winRate === null || stats.totalPips === null || !verified.length) unavailable(kind);
    let sum = 0;
    card.series = verified.map(row => sum += row.pips!);
    card.period = kind === "summary" ? "Today IST" : period;
    if (kind === "performance") {
      card.eyebrow = "PERFORMANCE • " + period;
      card.headline = "Win rate";
      card.headlineAccent = stats.winRate + "%";
      card.caption = stats.decided + " decided signals";
      card.stats = [
        { label: "CLOSED", value: String(stats.decided) },
        { label: "WINS", value: String(stats.wins) },
        { label: "NET PIPS", value: String(stats.totalPips) },
      ];
      if (stats.averageR != null) card.stats = [...card.stats as unknown[], { label: "AVG R", value: String(stats.averageR) }];
    }
    if (kind === "summary") {
      card.stats = [
        { label: "SIGNALS CLOSED", value: String(stats.decided) },
        { label: "WIN RATE", value: stats.winRate + "%" },
        { label: "TOTAL PIPS", value: String(stats.totalPips) },
        { label: "WINS", value: String(stats.wins) },
        { label: "LOSSES", value: String(stats.losses) },
      ];
      card.name = safeCardName(context.name, "Trading desk");
      if (context.userId) {
        const recap = await liveRecapCard(context.userId);
        card.stats = [...card.stats as unknown[], { label: "YOUR LESSONS", value: String(recap.lessons) }];
      }
    }
    if (kind === "milestone") {
      card.value = (stats.totalPips > 0 ? "+" : "") + stats.totalPips;
      card.caption = "Net pips from " + stats.decided + " decided signals";
      card.sub = period + " verified history";
      // Actual time buckets, never fabricated percentage shares of total pips.
      const weeks = new Map<string, number>();
      for (const row of verified) if (row.closedAt) {
        const week = new Date(row.closedAt).toISOString().slice(0,10);
        weeks.set(week, (weeks.get(week) ?? 0) + row.pips!);
      }
      card.weeklyBreakdown = [...weeks].map(([label,pips]) => ({label,pips}));
    }
    return;
  }
  if (kind === "character") {
    // The mascot is editorial artwork, not a user's statistical profile.
    card.meters = [];
    return;
  }
  if (kind === "profile" || kind === "vip_member") {
    if (!context.userId) unavailable(kind);
    const profile = await liveProfileCard(context.userId, context.name ?? "Member", context.telegramUserId ?? 0);
    card.name = safeCardName(profile.name, "Member");
    card.level = profile.level;
    card.handle = context.telegramUserId ? String(context.telegramUserId) : "Member";
    card.rows = [
      { label: "REFERRALS", value: String(profile.referrals) },
      { label: "LESSONS", value: String(profile.lessons) },
      { label: "BADGE", value: profile.badge },
    ];
    if (kind === "vip_member") {
      const membership = await currentMembership(context.userId);
      if (!membershipIsActive(membership) || !membership) unavailable(kind);
      const settings = await loadCommercialSettings();
      const plan = settings.plans.find(p => p.id === membership.plan_id);
      card.plan = plan?.name.replace(/\s*\(TEST default\)\s*/gi, " ").trim() || "VIP";
      card.tier = "ACTIVE";
      card.memberCode = context.telegramUserId ? "ID " + context.telegramUserId : "VIP";
      card.since = membership.expires_at ? "Until " + (formatAbsoluteTime(membership.expires_at,timeZone) ?? "expiry") : "Active membership";
      card.perks = [
        { label: "MEMBERSHIP", value: "Active" },
        { label: "REFERRALS", value: String(profile.referrals) },
        { label: "LESSONS", value: String(profile.lessons) },
      ];
    }
    return;
  }
  if (kind === "leaderboard") {
    const rows = await sql<{name:string; n:string}>(
      "select coalesce(p.display_name,p.code) as name, count(a.id)::text as n from referral_partners p join referral_attributions a on a.partner_id=p.id group by p.id having count(a.id)>0 order by count(a.id) desc, p.id limit 5"
    );
    if (!rows.length) unavailable(kind);
    const settings = await loadCommercialSettings();
    card.eyebrow = "REFERRALS";
    card.title = "REFERRAL LEADERS";
    card.members = rows.map((row,index) => ({ rank:index+1, name:safeCardName(row.name,"Member"), referrals:Number(row.n), avatar:["characters_v4/aurel_vip.png","characters_v4/bruno_win.png","characters_v4/bram_loss.png","characters_v4/pip_wave.png","characters_v4/kairo_proud.png"][index] }));
    card.tiers = settings.commission.kind === "percent" && settings.commission.percent != null ? [{label:"DIRECT",value:settings.commission.percent}] : [];
    return;
  }
  if (kind === "signal_new") {
    const signal = await sqlOne<{ public_id:string; symbol:string; direction:string; entry:string; stop_loss:string; status:string; entry_zone_low:string|null; entry_zone_high:string|null; confidence:string|null; timeframe:string; published_at:string|null }>(
      "select public_id,(select symbol from instruments where id=signals.instrument_id) as symbol,direction,entry::text,stop_loss::text,status,entry_zone_low::text,entry_zone_high::text,confidence::text,timeframe,published_at from signals where ($1::text is null and status in ('PENDING_ENTRY','ACTIVE','TP1_HIT','TP2_HIT') or $1::text is not null and public_id=$1) order by id desc limit 1",
      [context.signalId ?? null]
    );
    if (!signal) unavailable(kind);
    const bars = candleRows(await loadStoredCandles((signal.timeframe || "M15") as Timeframe, 40, undefined, signal.symbol));
    const entryLow = numeric(signal.entry_zone_low ?? signal.entry), entryHigh = numeric(signal.entry_zone_high ?? signal.entry), stop = numeric(signal.stop_loss);
    const targets = await sql<{price:string}>("select price::text from signal_targets where signal_id=(select id from signals where public_id=$1) order by target_index",[signal.public_id]);
    const targetPrices = targets.map(r => numeric(r.price)).filter((p):p is number=>p!==null && p>0);
    if (bars.length<2 || entryLow === null || entryHigh === null || stop === null || Math.min(entryLow,entryHigh,stop)<=0 || !targetPrices.length) unavailable(kind);
    card.candles = bars;
    card.symbol = signal.symbol;
    card.digits = marketSpec(signal.symbol).digits;
    card.session = sessionLabel();
    card.signalId = signal.public_id;
    card.side = signal.direction === "SHORT" || signal.direction === "SELL" ? "SELL" : "BUY";
    card.status = signal.status;
    card.entryLow = entryLow;
    card.entryHigh = entryHigh;
    card.stopLoss = stop;
    card.targets = targetPrices;
    card.confidence = numeric(signal.confidence);
    card.labels = { ...card.labels as object, chart:signal.symbol + " " + signal.timeframe };
    return;
  }
  if (kind === "signal_tp" || kind === "signal_sl") {
    // Actual persisted TP/SL event, including intermediate targets before metrics are finalized.
    const result=await sqlOne<{public_id:string;symbol:string;direction:"LONG"|"SHORT";entry:string;stop:string;price:string;to_status:string;created_at:string}>(
      "select s.public_id,(select symbol from instruments where id=s.instrument_id) as symbol,s.direction,s.entry::text,coalesce(s.original_stop_loss,s.stop_loss)::text as stop,e.price::text,e.to_status,e.created_at from signal_events e join signals s on s.id=e.signal_id where e.price is not null and ($1::text is null or s.public_id=$1) and ($3::text is null or e.event_key=$3) and (case when $2='signal_sl' then e.to_status='STOP_LOSS_HIT' else e.to_status in ('TP1_HIT','TP2_HIT','TP3_HIT') end) order by e.id desc limit 1",
      [context.signalId??null,kind,context.eventKey??null]
    );
    if(!result)unavailable(kind);
    const entry=numeric(result.entry),exit=numeric(result.price),stop=numeric(result.stop);
    if(entry===null||exit===null||stop===null||entry<=0||exit<=0||entry===exit)unavailable(kind);
    const settings=await loadSignalSettings();
    const pips=pipsFor(result.direction,entry,exit,pipSizeFor(result.symbol,settings.pipSize));
    if(!Number.isFinite(pips)||(kind==="signal_sl"?pips>=0:pips<=0))unavailable(kind);
    card.signalId=result.public_id;
    card.symbol=result.symbol; card.digits=marketSpec(result.symbol).digits;
    card.side=result.direction==="SHORT"?"SELL":"BUY";
    card.entry=entry; card.exit=exit; card.pips=Math.abs(pips);
    card.timestamp=formatAbsoluteTime(result.created_at,timeZone)??"Recorded event";
    card.eyebrow=kind==="signal_sl"?"SL HIT":"TARGET HIT";
    card.targetLabel=result.to_status.replaceAll("_"," ");
    const multiple=rMultipleFor(result.direction,entry,stop,exit);
    card.riskR=multiple===null?"Closed":multiple+"R";
    card.series = [];
    return;
  }
}
