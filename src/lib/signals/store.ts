import { sql, sqlOne } from "@/lib/db";
import type { SetupProposal } from "@/lib/analysis/setups";
import type { ValidationResult } from "@/lib/risk/validate";
import type { SignalState } from "@/lib/signals/lifecycle";
import { assertTransition } from "@/lib/signals/machine";

export type SignalRow = {
  id: string;
  public_id: string;
  proposal_id: string | null;
  strategy_code: string;
  direction: "LONG" | "SHORT";
  timeframe: string;
  status: SignalState;
  entry: string;
  entry_zone_low: string | null;
  entry_zone_high: string | null;
  stop_loss: string;
  original_stop_loss: string | null;
  invalidation: string | null;
  reward_risk: string | null;
  analysis_summary: string | null;
  commentary_source: string | null;
  provider_code: string;
  data_timestamp: string;
  expires_at: string | null;
  published_at: string | null;
  closed_at: string | null;
  confidence: string | null;
  reason_codes: string[] | null;
  break_even_applied: boolean;
  last_monitored_open_time: string | null;
  outcome: string | null;
  exit_price: string | null;
  pips: string | null;
  r_multiple: string | null;
  symbol?: string;
  source_evidence?: Record<string, unknown> | null;
};

export type ProposalRow = {
  id: string;
  strategy_code: string;
  direction: "LONG" | "SHORT";
  timeframe: string | null;
  entry: string;
  stop_loss: string;
  tp1: string | null;
  tp2: string | null;
  tp3: string | null;
  reward_risk: string | null;
  validation_status: string;
  validation_reasons: string[];
  status: string;
  confidence: string | null;
  reason_codes: string[] | null;
  commentary: string | null;
  invalidation: string | null;
  entry_zone_low: string | null;
  entry_zone_high: string | null;
  provider_code: string | null;
  data_timestamp: string | null;
};

/** Every signal row carries the market it belongs to. */
export const SELECT_SIGNAL = "select signals.*, instruments.symbol from signals join instruments on instruments.id = signals.instrument_id";

async function instrumentId(symbol = "XAUUSD"): Promise<string> {
  const row = await sqlOne<{ id: string }>("select id from instruments where symbol = $1", [symbol]);
  if (!row) throw new Error("instrument missing");
  return row.id;
}

export async function nextPublicId(now = new Date()): Promise<string> {
  const day = now.toISOString().slice(0, 10).replaceAll("-", "");
  const prefix = `TFX-${day}-`;
  const row = await sqlOne<{ n: string }>(
    "select count(*)::text as n from signals where public_id like $1",
    [`${prefix}%`],
  );
  const seq = String(Number(row?.n ?? 0) + 1).padStart(4, "0");
  return `${prefix}${seq}`;
}

export async function insertAnalysisRun(input: {
  providerCode: string;
  status: string;
  evidence: unknown;
  dataCutoff: string | null;
  symbol?: string;
}): Promise<string> {
  const instrument = await instrumentId(input.symbol);
  const provider = await sqlOne<{ id: string }>("select id from market_data_providers where code = $1", [input.providerCode]);
  const row = await sqlOne<{ id: string }>(
    `insert into analysis_runs (instrument_id, provider_id, status, evidence, data_cutoff, finished_at)
     values ($1,$2,$3,$4::jsonb,$5, now()) returning id`,
    [instrument, provider?.id ?? null, input.status, JSON.stringify(input.evidence), input.dataCutoff],
  );
  if (!row) throw new Error("failed to store analysis run");
  return row.id;
}

export async function insertStrategyResult(analysisRunId: string, strategyCode: string, direction: string | null, status: string, evidence: unknown): Promise<void> {
  await sql(
    `insert into strategy_results (analysis_run_id, strategy_code, direction, status, evidence)
     values ($1,$2,$3,$4,$5::jsonb)`,
    [analysisRunId, strategyCode, direction, status, JSON.stringify(evidence)],
  );
}

export async function insertProposal(input: {
  analysisRunId: string;
  proposal: SetupProposal;
  validation: ValidationResult;
  commentary: string;
  commentarySource: string;
  providerCode: string;
  dataTimestamp: string;
  symbol?: string;
}): Promise<string> {
  const instrument = await instrumentId(input.symbol);
  const row = await sqlOne<{ id: string }>(
    `insert into signal_proposals (
        analysis_run_id, strategy_code, instrument_id, direction, entry, stop_loss, tp1, tp2, tp3,
        reward_risk, validation_status, validation_reasons, timeframe, entry_zone_low, entry_zone_high,
        invalidation, confidence, reason_codes, commentary, commentary_source, provider_code, data_timestamp, evidence, status
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17,$18::jsonb,$19,$20,$21,$22,$23::jsonb,'open')
     returning id`,
    [
      input.analysisRunId,
      input.proposal.strategyCode,
      instrument,
      input.proposal.direction,
      input.proposal.entry,
      input.proposal.stopLoss,
      input.proposal.tp1,
      input.proposal.tp2,
      input.proposal.tp3,
      input.validation.rewardRisk,
      input.validation.status,
      JSON.stringify(input.validation.reasons),
      input.proposal.timeframe,
      input.proposal.entryZoneLow,
      input.proposal.entryZoneHigh,
      input.proposal.invalidation,
      input.proposal.confidence,
      JSON.stringify(input.proposal.reasonCodes),
      input.commentary,
      input.commentarySource,
      input.providerCode,
      input.dataTimestamp,
      JSON.stringify(input.proposal.evidence),
    ],
  );
  if (!row) throw new Error("failed to store proposal");
  return row.id;
}

export async function createSignalFromProposal(input: {
  proposalId: string | null;
  proposal: SetupProposal;
  status: SignalState;
  summary: string;
  commentarySource: string;
  providerCode: string;
  dataTimestamp: string;
  expiresAt: string;
  symbol?: string;
}): Promise<SignalRow> {
  const instrument = await instrumentId(input.symbol);
  const publicId = await nextPublicId();
  const row = await sqlOne<SignalRow>(
    `insert into signals (
        public_id, proposal_id, instrument_id, strategy_code, direction, timeframe, status,
        entry, entry_zone_low, entry_zone_high, stop_loss, original_stop_loss, invalidation, reward_risk,
        analysis_summary, commentary_source, provider_code, data_timestamp, expires_at,
        confidence, reason_codes, source_evidence
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21::jsonb)
     returning *, (select symbol from instruments where id = instrument_id) as symbol`,
    [
      publicId,
      input.proposalId,
      instrument,
      input.proposal.strategyCode,
      input.proposal.direction,
      input.proposal.timeframe,
      input.status,
      input.proposal.entry,
      input.proposal.entryZoneLow,
      input.proposal.entryZoneHigh,
      input.proposal.stopLoss,
      input.proposal.invalidation,
      input.proposal.rewardRisk,
      input.summary,
      input.commentarySource,
      input.providerCode,
      input.dataTimestamp,
      input.expiresAt,
      input.proposal.confidence,
      JSON.stringify(input.proposal.reasonCodes),
      JSON.stringify(input.proposal.evidence),
    ],
  );
  if (!row) throw new Error("failed to create signal");
  const targets = [input.proposal.tp1, input.proposal.tp2, input.proposal.tp3];
  for (let i = 0; i < targets.length; i += 1) {
    if (targets[i] === null) continue;
    await sql("insert into signal_targets (signal_id, target_index, price) values ($1,$2,$3)", [row.id, i + 1, targets[i]]);
  }
  await appendSignalEvent(row.id, `created:${publicId}`, null, input.status, input.proposal.entry, {
    proposalId: input.proposalId,
    reasonCodes: input.proposal.reasonCodes,
  });
  return row;
}

export async function appendSignalEvent(
  signalId: string,
  eventKey: string,
  fromStatus: string | null,
  toStatus: string,
  price: number | null,
  evidence: unknown,
): Promise<boolean> {
  const inserted = await sql<{ id: string }>(
    `insert into signal_events (signal_id, event_key, from_status, to_status, price, evidence)
     values ($1,$2,$3,$4,$5,$6::jsonb)
     on conflict (signal_id, event_key) do nothing
     returning id`,
    [signalId, eventKey, fromStatus, toStatus, price, JSON.stringify(evidence ?? {})],
  );
  return inserted.length > 0;
}

export async function transitionSignal(
  signal: SignalRow,
  toStatus: SignalState,
  eventKey: string,
  price: number | null,
  evidence: unknown,
): Promise<boolean> {
  assertTransition(signal.status, toStatus);
  const wrote = await appendSignalEvent(signal.id, eventKey, signal.status, toStatus, price, evidence);
  if (!wrote) return false;
  const closed = ["CLOSED", "EXPIRED", "CANCELLED", "INVALIDATED", "STOP_LOSS_HIT", "BREAK_EVEN", "AMBIGUOUS"].includes(toStatus)
    && toStatus !== "BREAK_EVEN"
    ? true
    : toStatus === "BREAK_EVEN" && eventKey.startsWith("be:");
  await sql(
    `update signals set status = $2, closed_at = case when $3 then now() else closed_at end,
        published_at = case when $2 = 'PENDING_ENTRY' and published_at is null then now() else published_at end
     where id = $1`,
    [signal.id, toStatus, closed || toStatus === "CLOSED"],
  );
  signal.status = toStatus;
  return true;
}

export async function loadSignalByPublicId(publicId: string): Promise<SignalRow | null> {
  return sqlOne<SignalRow>(`${SELECT_SIGNAL} where public_id = $1`, [publicId]);
}

export async function loadSignalById(id: string): Promise<SignalRow | null> {
  return sqlOne<SignalRow>(`${SELECT_SIGNAL} where signals.id = $1`, [id]);
}

export async function loadOpenSignals(): Promise<SignalRow[]> {
  return sql<SignalRow>(
    `${SELECT_SIGNAL}
     where closed_at is null and (published_at is not null or expires_at is null or expires_at > now()) and status in ('DRAFT','VALIDATING','PENDING_APPROVAL','PENDING_ENTRY','ACTIVE','TP1_HIT','TP2_HIT','BREAK_EVEN')
     order by signals.id asc`,
  );
}

/** Whether this market already published a signal in the clock hour of the given moment. */
export async function publishedInHour(symbol: string, at: Date): Promise<boolean> {
  return Boolean(await sqlOne(
    "select signals.id from signals join instruments on instruments.id = signals.instrument_id where instruments.symbol = $1 and signals.published_at >= $2::timestamptz and signals.published_at < $2::timestamptz + interval '1 hour' limit 1",
    [symbol, new Date(Math.floor(at.getTime() / 3_600_000) * 3_600_000).toISOString()],
  ));
}

/** Whether a slow strategy already posted its setup of this daily candle, also when that signal is over. */
export async function postedForDay(symbol: string, strategyCode: string, day: string): Promise<boolean> {
  return Boolean(await sqlOne(
    "select signals.id from signals join instruments on instruments.id = signals.instrument_id where instruments.symbol = $1 and signals.strategy_code = $2 and signals.published_at is not null and signals.source_evidence->>'day' = $3 limit 1",
    [symbol, strategyCode, day],
  ));
}

export async function loadMonitorableSignals(): Promise<SignalRow[]> {
  return sql<SignalRow>(
    `${SELECT_SIGNAL}
     where closed_at is null and published_at is not null and status in ('PENDING_ENTRY','ACTIVE','TP1_HIT','TP2_HIT','BREAK_EVEN')
     order by signals.id asc`,
  );
}

export async function loadTargets(signalId: string): Promise<Array<{ index: number; price: number; hit: boolean }>> {
  const rows = await sql<{ target_index: number; price: string; hit_at: string | null }>(
    "select target_index, price::text as price, hit_at from signal_targets where signal_id = $1 order by target_index",
    [signalId],
  );
  return rows.map((row) => ({ index: row.target_index, price: Number(row.price), hit: Boolean(row.hit_at) }));
}

export async function markTargetHit(signalId: string, index: number): Promise<void> {
  await sql("update signal_targets set hit_at = now() where signal_id = $1 and target_index = $2 and hit_at is null", [signalId, index]);
}

export async function loadProposal(id: string): Promise<ProposalRow | null> {
  return sqlOne<ProposalRow>("select * from signal_proposals where id = $1", [id]);
}

export async function listPendingApprovals(): Promise<SignalRow[]> {
  return sql<SignalRow>(`${SELECT_SIGNAL} where status = 'PENDING_APPROVAL' order by signals.id desc limit 10`);
}

export async function updateSignalLevels(signalId: string, levels: {
  entry: number;
  stopLoss: number;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
}): Promise<void> {
  await sql(
    `update signals set entry = $2, stop_loss = $3, original_stop_loss = $3, entry_zone_low = $2, entry_zone_high = $2
     where id = $1`,
    [signalId, levels.entry, levels.stopLoss],
  );
  await sql("delete from signal_targets where signal_id = $1", [signalId]);
  const targets = [levels.tp1, levels.tp2, levels.tp3];
  for (let i = 0; i < targets.length; i += 1) {
    if (targets[i] === null) continue;
    await sql("insert into signal_targets (signal_id, target_index, price) values ($1,$2,$3)", [signalId, i + 1, targets[i]]);
  }
}

export async function saveChartArtifact(input: {
  signalId: string;
  timeframe: string;
  providerCode: string;
  candleFrom: string;
  candleTo: string;
  candleCount: number;
  sha256: string;
  symbol?: string;
}): Promise<void> {
  const instrument = await instrumentId(input.symbol);
  await sql(
    `insert into signal_chart_artifacts
      (signal_id, instrument_id, timeframe, provider_code, candle_from, candle_to, candle_count, sha256)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [input.signalId, instrument, input.timeframe, input.providerCode, input.candleFrom, input.candleTo, input.candleCount, input.sha256],
  );
}

export async function saveTelegramMessage(chatId: number, messageId: number, signalId: string, kind: string): Promise<void> {
  await sql(
    `insert into telegram_messages (chat_id, message_id, signal_id, kind)
     values ($1,$2,$3,$4) on conflict (chat_id, message_id) do nothing`,
    [chatId, messageId, signalId, kind],
  );
}

export async function loadSignalMessages(signalId: string): Promise<Array<{ chat_id: string; message_id: string; kind: string }>> {
  return sql("select chat_id::text, message_id::text, kind from telegram_messages where signal_id = $1", [signalId]);
}
