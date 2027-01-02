import { sql } from "@/lib/db";
import { activeProviders } from "@/lib/ai/review/providers";
import { recordReview, reviewCandidate } from "@/lib/ai/review/review";
import { classifyOutcome, loadClosedSignalStats, type ClosedSignalStat } from "@/lib/signals/stats";

export type GroupScore = { signals: number; wins: number; losses: number; even: number; averageR: number | null; totalR: number | null };

export function scoreGroup(rows: ClosedSignalStat[]): GroupScore {
  let wins = 0;
  let losses = 0;
  let even = 0;
  const multiples: number[] = [];
  for (const row of rows) {
    const result = classifyOutcome(row.status, row.rMultiple);
    if (result === "win") wins += 1;
    else if (result === "loss") losses += 1;
    else if (result === "breakeven") even += 1;
    if (row.rMultiple !== null && result !== "ambiguous") multiples.push(row.rMultiple);
  }
  const total = multiples.reduce((sum, value) => sum + value, 0);
  return {
    signals: rows.length,
    wins,
    losses,
    even,
    averageR: multiples.length ? Math.round((total / multiples.length) * 100) / 100 : null,
    totalR: multiples.length ? Math.round(total * 100) / 100 : null,
  };
}

type ReviewRow = { status: string; signal: string | null; kind: string; held: string | null };

async function reviews(): Promise<ReviewRow[]> {
  return sql<ReviewRow>(
    `select status, evidence->>'signal' as signal, evidence->>'kind' as kind, evidence->>'heldBack' as held
     from ai_drafts where kind = 'signal_review' order by id asc`,
  );
}

export type ReviewResults = {
  live: { take: GroupScore; skip: GroupScore; none: GroupScore; heldBack: number; reviewed: number };
  replay: { take: GroupScore; skip: GroupScore; none: GroupScore; reviewed: number };
};

/** Closed signals, split by what the AI said about them. Each signal counts once per kind, with its latest review. */
export async function reviewResults(): Promise<ReviewResults> {
  const [rows, closed] = [await reviews(), await loadClosedSignalStats()];
  const byId = new Map(closed.map((row) => [row.publicId, row]));
  const split = (kind: string) => {
    const latest = new Map<string, string>();
    for (const row of rows) if (row.kind === kind && row.signal) latest.set(row.signal, row.status);
    const group = (status: string) => [...latest.entries()].filter(([, value]) => value === status).map(([id]) => byId.get(id)).filter((row): row is ClosedSignalStat => Boolean(row));
    return { take: scoreGroup(group("take")), skip: scoreGroup(group("skip")), none: scoreGroup(group("none")), reviewed: latest.size };
  };
  return {
    live: { ...split("live"), heldBack: rows.filter((row) => row.kind === "live" && row.held === "true").length },
    replay: split("replay"),
  };
}

type PastSignal = {
  public_id: string;
  symbol: string;
  strategy_code: string;
  direction: "LONG" | "SHORT";
  timeframe: string;
  entry: string;
  stop: string;
  tp1: string | null;
  tp2: string | null;
  tp3: string | null;
  reward_risk: string | null;
  analysis_summary: string | null;
  created_at: string;
};

/**
 * The past check: closed signals the bot made itself, reviewed as if they were new.
 * The model gets what the engine knew then (levels and readings), never the result, the date or the exit.
 * Headlines and the calendar of that moment were not stored, so the model works without them here.
 */
export async function reviewPastSignals(limit = 12, fetcher?: typeof fetch): Promise<{ done: number; left: number; errors: number }> {
  if (!activeProviders().length) return { done: 0, left: 0, errors: 0 };
  const past = await sql<PastSignal>(
    `select s.public_id, i.symbol, s.strategy_code, s.direction, s.timeframe, s.entry::text,
            coalesce(s.original_stop_loss, s.stop_loss)::text as stop, p.tp1::text, p.tp2::text, p.tp3::text,
            s.reward_risk::text, s.analysis_summary, s.created_at
     from signals s
     join instruments i on i.id = s.instrument_id
     join signal_proposals p on p.id = s.proposal_id
     where s.closed_at is not null and s.status in ('CLOSED','STOP_LOSS_HIT','TP3_HIT','BREAK_EVEN')
       and not exists (select 1 from ai_drafts d where d.kind = 'signal_review' and d.evidence->>'kind' = 'replay' and d.status <> 'none' and d.evidence->>'signal' = s.public_id)
     order by s.created_at desc`,
  );
  let errors = 0;
  const batch = past.slice(0, Math.max(1, Math.min(30, limit)));
  // Four at a time keeps free keys under their per-minute limits.
  for (let index = 0; index < batch.length; index += 4) {
    await Promise.all(batch.slice(index, index + 4).map(async (row) => {
      const entry = Number(row.entry);
      const outcome = await reviewCandidate({
        symbol: row.symbol,
        strategyCode: row.strategy_code,
        direction: row.direction,
        timeframe: row.timeframe,
        entry,
        stopLoss: Number(row.stop),
        tp1: Number(row.tp1 ?? entry),
        tp2: Number(row.tp2 ?? row.tp1 ?? entry),
        tp3: row.tp3 === null ? null : Number(row.tp3),
        rewardRisk: Number(row.reward_risk ?? 0),
        reasonCodes: [],
        evidence: (row.analysis_summary ?? "not stored").slice(0, 2500),
        madeAt: new Date(row.created_at),
      }, { mode: "shadow", fetcher });
      if (!outcome || outcome.combined.decision === "none") errors += 1;
      if (outcome) await recordReview({ outcome, kind: "replay", signalPublicId: row.public_id, symbol: row.symbol, strategyCode: row.strategy_code, direction: row.direction });
    }));
  }
  return { done: batch.length, left: past.length - batch.length, errors };
}
