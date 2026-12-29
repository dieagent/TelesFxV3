import { renderLiveCard } from "@/lib/cards/renderLive";
import { unicodeForKey } from "@/lib/emoji/dictionary";
import type { CopyButton, CopyValues } from "@/lib/copy/types";
import { formatDeskTime } from "@/lib/time/display";
import { goldMarketClock } from "@/lib/market/hours";
import { loadMarketMoodView } from "@/lib/market/mood";
import { loadMarketSnapshotView, type MarketSnapshotView } from "@/lib/market/views";
import { verifiedStats } from "@/lib/signals/stats";
import { sqlOne } from "@/lib/db";
import type { DeskScreen } from "@/lib/nav/types";

export const PENDING = "awaiting update";

export function shown(value: string | number | null | undefined, fallback = PENDING): string {
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  if (!text || /^(undefined|null|stale|—|-|n\/a|nan|not stored)$/i.test(text)) return fallback;
  return text;
}

export function publicPlanName(name: string): string {
  const cleaned = name.replace(/\s*\((?:TEST default|test)\)\s*/gi, " ").replace(/\s+/g, " ").trim();
  return cleaned || "VIP plan";
}

export function istNow(now = new Date()): string {
  return formatDeskTime(now, "Asia/Kolkata");
}

export function nextSessionLabel(now = new Date()): string {
  const clock = goldMarketClock(now);
  if (!clock.closed) return "Session is open";
  if (!clock.nextOpenAt) return "Next session time is being confirmed";
  return `Next session ${formatDeskTime(clock.nextOpenAt, "Asia/Kolkata")}`;
}

// Desk-only request coalescing; the signal engine always uses its own live feed reads.
let snapshotRead: { at:number; value:Promise<MarketSnapshotView|null> } | undefined;
let biasRead: { at:number; value:Promise<string> } | undefined;
let marketPhoto: { at:number; value:Promise<DeskScreen["photo"]> } | undefined;
const DESK_TTL=12_000;
export async function loadSnapshotSafe(): Promise<MarketSnapshotView | null> {
  if(snapshotRead && Date.now()-snapshotRead.at<DESK_TTL)return snapshotRead.value;
  const value=loadMarketSnapshotView().catch(()=>null);
  snapshotRead={at:Date.now(),value};return value;
}

export async function loadBiasSafe(): Promise<string> {
  if (biasRead && Date.now()-biasRead.at<DESK_TTL) return biasRead.value;
  const value=(async()=>{try {
      const mood = await loadMarketMoodView();
      const parts = [mood.trend.H1 !== "unavailable" ? `H1 ${mood.trend.H1}` : null,mood.trend.H4 !== "unavailable" ? `H4 ${mood.trend.H4}` : null,mood.trend.D1 !== "unavailable" ? `D1 ${mood.trend.D1}` : null].filter(Boolean);
      return parts.length?parts.join(" · "):"Bias is waiting on closed candles";
    }catch{return "Bias is waiting on closed candles";}})();
  biasRead={at:Date.now(),value};return value;
}

export async function loadCardPhoto(kind: string, context: {userId?:string;name?:string;telegramUserId?:number;period?:"24H"|"7D"|"30D";signalId?:string} = {}): Promise<DeskScreen["photo"]> {
  const render=async()=>{try{return {buffer:await renderLiveCard(kind,context),filename:kind+".png"};}catch{return undefined;}};
  if(kind!=="live_price")return render();
  if(marketPhoto && Date.now()-marketPhoto.at<DESK_TTL)return marketPhoto.value;
  const value=render();marketPhoto={at:Date.now(),value};return value;
}

export async function lastClosedResult(): Promise<string> {
  const row = await sqlOne<{ public_id: string; outcome: string | null; status: string; pips: string | null }>(
    "select public_id, outcome, status, pips::text from signals where closed_at is not null order by closed_at desc limit 1",
  ).catch(() => null);
  if (!row) return "No closed signal yet. The first decided result will land here.";
  const outcome = shown(row.outcome ?? row.status, "closed");
  const pips = row.pips ? ` · ${row.pips} pips` : "";
  return `${row.public_id} · ${outcome}${pips}`;
}

export async function deskStatsLine(sinceIso?:string): Promise<{ decided: string; wins: string; losses: string; win_rate: string; stats_line: string }> {
  const stats = await verifiedStats(sinceIso).catch(() => null);
  const decided = stats?.decided ?? 0;
  const wins = stats?.wins ?? 0;
  const losses = stats?.losses ?? 0;
  if (!decided) {
    return {
      decided: "0",
      wins: "0",
      losses: "0",
      win_rate: "Win rate waits for the first decided close",
      stats_line: "No decided close yet. Results appear after a TP or SL.",
    };
  }
  const winRate = stats?.winRate === null || stats?.winRate === undefined
    ? "Win rate waits for decided closes"
    : `${stats.winRate}%`;
  return {
    decided: String(decided),
    wins: String(wins),
    losses: String(losses),
    win_rate: winRate,
    stats_line: `Decided ${decided} · wins ${wins} · losses ${losses} · ${winRate}`,
  };
}

export function snapshotValues(snapshot: MarketSnapshotView | null, extra: CopyValues = {}): CopyValues {
  const closed = snapshot?.status === "market_closed";
  const status = closed
    ? `Market closed, last price ${shown(snapshot?.price, "quote pending")}`
    : shown(snapshot?.statusLabel, "Quote pending");
  return {
    price: shown(snapshot?.price, "quote pending"),
    bid: shown(snapshot?.bid, "bid pending"),
    ask: shown(snapshot?.ask, "ask pending"),
    spread: shown(snapshot?.spread, "spread pending"),
    change: shown(snapshot?.change, "change pending"),
    change_pct: shown(snapshot?.changePct, "change pending"),
    day_high: shown(snapshot?.dayHigh, "high pending"),
    day_low: shown(snapshot?.dayLow, "low pending"),
    session: shown(snapshot?.session, "session pending"),
    market_status: status,
    updated_at: shown(snapshot?.updatedCombined, "update time pending"),
    next_session: nextSessionLabel(),
    ist_time: istNow(),
    ...extra,
  };
}

export function liveMarketTable(values: CopyValues): string {
  return [
    "<table bordered compact>",
    "<tr><th>Field</th><th>Value</th></tr>",
    `<tr><td>Price</td><td>${escapeCell(values.price)}</td></tr>`,
    `<tr><td>Change</td><td>${escapeCell(values.change)} (${escapeCell(values.change_pct)})</td></tr>`,
    `<tr><td>Day high</td><td>${escapeCell(values.day_high)}</td></tr>`,
    `<tr><td>Day low</td><td>${escapeCell(values.day_low)}</td></tr>`,
    `<tr><td>Session</td><td>${escapeCell(values.session)}</td></tr>`,
    `<tr><td>Bias</td><td>${escapeCell(values.tf_bias)}</td></tr>`,
    "</table>",
  ].join("");
}

export function styledNav(parent: string | null): CopyButton[] {
  const row: CopyButton[] = [];
  if (parent) row.push({ text: `${unicodeForKey("menu")} Back`, callback_data: "nav:back", icon_key: "menu" });
  row.push({ text: `${unicodeForKey("gold")} Home`, callback_data: "nav:home", icon_key: "gold", style: "primary" });
  return row;
}

export function iconButton(text: string, callback: string, icon: string, style?: CopyButton["style"]): CopyButton {
  return { text: `${unicodeForKey(icon)} ${text}`, callback_data: callback, icon_key: icon, style };
}

function escapeCell(value: string | number | null | undefined): string {
  return shown(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
