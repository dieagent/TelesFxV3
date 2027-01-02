import { summarizeEvidence } from "@/lib/analysis/engine";
import {
  buildStrategyContext,
  conflictingSetups,
  runStrategies,
  type SetupProposal,
} from "@/lib/analysis/setups";
import { isSwing, runSwingStrategies } from "@/lib/analysis/swing";
import { draftSignalCommentary } from "@/lib/ai/features";
import { cryptoMood, isCoin, reviewNews } from "@/lib/ai/review/context";
import { activeProviders } from "@/lib/ai/review/providers";
import { heldBackRecently, loadReviewMode, recordReview, reviewCandidate, type ReviewMode, type ReviewOutcome } from "@/lib/ai/review/review";
import type { Timeframe } from "@/lib/config";
import { emitDeskEvent } from "@/lib/events";
import { fetchCalendar } from "@/lib/market/biquote";
import { loadCandles, loadQuote } from "@/lib/market/service";
import { validateCandles } from "@/lib/market/validate";
import type { CalendarEvent, Candle, Quote } from "@/lib/market/types";
import { GOLD, marketSettings, type MarketSpec } from "@/lib/market/instruments";
import { validatePublicationGate } from "@/lib/risk/gate";
import { tradePlan } from "@/lib/signals/profit";
import { loadSignalSettings } from "@/lib/signals/settings";
import {
  createSignalFromProposal,
  insertAnalysisRun,
  insertProposal,
  insertStrategyResult,
  loadOpenSignals,
  postedForDay,
  publishedInHour,
  transitionSignal,
  type SignalRow,
  loadSignalMessages,
} from "@/lib/signals/store";
import { publishSignal, type PublishResult } from "@/lib/signals/publisher";
import { safeErrorMessage } from "@/lib/telegram/redact";
import type { TelegramTransport } from "@/lib/broadcast/queue";

export type MarketBundle = {
  quote: Quote;
  stale: boolean;
  disagreement: boolean;
  candles: Partial<Record<Timeframe, Candle[]>>;
  candleIssues: string[];
  calendar: CalendarEvent[] | null;
};

export async function loadMarketBundle(): Promise<MarketBundle> {
  const { quote, disagreement, stale } = await loadQuote();
  const candles: Partial<Record<Timeframe, Candle[]>> = {};
  const candleIssues: string[] = [];
  for (const timeframe of ["D1", "H4", "H1", "M15", "M5"] as Timeframe[]) {
    const loaded = await loadCandles(timeframe, 220);
    candles[timeframe] = loaded.candles;
    candleIssues.push(...loaded.issues.map((issue) => `${timeframe} ${issue}`));
    candleIssues.push(...validateCandles(loaded.candles.filter((candle) => candle.complete), timeframe).map((issue) => `${timeframe} ${issue}`));
  }
  let calendar: CalendarEvent[] | null = null;
  try {
    calendar = await fetchCalendar(12);
  } catch {
    calendar = null;
  }
  return { quote, stale, disagreement, candles, candleIssues: [...new Set(candleIssues)], calendar };
}

export type EngineResult = {
  analysisRunId: string | null;
  proposals: number;
  approved: number;
  created: string[];
  blocked: string[];
  summary: string;
};

function commentaryEvidence(proposal: SetupProposal, quote: Quote): string {
  return [
    `market ${quote.symbol}`,
    `strategy ${proposal.strategyCode}`,
    `direction ${proposal.direction}`,
    `entry ${proposal.entry}`,
    `stop ${proposal.stopLoss}`,
    `tp1 ${proposal.tp1}`,
    `tp2 ${proposal.tp2}`,
    `tp3 ${proposal.tp3 ?? "none"}`,
    `rr ${proposal.rewardRisk}`,
    `reasons ${proposal.reasonCodes.join(",")}`,
    `quote ${quote.mid} at ${quote.sourceTimestamp} from ${quote.provider}`,
  ].join("\n");
}

/** Never throws and never waits on a missing key: no key or mode off means no review at all. */
async function aiReview(proposal: SetupProposal, bundle: MarketBundle, summary: string, now: Date, symbol: string, mode: ReviewMode): Promise<ReviewOutcome | null> {
  try {
    const mood = isCoin(symbol) ? await cryptoMood() : null;
    return await reviewCandidate({
      symbol,
      strategyCode: proposal.strategyCode,
      direction: proposal.direction,
      timeframe: proposal.timeframe,
      entry: proposal.entry,
      stopLoss: proposal.stopLoss,
      tp1: proposal.tp1,
      tp2: proposal.tp2,
      tp3: proposal.tp3,
      rewardRisk: proposal.rewardRisk,
      reasonCodes: proposal.reasonCodes,
      evidence: summary,
      madeAt: now,
      spread: bundle.quote.spread,
      news: await reviewNews(),
      calendar: bundle.calendar ?? [],
      extra: mood ? [mood] : [],
    }, { mode });
  } catch {
    return null;
  }
}

export async function runSignalEngine(options?: {
  bundle?: MarketBundle;
  transport?: TelegramTransport | null;
  notifyOwner?: (signal: SignalRow) => Promise<void>;
  now?: Date;
  market?: MarketSpec;
}): Promise<EngineResult> {
  const market = options?.market ?? GOLD;
  const gold = market.symbol === "XAUUSD";
  const bundle = options?.bundle ?? await loadMarketBundle();
  const settings = marketSettings(await loadSignalSettings(), market, bundle.quote.mid);
  const now = options?.now ?? new Date();
  const ctx = buildStrategyContext(bundle.candles, gold ? settings : { ...settings, digits: market.digits, minZonePad: market.pip * 2 }, now);
  // A strategy that is switched off neither posts nor blocks another one by disagreeing with it.
  const outcomes = [
    ...runStrategies(ctx),
    ...runSwingStrategies({ symbol: market.symbol, daily: bundle.candles.D1 ?? [], m5: bundle.candles.M5 ?? [], digits: market.digits }),
  ].filter((outcome) => !settings.strategiesOff.includes(outcome.strategyCode));
  const frames = Object.values(ctx.evidence).filter(Boolean);
  const summary = summarizeEvidence(frames as NonNullable<(typeof frames)[number]>[], market.digits);
  const dataCutoff = bundle.candles.M15?.filter((candle) => candle.complete).at(-1)?.openTime ?? bundle.quote.sourceTimestamp;
  // Other markets only leave a record when a strategy found something: 14 of them run all day.
  if (!gold && !outcomes.some((outcome) => outcome.proposal)) {
    return { analysisRunId: null, proposals: 0, approved: 0, created: [], blocked: [], summary };
  }
  const analysisRunId = await insertAnalysisRun({
    symbol: market.symbol,
    providerCode: bundle.quote.provider,
    status: "ok",
    evidence: { summary, quote: bundle.quote, issues: bundle.candleIssues },
    dataCutoff,
  });

  const open = (await loadOpenSignals()).filter((signal) => (signal.symbol ?? "XAUUSD") === market.symbol);
  const created: string[] = [];
  const blocked: string[] = [];
  let approved = 0;
  const hourAtr = ctx.evidence.H1?.atr ?? null;
  let sentThisHour = outcomes.some((outcome) => outcome.proposal)
    && await publishedInHour(market.symbol, now);
  // No key means no review at all, also no record of an earlier one. Two reviews per market and tick at most.
  const reviewMode: ReviewMode = activeProviders().length ? await loadReviewMode() : "off";
  let reviewsLeft = 2;
  const conflict = conflictingSetups(outcomes.filter((outcome) => !isSwing(outcome.strategyCode)));

  for (const outcome of outcomes) {
    if (gold || outcome.proposal) await insertStrategyResult(analysisRunId, outcome.strategyCode, outcome.proposal?.direction ?? null, outcome.status, {
      reasons: outcome.reasons,
      proposal: outcome.proposal,
    });
    if (!outcome.proposal) continue;
    // The slow daily strategies and the fast ones each have their own place in a market.
    const swing = isSwing(outcome.strategyCode);
    if (swing && await postedForDay(market.symbol, outcome.strategyCode, String(outcome.proposal.evidence.day))) continue;
    const againstSwing = !swing && open.some((signal) => isSwing(signal.strategy_code) && signal.direction !== outcome.proposal!.direction);
    const validation = validatePublicationGate({
      draft: {
        direction: outcome.proposal.direction,
        entry: outcome.proposal.entry,
        stopLoss: outcome.proposal.stopLoss,
        tp1: outcome.proposal.tp1,
        tp2: outcome.proposal.tp2,
        tp3: outcome.proposal.tp3,
      },
      // The tested index dip has a small target and a high hit rate, so the minimum is not for it.
      minRewardRisk: swing ? 0 : settings.minRewardRisk,
      rewardRisk: outcome.proposal.rewardRisk,
      duplicateDistance: settings.duplicateDistance,
      spread: bundle.quote.spread,
      maxSpread: settings.maxSpread,
      stale: bundle.stale,
      candleIssues: bundle.candleIssues,
      killSwitch: settings.killSwitch,
      openSignals: open.filter((signal) => isSwing(signal.strategy_code) === swing).map((signal) => ({ direction: signal.direction, status: signal.status, entry: Number(signal.entry) })),
      maxConcurrent: Math.min(settings.maxConcurrent, settings.maxPerMarket),
      maxSpreadShare: settings.maxSpreadShare,
      minStopDistance: hourAtr === null ? null : hourAtr * settings.minStopAtr,
      sentThisHour: swing ? false : sentThisHour,
      atr: ctx.evidence.M15?.atr ?? ctx.evidence.H1?.atr ?? null,
      minAtr: settings.minAtr,
      maxAtr: settings.maxAtr,
      quoteDisagreement: bundle.disagreement,
      calendarAvailable: bundle.calendar !== null,
      calendarEvents: bundle.calendar ?? [],
      newsBlackoutMinutesBefore: settings.newsBlackoutMinutesBefore,
      newsBlackoutMinutesAfter: settings.newsBlackoutMinutesAfter,
      now,
      strategyConflict: swing ? false : conflict || againstSwing,
    });
    // The AI only looks at setups the rules already passed. As a filter it answers before the post;
    // in watch-only mode it answers after the post, so it never slows a signal down.
    const filterOn = validation.status === "APPROVED" && reviewMode === "filter";
    if (filterOn && await heldBackRecently(market.symbol, outcome.strategyCode, outcome.proposal.direction, swing ? 20 : 4)) {
      blocked.push(`${outcome.strategyCode}:AI_SKIP:earlier`);
      continue;
    }
    let review: ReviewOutcome | null = null;
    if (filterOn && reviewsLeft > 0) {
      reviewsLeft -= 1;
      review = await aiReview(outcome.proposal, bundle, summary, now, market.symbol, "filter");
    }
    // A refused setup is never shown to anyone, so no text is drafted for it.
    const commentary = validation.status === "APPROVED" && !review?.blocks
      ? await draftSignalCommentary(commentaryEvidence(outcome.proposal, bundle.quote))
      : { text: "", model: "fallback" };
    const proposalId = await insertProposal({
      symbol: market.symbol,
      analysisRunId,
      proposal: outcome.proposal,
      validation,
      commentary: commentary.text,
      commentarySource: commentary.model === "fallback" ? "template" : "ai",
      providerCode: bundle.quote.provider,
      dataTimestamp: bundle.quote.sourceTimestamp,
    });
    await emitDeskEvent({
      type: "signal.proposed",
      entity: "proposal",
      entityId: proposalId,
      payload: { strategy: outcome.proposal.strategyCode, validation: validation.status, reasons: validation.reasons },
    });
    if (validation.status !== "APPROVED") {
      blocked.push(`${outcome.strategyCode}:${validation.status}:${validation.reasons.join(",")}`);
      continue;
    }
    if (review?.blocks) {
      await recordReview({ outcome: review, kind: "live", proposalId, symbol: market.symbol, strategyCode: outcome.strategyCode, direction: outcome.proposal.direction });
      blocked.push(`${outcome.strategyCode}:AI_SKIP:${review.combined.skips}-${review.combined.takes}`);
      continue;
    }
    approved += 1;
    const expiresAt = new Date(now.getTime() + settings.signalExpiryHours * 3600_000).toISOString();
    const status = settings.publishMode === "auto" ? "VALIDATING" : "PENDING_APPROVAL";
    const signal = await createSignalFromProposal({
      symbol: market.symbol,
      proposalId,
      proposal: { ...outcome.proposal, evidence: { ...outcome.proposal.evidence, trade: await tradePlan(market.symbol, bundle.quote.spread) } },
      status,
      summary: `${summary}\n${commentary.text}`,
      commentarySource: commentary.model === "fallback" ? "template" : "ai",
      providerCode: bundle.quote.provider,
      dataTimestamp: bundle.quote.sourceTimestamp,
      expiresAt,
    });
    if (review) await recordReview({ outcome: review, kind: "live", proposalId, signalPublicId: signal.public_id, symbol: market.symbol, strategyCode: outcome.strategyCode, direction: outcome.proposal.direction });
    created.push(signal.public_id);
    open.push(signal);
    if (settings.publishMode === "manual") {
      await emitDeskEvent({
        type: "signal.pending_approval",
        entity: "signal",
        entityId: signal.public_id,
        payload: { strategy: signal.strategy_code },
      });
      if (options?.notifyOwner) await options.notifyOwner(signal);
    } else {
      const published = await publishSignal(signal, options?.transport ?? null, { automatic: true })
        .catch((error: unknown): PublishResult => ({ published: false, reason: `error: ${safeErrorMessage(error)}` }));
      // An unconfirmed post may be in the channel: it stays open, so the same setup is not posted twice.
      if (published.published && !swing) sentThisHour = true;
      const reached = !published.published && (published.uncertain || (await loadSignalMessages(signal.id)).some((row) => Number(row.chat_id) < 0));
      if (reached) blocked.push(`${signal.public_id}:${published.reason}`);
      else if (!published.published) {
        blocked.push(`${signal.public_id}:${published.reason}`);
        // Nobody received it, so it must not stay open and hold back the next signal of this market.
        await transitionSignal(signal, "CANCELLED", `unpublished:${signal.public_id}`, null, { reason: published.reason });
        open.pop();
      }
    }
    if (reviewMode === "shadow" && reviewsLeft > 0) {
      reviewsLeft -= 1;
      const late = await aiReview(outcome.proposal, bundle, summary, now, market.symbol, "shadow");
      if (late) await recordReview({ outcome: late, kind: "live", proposalId, signalPublicId: signal.public_id, symbol: market.symbol, strategyCode: outcome.strategyCode, direction: outcome.proposal.direction });
    }
  }

  await emitDeskEvent({
    type: "analysis.completed",
    entity: "analysis_run",
    entityId: analysisRunId,
    payload: { proposals: outcomes.filter((outcome) => outcome.proposal).length, approved, created },
  });

  return {
    analysisRunId,
    proposals: outcomes.filter((outcome) => outcome.proposal).length,
    approved,
    created,
    blocked,
    summary,
  };
}
