import { sql, sqlOne } from "@/lib/db";
import { marketSpec, type MarketSpec } from "@/lib/market/instruments";
import { freshPrice, loadMarketStates, type MarketStates } from "@/lib/market/state";
import { readSetting, setSetting } from "@/lib/signals/settings";

/**
 * The money side of a signal, as if the owner had traded it: whole position opened at the entry,
 * closed at the recorded result. Calculated only. No order is placed on any account, and broker
 * commission, swap and slippage are not included.
 */
export type TradePlan = { lots: number; contract: number; spread: number | null };
export type TradeResult = TradePlan & { gross: number | null; cost: number | null; net: number | null; rate: number | null };

export const LOT_CHOICES = [0.01, 0.1, 0.5, 1, 2, 5];

export async function calculationLots(): Promise<number> {
  const value = Number(await readSetting<unknown>("calculation_lots"));
  return Number.isFinite(value) && value > 0 && value <= 100 ? value : 1;
}
export async function saveCalculationLots(lots: number, actor: number): Promise<void> {
  if (!LOT_CHOICES.includes(lots)) throw new Error("unknown lot size");
  await setSetting("calculation_lots", lots, actor);
}

export async function tradePlan(symbol: string, spread: number | null): Promise<TradePlan> {
  return { lots: await calculationLots(), contract: marketSpec(symbol).contract, spread };
}

/** US dollars for one unit of the currency this market pays in. Null when no rate is known. */
export function usdRate(market: MarketSpec, price: number, states: MarketStates): number | null {
  if (market.quote === "USD") return 1;
  const pair = `USD${market.quote}`;
  const value = market.symbol === pair ? price : freshPrice(states, pair) ?? states[pair]?.price ?? null;
  return value && value > 0 ? 1 / value : null;
}

const cents = (value: number) => Math.round(value * 100) / 100;

export function tradeResult(input: { market: MarketSpec; direction: "LONG" | "SHORT"; entry: number; exit: number; plan: TradePlan; rate: number | null }): TradeResult {
  const { plan, rate } = input;
  const units = plan.lots * plan.contract;
  const move = input.direction === "LONG" ? input.exit - input.entry : input.entry - input.exit;
  if (rate === null || ![units, move].every(Number.isFinite)) return { ...plan, gross: null, cost: null, net: null, rate: null };
  const gross = move * units * rate;
  const cost = (plan.spread ?? 0) * units * rate;
  return { ...plan, gross: cents(gross), cost: cents(cost), net: cents(gross - cost), rate };
}

export function readPlan(evidence: unknown, symbol: string): TradePlan {
  const plan = (evidence as { trade?: Partial<TradePlan> } | null)?.trade;
  const lots = Number(plan?.lots);
  const contract = Number(plan?.contract);
  return {
    lots: lots > 0 ? lots : 1,
    contract: contract > 0 ? contract : marketSpec(symbol).contract,
    spread: plan?.spread === null || plan?.spread === undefined || !Number.isFinite(Number(plan.spread)) ? null : Number(plan.spread),
  };
}

/** Runs once, when a signal gets its recorded result. The rate of that moment is kept with it. */
export async function recordTradeResult(signalId: string, direction: "LONG" | "SHORT", entry: number, exit: number): Promise<TradeResult | null> {
  const row = await sqlOne<{ symbol: string; source_evidence: unknown }>(
    "select i.symbol, s.source_evidence from signals s join instruments i on i.id = s.instrument_id where s.id = $1", [signalId]);
  if (!row) return null;
  const market = marketSpec(row.symbol);
  const result = tradeResult({ market, direction, entry, exit, plan: readPlan(row.source_evidence, row.symbol), rate: usdRate(market, exit, await loadMarketStates()) });
  await sql("update signals set source_evidence = coalesce(source_evidence, '{}'::jsonb) || jsonb_build_object('result', $2::jsonb) where id = $1", [signalId, JSON.stringify(result)]);
  return result;
}

export type LedgerRow = {
  publicId: string; symbol: string; strategyCode: string; direction: "LONG" | "SHORT"; status: string; outcome: string | null;
  entry: number; exit: number | null; pips: number | null; rMultiple: number | null; closedAt: string | null; createdAt: string; result: TradeResult | null;
};

/** Signals that were really posted. `chatId` keeps only the full signals of that channel, not VIP previews. */
export async function loadLedger(options: { chatId?: number; open?: boolean; limit?: number; offset?: number; since?: string } = {}): Promise<LedgerRow[]> {
  const rows = await sql<{
    public_id: string; symbol: string; strategy_code: string | null; direction: "LONG" | "SHORT"; status: string; outcome: string | null; entry: string;
    exit_price: string | null; pips: string | null; r_multiple: string | null; closed_at: string | Date | null; created_at: string | Date; source_evidence: unknown;
  }>(
    `select s.public_id, i.symbol, s.strategy_code, s.direction, s.status, s.outcome, s.entry::text, s.exit_price::text, s.pips::text, s.r_multiple::text, s.closed_at, s.created_at, s.source_evidence
     from signals s join instruments i on i.id = s.instrument_id
     where s.published_at is not null and (s.closed_at is null) = $1
       and ($1 or s.status in ('CLOSED','STOP_LOSS_HIT','TP3_HIT','BREAK_EVEN','AMBIGUOUS'))
       and ($2::bigint is null or exists (select 1 from telegram_messages m where m.signal_id = s.id and m.chat_id = $2::bigint and m.kind = 'signal'))
       and ($3::timestamptz is null or s.closed_at >= $3::timestamptz)
     order by coalesce(s.closed_at, s.published_at) desc, s.id desc limit $4 offset $5`,
    [options.open === true, options.chatId ?? null, options.since ?? null, options.limit ?? 5000, options.offset ?? 0],
  );
  const value = (text: string | null) => (text === null ? null : Number(text));
  return rows.map((row) => {
    const entry = Number(row.entry);
    const exit = value(row.exit_price);
    const market = marketSpec(row.symbol);
    const stored = (row.source_evidence as { result?: TradeResult } | null)?.result ?? null;
    return {
      publicId: row.public_id, symbol: row.symbol, strategyCode: row.strategy_code ?? "", direction: row.direction, status: row.status, outcome: row.outcome,
      entry, exit, pips: value(row.pips), rMultiple: value(row.r_multiple),
      closedAt: row.closed_at ? new Date(row.closed_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
      result: stored ?? (exit === null || market.quote !== "USD" ? null : tradeResult({ market, direction: row.direction, entry, exit, plan: readPlan(row.source_evidence, row.symbol), rate: 1 })),
    };
  });
}

export function sumNet(rows: LedgerRow[]): number {
  return cents(rows.reduce((sum, row) => sum + (row.status === "AMBIGUOUS" ? 0 : row.result?.net ?? 0), 0));
}
export function money(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "no rate";
  return `${value < 0 ? "-" : value > 0 ? "+" : ""}$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
