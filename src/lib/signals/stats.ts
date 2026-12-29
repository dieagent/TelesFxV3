import { sql } from "@/lib/db";
import { loadSignalSettings } from "@/lib/signals/settings";

export type ClosedSignalStat = {
  publicId: string;
  strategyCode: string;
  direction: "LONG" | "SHORT";
  status: string;
  outcome: string | null;
  entry: number;
  exitPrice: number | null;
  pips: number | null;
  rMultiple: number | null;
  closedAt: string | null;
};

export type VerifiedStats = {
  decided: number;
  wins: number;
  losses: number;
  breakevens: number;
  ambiguous: number;
  winRate: number | null;
  winRateDefinition: string;
  totalPips: number | null;
  totalR: number | null;
  averageR: number | null;
  byStrategy: Array<{ strategyCode: string; decided: number; wins: number; totalR: number | null }>;
};

const DECIDED = new Set(["CLOSED", "STOP_LOSS_HIT", "TP3_HIT", "BREAK_EVEN"]);

export function pipsFor(direction: "LONG" | "SHORT", entry: number, exit: number, pipSize: number): number {
  const move = direction === "LONG" ? exit - entry : entry - exit;
  return Math.round((move / pipSize) * 10) / 10;
}

export function rMultipleFor(direction: "LONG" | "SHORT", entry: number, stop: number, exit: number): number | null {
  const risk = Math.abs(entry - stop);
  if (risk === 0) return null;
  const move = direction === "LONG" ? exit - entry : entry - exit;
  return Math.round((move / risk) * 100) / 100;
}

export function classifyOutcome(status: string, rMultiple: number | null): "win" | "loss" | "breakeven" | "ambiguous" | "open" {
  if (status === "AMBIGUOUS") return "ambiguous";
  if (status === "BREAK_EVEN") return "breakeven";
  if (status === "STOP_LOSS_HIT") return "loss";
  if (status === "TP3_HIT" || status === "CLOSED") {
    if (rMultiple !== null && rMultiple > 0) return "win";
    if (rMultiple !== null && rMultiple < 0) return "loss";
    return "breakeven";
  }
  return "open";
}

export function summarizeClosedSignals(rows: ClosedSignalStat[]): VerifiedStats {
  const decidedRows = rows.filter((row) => DECIDED.has(row.status) && row.status !== "BREAK_EVEN");
  const wins = decidedRows.filter((row) => classifyOutcome(row.status, row.rMultiple) === "win").length;
  const losses = decidedRows.filter((row) => classifyOutcome(row.status, row.rMultiple) === "loss").length;
  const decided = wins + losses;
  const pips = rows.filter((row) => row.pips !== null && DECIDED.has(row.status)).map((row) => row.pips as number);
  const multiples = decidedRows.filter((row) => row.rMultiple !== null).map((row) => row.rMultiple as number);
  const byStrategyMap = new Map<string, { decided: number; wins: number; totalR: number }>();
  for (const row of decidedRows) {
    const current = byStrategyMap.get(row.strategyCode) ?? { decided: 0, wins: 0, totalR: 0 };
    current.decided += 1;
    if (classifyOutcome(row.status, row.rMultiple) === "win") current.wins += 1;
    current.totalR += row.rMultiple ?? 0;
    byStrategyMap.set(row.strategyCode, current);
  }
  return {
    decided,
    wins,
    losses,
    breakevens: rows.filter((row) => row.status === "BREAK_EVEN").length,
    ambiguous: rows.filter((row) => row.status === "AMBIGUOUS").length,
    winRate: decided ? Math.round((wins / decided) * 1000) / 10 : null,
    winRateDefinition: "Wins divided by decided closed signals (win or loss). Break-even and ambiguous outcomes are excluded from the denominator.",
    totalPips: pips.length ? Math.round(pips.reduce((sum, value) => sum + value, 0) * 10) / 10 : null,
    totalR: multiples.length ? Math.round(multiples.reduce((sum, value) => sum + value, 0) * 100) / 100 : null,
    averageR: multiples.length ? Math.round((multiples.reduce((sum, value) => sum + value, 0) / multiples.length) * 100) / 100 : null,
    byStrategy: [...byStrategyMap.entries()].map(([strategyCode, value]) => ({
      strategyCode,
      decided: value.decided,
      wins: value.wins,
      totalR: value.decided ? Math.round(value.totalR * 100) / 100 : null,
    })),
  };
}

export async function loadClosedSignalStats(sinceIso?: string): Promise<ClosedSignalStat[]> {
  const rows = await sql<{
    public_id: string;
    strategy_code: string;
    direction: "LONG" | "SHORT";
    status: string;
    outcome: string | null;
    entry: string;
    exit_price: string | null;
    pips: string | null;
    r_multiple: string | null;
    closed_at: string | null;
    stop_loss: string;
    original_stop_loss: string | null;
  }>(
    `select public_id, strategy_code, direction, status, outcome, entry::text, exit_price::text, pips::text,
            r_multiple::text, closed_at, stop_loss::text, original_stop_loss::text
     from signals
     where closed_at is not null and status in ('CLOSED','STOP_LOSS_HIT','TP3_HIT','BREAK_EVEN','AMBIGUOUS')
       and ($1::timestamptz is null or closed_at >= $1::timestamptz)
     order by closed_at asc nulls last, id asc`,
    [sinceIso ?? null],
  );
  const settings = await loadSignalSettings();
  return rows.map((row) => {
    const entry = Number(row.entry);
    const exit = row.exit_price === null ? null : Number(row.exit_price);
    const stop = Number(row.original_stop_loss ?? row.stop_loss);
    return {
      publicId: row.public_id,
      strategyCode: row.strategy_code,
      direction: row.direction,
      status: row.status,
      outcome: row.outcome,
      entry,
      exitPrice: exit,
      pips: row.pips !== null ? Number(row.pips) : exit === null ? null : pipsFor(row.direction, entry, exit, settings.pipSize),
      rMultiple: row.r_multiple !== null ? Number(row.r_multiple) : exit === null ? null : rMultipleFor(row.direction, entry, stop, exit),
      closedAt: row.closed_at,
    };
  });
}

export async function verifiedStats(sinceIso?: string): Promise<VerifiedStats> {
  return summarizeClosedSignals(await loadClosedSignalStats(sinceIso));
}

export async function persistClosedMetrics(signalId: string, direction: "LONG" | "SHORT", entry: number, stop: number, exit: number, status: string): Promise<void> {
  const settings = await loadSignalSettings();
  const pips = pipsFor(direction, entry, exit, settings.pipSize);
  const rMultiple = rMultipleFor(direction, entry, stop, exit);
  const outcome = classifyOutcome(status, rMultiple);
  await sql(
    `update signals set exit_price = $2, pips = $3, r_multiple = $4, outcome = $5, closed_at = coalesce(closed_at, now())
     where id = $1`,
    [signalId, exit, pips, rMultiple, outcome],
  );
}
