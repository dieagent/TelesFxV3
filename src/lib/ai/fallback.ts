import { analyzeCandles, summarizeEvidence } from "@/lib/analysis/engine";
import { fetchNews } from "@/lib/market/biquote";
import { loadCandles, loadQuote } from "@/lib/market/service";
import type { Timeframe } from "@/lib/config";
import { sqlOne } from "@/lib/db";
import { formatDeskTime } from "@/lib/time/display";

export async function templatedMarketBrief(): Promise<string> {
  const frames = [];
  for (const timeframe of ["D1", "H4", "H1", "M15"] as Timeframe[]) {
    const { candles } = await loadCandles(timeframe, 120);
    frames.push(analyzeCandles(timeframe, candles));
  }
  const { quote } = await loadQuote();
  return [
    "TELES FX market brief (rule-based, no AI)",
    `XAUUSD mid ${quote.mid.toFixed(2)} at ${formatDeskTime(quote.sourceTimestamp)} from ${quote.provider}/${quote.sourceLabel}.`,
    summarizeEvidence(frames),
    "This brief explains stored readings only. It does not set entry, stop, or targets.",
  ].join("\n");
}

export async function templatedNewsDigest(): Promise<string> {
  try {
    const items = await fetchNews(5);
    if (!items.length) return "No headlines returned by the news feed.";
    return ["Headline list (no AI summary):", ...items.map((item) => `• ${item.title}`)].join("\n");
  } catch (error) {
    return `News unavailable: ${error instanceof Error ? error.message : "error"}`;
  }
}

export function templatedCommentary(evidence: string): string {
  return [
    "Signal commentary draft (template, no AI).",
    "Levels below are copied from the validated signal record. They were not calculated by a model.",
    evidence,
    "Owner approval is still required before publication.",
  ].join("\n");
}

export function ruleBasedModeration(text: string): "allow" | "block" {
  const lowered = text.toLowerCase();
  const blocked = ["seed phrase", "private key", "password", "send crypto", "guaranteed profit"];
  return blocked.some((phrase) => lowered.includes(phrase)) ? "block" : "allow";
}

export function ruleBasedSupportTriage(text: string): string {
  return `Support message stored for owner review. Length ${text.length} characters. No automated refund or payout decision was made.`;
}

export async function ruleBasedDeskAnswer(question: string): Promise<string> {
  const { quote } = await loadQuote();
  const { formatDeskTime } = await import("@/lib/time/display");
  return [
    "Rule-based desk reply. AI is off or unavailable.",
    `Latest stored-source quote: XAUUSD mid ${quote.mid.toFixed(2)}, bid ${quote.bid?.toFixed(2) ?? "unavailable"}, ask ${quote.ask?.toFixed(2) ?? "unavailable"}, time ${formatDeskTime(quote.sourceTimestamp)}.`,
    `Your question was recorded: ${question.slice(0, 240)}`,
    "Ask the owner desk for account, payment, or signal decisions.",
  ].join("\n");
}

export async function ruleBasedOwnerReport(): Promise<string> {
  const users = await sqlOne<{ n: string }>("select count(*)::text as n from users");
  const signals = await sqlOne<{ n: string }>("select count(*)::text as n from signals");
  const payments = await sqlOne<{ n: string }>("select count(*)::text as n from payments where status = 'verified'");
  return [
    "Owner report (database counts, no AI)",
    `Users: ${users?.n ?? "0"}`,
    `Signals: ${signals?.n ?? "0"}`,
    `Verified payments: ${payments?.n ?? "0"}`,
  ].join("\n");
}
