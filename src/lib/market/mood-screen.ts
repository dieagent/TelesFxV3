import { escapeHtml } from "@/lib/bot/format";
import { pickCopyVariant } from "@/lib/copy/variants";
import { formatGoldPrice } from "@/lib/format/price";
import { formatAbsoluteTime, formatClockTime } from "@/lib/format/time";
import {
  loadMarketMoodView,
  type MarketMoodView,
  type TrendBias,
} from "@/lib/market/mood";
import { marketStatusLabel } from "@/lib/market/status";

export type MoodMeter = {
  bullScore: number; // 0-100 Bruno
  bearScore: number; // 0-100 Bram
  lean: "bull" | "bear" | "balanced";
  bar: string; // text meter with {e:key} tokens, Bruno vs Bram
};

const METER_WIDTH = 10;
const FILLED = "▓";
const EMPTY = "░";
const EXPLAIN_SITUATION = "market.mood.explain";
const FORBIDDEN = /\b(undefined|null|stale|not stored)\b|—|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/i;
const TIMEFRAMES = ["H1", "H4", "D1"] as const;

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function isSafeUserText(value: string | null | undefined): value is string {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text) return false;
  return !FORBIDDEN.test(text);
}

function safeText(value: string | null | undefined, fallback: string): string {
  return isSafeUserText(value) ? value.trim() : fallback;
}

function sessionLabel(view: MarketMoodView): string {
  if (view.session === "closed") return "Market closed";
  return safeText(view.session, "Session waiting on the clock");
}

function statusLabel(view: MarketMoodView): string {
  if (view.status === "unavailable") return "Price update delayed";
  return safeText(marketStatusLabel(view.status), "Price update delayed");
}

function volatilityLabel(view: MarketMoodView): string {
  if (view.volatility.label === "unavailable") return "Volatility waiting on candles";
  return safeText(view.volatility.label, "Volatility waiting on candles");
}

function atrLabel(view: MarketMoodView): string {
  const formatted = formatGoldPrice(view.volatility.atr) ?? view.volatility.atrLabel;
  return safeText(formatted, "ATR waiting on candles");
}

function biasWord(timeframe: (typeof TIMEFRAMES)[number], bias: TrendBias): string {
  if (bias === "unavailable") return `${timeframe} waiting`;
  return bias;
}

function compactBias(view: MarketMoodView): string {
  return TIMEFRAMES.map((timeframe) => `${timeframe} ${biasWord(timeframe, view.trend[timeframe])}`).join(" · ");
}

function firstFiniteLevel(...values: Array<number | null | undefined>): number | null {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

function supportLabel(view: MarketMoodView): string {
  return formatGoldPrice(firstFiniteLevel(view.levels?.s1, view.levels?.priorDayLow)) ?? "level waiting on candles";
}

function resistanceLabel(view: MarketMoodView): string {
  return formatGoldPrice(firstFiniteLevel(view.levels?.r1, view.levels?.priorDayHigh)) ?? "level waiting on candles";
}

function eventTimeLabel(event: MarketMoodView["nextHighImpactEvents"][number]): string {
  const fromIso = formatClockTime(event.timeIso, "Asia/Kolkata") ?? formatAbsoluteTime(event.timeIso, "Asia/Kolkata");
  if (fromIso) return fromIso;
  if (isSafeUserText(event.timeLabel) && /IST|UTC/.test(event.timeLabel)) return event.timeLabel.trim();
  return "time waiting";
}

function eventsLabel(view: MarketMoodView): string {
  if (!view.nextHighImpactEvents.length) {
    return "No high-impact event is listed for the next stretch.";
  }
  const rows = view.nextHighImpactEvents
    .map((event) => {
      const name = safeText(event.name, "High-impact event");
      const currency = safeText(event.currency, "");
      const time = eventTimeLabel(event);
      return currency ? `${time} · ${currency} · ${name}` : `${time} · ${name}`;
    })
    .filter((row) => isSafeUserText(row));
  return rows.length ? rows.join(" · ") : "No high-impact event is listed for the next stretch.";
}

function leanLabel(lean: MoodMeter["lean"]): string {
  if (lean === "bull") return "Bruno leads";
  if (lean === "bear") return "Bram leads";
  return "Balanced desk";
}

function allBiasesWaiting(view: MarketMoodView): boolean {
  return TIMEFRAMES.every((timeframe) => view.trend[timeframe] === "unavailable");
}

function renderMeterBar(bullScore: number, waiting: boolean): string {
  const filled = Math.round((clampScore(bullScore) / 100) * METER_WIDTH);
  const blocks = `${FILLED.repeat(filled)}${EMPTY.repeat(Math.max(0, METER_WIDTH - filled))}`;
  const meter = `{e:analysis} {e:chart_up} Bruno ${blocks} Bram {e:chart_down}`;
  return waiting ? `${meter} · bias waiting on candles` : meter;
}

function tfScore(bias: TrendBias): number | null {
  if (bias === "bullish") return 2;
  if (bias === "bearish") return -2;
  if (bias === "neutral") return 0;
  return null;
}

export function scoreMoodMeter(view: MarketMoodView): MoodMeter {
  const scores = TIMEFRAMES.map((timeframe) => tfScore(view.trend[timeframe])).filter((value): value is number => value !== null);
  if (!scores.length) {
    return {
      bullScore: 50,
      bearScore: 50,
      lean: "balanced",
      bar: renderMeterBar(50, true),
    };
  }
  const net = scores.reduce((sum, value) => sum + value, 0);
  const maxPossible = scores.length * 2;
  const bullScore = clampScore(((net + maxPossible) / (2 * maxPossible)) * 100);
  const bearScore = clampScore(100 - bullScore);
  const lean: MoodMeter["lean"] = bullScore > bearScore ? "bull" : bearScore > bullScore ? "bear" : "balanced";
  return {
    bullScore,
    bearScore,
    lean,
    bar: renderMeterBar(bullScore, false),
  };
}

function fallbackExplanation(view: MarketMoodView, meter: MoodMeter): string {
  const session = sessionLabel(view);
  const lean = leanLabel(meter.lean);
  const volatility = volatilityLabel(view);
  const bias = allBiasesWaiting(view) ? "bias waiting on candles" : compactBias(view);
  return `${session} · ${lean} · volatility ${volatility}. ${bias}.`;
}

function fillExplanationTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-z0-9_]+)\}/g, (match, name: string) => values[name] ?? match);
}

export function moodCopyValues(view: MarketMoodView, explanation: string): Record<string, string> {
  const meter = scoreMoodMeter(view);
  const explain = safeText(explanation, fallbackExplanation(view, meter));
  return {
    session: sessionLabel(view),
    market_status: statusLabel(view),
    volatility: volatilityLabel(view),
    atr: atrLabel(view),
    bias: compactBias(view),
    bias_h1: biasWord("H1", view.trend.H1),
    bias_h4: biasWord("H4", view.trend.H4),
    bias_d1: biasWord("D1", view.trend.D1),
    support: supportLabel(view),
    resistance: resistanceLabel(view),
    mood_meter: meter.bar,
    bull_score: String(meter.bullScore),
    bear_score: String(meter.bearScore),
    mood_lean: leanLabel(meter.lean),
    mood_explain: explain,
    events: eventsLabel(view),
  };
}

export function moodFallbackHtml(view: MarketMoodView, explanation: string): string {
  const values = moodCopyValues(view, explanation);
  const cell = (value: string) => escapeHtml(value);
  return [
    `<h3>{e:analysis} Market mood</h3>`,
    `<p>{e:analysis} ${values.mood_meter}</p>`,
    `<p>{e:session} ${cell(values.session)} · {e:gold} ${cell(values.market_status)}</p>`,
    `<table bordered compact>`,
    `<tr><th>Session</th><td>${cell(values.session)}</td></tr>`,
    `<tr><th>Status</th><td>${cell(values.market_status)}</td></tr>`,
    `<tr><th>Volatility</th><td>${cell(values.volatility)}</td></tr>`,
    `<tr><th>H1</th><td>${cell(values.bias_h1)}</td></tr>`,
    `<tr><th>H4</th><td>${cell(values.bias_h4)}</td></tr>`,
    `<tr><th>D1</th><td>${cell(values.bias_d1)}</td></tr>`,
    `<tr><th>Support</th><td>${cell(values.support)}</td></tr>`,
    `<tr><th>Resistance</th><td>${cell(values.resistance)}</td></tr>`,
    `</table>`,
    `<blockquote>{e:analysis} Mood is context, not a signal.</blockquote>`,
    `<hr/>`,
    `<details><summary>{e:info} Desk note</summary><p>${cell(values.mood_explain)}</p><p>${cell(values.events)}</p></details>`,
    `<footer>{e:time} Times in IST · TELES FX V3</footer>`,
  ].join("");
}

export async function pickMoodExplanation(chatId: string, view: MarketMoodView): Promise<string> {
  const meter = scoreMoodMeter(view);
  const fallback = fallbackExplanation(view, meter);
  if (isSafeUserText(view.summary)) return view.summary.trim();

  const values = moodCopyValues(view, fallback);
  try {
    const picked = await pickCopyVariant(EXPLAIN_SITUATION, chatId, fallback);
    const filled = fillExplanationTemplate(picked.body, values).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (isSafeUserText(filled)) return filled;
  } catch {
    // Copy rotation is optional; the deterministic sentence still works with AI off.
  }
  return fallback;
}

export async function buildMoodScreenModel(chatId: string, view?: MarketMoodView): Promise<{
  values: Record<string, string>;
  html: string;
  meter: MoodMeter;
}> {
  const mood = view ?? (await loadMarketMoodView());
  const explanation = await pickMoodExplanation(chatId, mood);
  const meter = scoreMoodMeter(mood);
  return {
    values: moodCopyValues(mood, explanation),
    html: moodFallbackHtml(mood, explanation),
    meter,
  };
}
