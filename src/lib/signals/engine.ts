import { summarizeEvidence } from "@/lib/analysis/engine";
import {
  buildStrategyContext,
  conflictingSetups,
  runStrategies,
  type SetupProposal,
} from "@/lib/analysis/setups";
import { draftSignalCommentary } from "@/lib/ai/features";
import type { Timeframe } from "@/lib/config";
import { emitDeskEvent } from "@/lib/events";
import { fetchCalendar } from "@/lib/market/biquote";
import { loadCandles, loadQuote } from "@/lib/market/service";
import { validateCandles } from "@/lib/market/validate";
import type { CalendarEvent, Candle, Quote } from "@/lib/market/types";
import { validatePublicationGate } from "@/lib/risk/gate";
import { loadSignalSettings } from "@/lib/signals/settings";
import {
  createSignalFromProposal,
  insertAnalysisRun,
  insertProposal,
  insertStrategyResult,
  loadOpenSignals,
  type SignalRow,
} from "@/lib/signals/store";
import { publishSignal } from "@/lib/signals/publisher";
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

export async function runSignalEngine(options?: {
  bundle?: MarketBundle;
  transport?: TelegramTransport | null;
  notifyOwner?: (signal: SignalRow) => Promise<void>;
  now?: Date;
}): Promise<EngineResult> {
  const settings = await loadSignalSettings();
  const bundle = options?.bundle ?? await loadMarketBundle();
  const now = options?.now ?? new Date();
  const ctx = buildStrategyContext(bundle.candles, settings, now);
  const outcomes = runStrategies(ctx);
  const frames = Object.values(ctx.evidence).filter(Boolean);
  const summary = summarizeEvidence(frames as NonNullable<(typeof frames)[number]>[]);
  const dataCutoff = bundle.candles.M15?.filter((candle) => candle.complete).at(-1)?.openTime ?? bundle.quote.sourceTimestamp;
  const analysisRunId = await insertAnalysisRun({
    providerCode: bundle.quote.provider,
    status: "ok",
    evidence: { summary, quote: bundle.quote, issues: bundle.candleIssues },
    dataCutoff,
  });

  const open = await loadOpenSignals();
  const created: string[] = [];
  const blocked: string[] = [];
  let approved = 0;
  const conflict = conflictingSetups(outcomes);

  for (const outcome of outcomes) {
    await insertStrategyResult(analysisRunId, outcome.strategyCode, outcome.proposal?.direction ?? null, outcome.status, {
      reasons: outcome.reasons,
      proposal: outcome.proposal,
    });
    if (!outcome.proposal) continue;
    const validation = validatePublicationGate({
      draft: {
        direction: outcome.proposal.direction,
        entry: outcome.proposal.entry,
        stopLoss: outcome.proposal.stopLoss,
        tp1: outcome.proposal.tp1,
        tp2: outcome.proposal.tp2,
        tp3: outcome.proposal.tp3,
      },
      minRewardRisk: settings.minRewardRisk,
      spread: bundle.quote.spread,
      maxSpread: settings.maxSpread,
      stale: bundle.stale,
      candleIssues: bundle.candleIssues,
      killSwitch: settings.killSwitch,
      openSignals: open.map((signal) => ({ direction: signal.direction, status: signal.status, entry: Number(signal.entry) })),
      maxConcurrent: settings.maxConcurrent,
      atr: ctx.evidence.M15?.atr ?? ctx.evidence.H1?.atr ?? null,
      minAtr: settings.minAtr,
      maxAtr: settings.maxAtr,
      quoteDisagreement: bundle.disagreement,
      calendarAvailable: bundle.calendar !== null,
      calendarEvents: bundle.calendar ?? [],
      newsBlackoutMinutesBefore: settings.newsBlackoutMinutesBefore,
      newsBlackoutMinutesAfter: settings.newsBlackoutMinutesAfter,
      now,
      strategyConflict: conflict,
    });
    const commentary = await draftSignalCommentary(commentaryEvidence(outcome.proposal, bundle.quote));
    const proposalId = await insertProposal({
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
    approved += 1;
    const expiresAt = new Date(now.getTime() + settings.signalExpiryHours * 3600_000).toISOString();
    const status = settings.publishMode === "auto" ? "VALIDATING" : "PENDING_APPROVAL";
    const signal = await createSignalFromProposal({
      proposalId,
      proposal: outcome.proposal,
      status,
      summary: `${summary}\n${commentary.text}`,
      commentarySource: commentary.model === "fallback" ? "template" : "ai",
      providerCode: bundle.quote.provider,
      dataTimestamp: bundle.quote.sourceTimestamp,
      expiresAt,
    });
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
      const published = await publishSignal(signal, options?.transport ?? null, { automatic: true });
      if (!published.published) blocked.push(`${signal.public_id}:${published.reason}`);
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
