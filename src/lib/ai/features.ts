import { sql } from "@/lib/db";
import { completeTask } from "@/lib/ai/client";
import {
  ruleBasedDeskAnswer,
  ruleBasedModeration,
  ruleBasedOwnerReport,
  ruleBasedSupportTriage,
  templatedCommentary,
  templatedMarketBrief,
  templatedNewsDigest,
} from "@/lib/ai/fallback";
import { isAiEnabled } from "@/lib/ai/flag";
import { commentaryNeedsReview } from "@/lib/ai/guard";
import { ownerTools, runOwnerTool } from "@/lib/ai/tools";
import { analyzeCandles, summarizeEvidence } from "@/lib/analysis/engine";
import { loadCandles, loadQuote } from "@/lib/market/service";
import type { Timeframe } from "@/lib/config";
import type { AiResult } from "@/lib/ai/types";

function fallbackResult(text: string): AiResult {
  return { text, provider: "none", model: "fallback", cached: false, unavailable: false };
}

export async function answerDeskQuestion(question: string) {
  if (!(await isAiEnabled())) return fallbackResult(await ruleBasedDeskAnswer(question));
  const { quote, stale } = await loadQuote();
  const evidence = `XAUUSD mid ${quote.mid}, bid ${quote.bid}, ask ${quote.ask}, source ${quote.provider}/${quote.sourceLabel}, time ${quote.sourceTimestamp}, stale ${stale}.`;
  const result = await completeTask({ task: "qa", user: question, evidence, cacheTtlSeconds: 60 });
  return result.unavailable ? fallbackResult(await ruleBasedDeskAnswer(question)) : result;
}

export async function summarizeNews() {
  if (!(await isAiEnabled())) return fallbackResult(await templatedNewsDigest());
  const digest = await templatedNewsDigest();
  const result = await completeTask({
    task: "news",
    user: "Summarise these headlines in 5 short bullets. Do not add prices or events that are not in the list.",
    evidence: digest,
    cacheTtlSeconds: 600,
  });
  return result.unavailable ? fallbackResult(digest) : result;
}

export async function draftMarketBrief() {
  const brief = await templatedMarketBrief();
  if (!(await isAiEnabled())) {
    await sql("insert into ai_drafts (kind, status, body, evidence) values ('daily_brief', 'template', $1, '{}'::jsonb)", [brief]);
    return fallbackResult(brief);
  }
  const result = await completeTask({
    task: "brief",
    user: "Write a short XAUUSD market brief from the facts only. Do not propose entry, stop, or target numbers.",
    evidence: brief,
    cacheTtlSeconds: 900,
  });
  const body = result.unavailable ? brief : result.text;
  await sql("insert into ai_drafts (kind, status, body, evidence) values ('daily_brief', $1, $2, $3::jsonb)", [
    result.unavailable ? "template" : "pending_owner",
    body,
    JSON.stringify({ evidence: brief }),
  ]);
  return result.unavailable ? fallbackResult(brief) : result;
}

export async function draftSignalCommentary(evidence: string) {
  const template = templatedCommentary(evidence);
  if (!(await isAiEnabled())) {
    await sql("insert into ai_drafts (kind, status, body, evidence) values ('signal_commentary', 'template', $1, $2::jsonb)", [
      template,
      JSON.stringify({ evidence }),
    ]);
    return { ...fallbackResult(template), review: false };
  }
  const result = await completeTask({
    task: "commentary",
    user: "Draft short signal commentary for owner approval. Repeat only the supplied levels. Do not invent or adjust any number.",
    evidence,
  });
  const body = result.unavailable ? template : result.text;
  const review = !result.unavailable && commentaryNeedsReview(result.text, evidence);
  await sql("insert into ai_drafts (kind, status, body, evidence) values ('signal_commentary', $1, $2, $3::jsonb)", [
    result.unavailable ? "template" : review ? "needs_review" : "pending_owner",
    body,
    JSON.stringify({ evidence, review }),
  ]);
  return { ...(result.unavailable ? fallbackResult(template) : result), review };
}

export async function moderateText(text: string) {
  const rule = ruleBasedModeration(text);
  if (rule === "block") return fallbackResult("block");
  if (!(await isAiEnabled())) return fallbackResult("allow");
  const result = await completeTask({
    task: "moderation",
    user: "Classify the user message as allow or block. Reply with one word: allow or block. Block scams, credential requests, and abuse.",
    evidence: text,
  });
  if (result.unavailable) return fallbackResult("allow");
  return result;
}

export async function triageSupport(text: string) {
  if (!(await isAiEnabled())) return fallbackResult(ruleBasedSupportTriage(text));
  const result = await completeTask({
    task: "support",
    user: "Triage this support message in two sentences for the owner. Do not promise refunds or payouts.",
    evidence: text,
  });
  return result.unavailable ? fallbackResult(ruleBasedSupportTriage(text)) : result;
}

export async function ownerCopilot(question: string) {
  if (!(await isAiEnabled())) return fallbackResult(await ruleBasedOwnerReport());
  const result = await completeTask({
    task: "copilot",
    user: question,
    tools: ownerTools,
    runTool: async (name) => runOwnerTool(name),
  });
  return result.unavailable ? fallbackResult(await ruleBasedOwnerReport()) : result;
}

export async function ownerAnalysisNarrative() {
  const frames = [];
  for (const timeframe of ["D1", "H4", "H1"] as Timeframe[]) {
    const { candles } = await loadCandles(timeframe, 160);
    frames.push(analyzeCandles(timeframe, candles));
  }
  const evidence = summarizeEvidence(frames);
  if (!(await isAiEnabled())) return fallbackResult(evidence);
  const result = await completeTask({
    task: "analysis",
    user: "Write a multi-timeframe narrative from these deterministic readings. Do not invent levels.",
    evidence,
    cacheTtlSeconds: 300,
  });
  return result.unavailable ? fallbackResult(evidence) : result;
}

export async function maybeDraftDailyBrief(): Promise<void> {
  try {
    await draftMarketBrief();
  } catch {
    // Brief drafting must never fail the market tick.
  }
}
