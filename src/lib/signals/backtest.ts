import { buildStrategyContext, runStrategies } from "@/lib/analysis/setups";
import type { Timeframe } from "@/lib/config";
import type { Candle } from "@/lib/market/types";
import { applyMonitorEvents, monitorCandle, type MonitoredSignal } from "@/lib/signals/lifecycle";
import { pipsFor, rMultipleFor } from "@/lib/signals/stats";
import { SIGNAL_SETTING_DEFAULTS, type SignalSettings } from "@/lib/signals/settings";

export type BacktestAssumptions = {
  spread: number;
  slippage: number;
  pipSize: number;
  warmupBars: number;
  outOfSampleFraction: number;
};

export type BacktestTrade = {
  strategyCode: string;
  direction: "LONG" | "SHORT";
  entryTime: string;
  exitTime: string | null;
  entry: number;
  exit: number | null;
  stopLoss: number;
  outcome: string;
  rMultiple: number | null;
  pips: number | null;
  sample: "in" | "out";
};

export type BacktestReport = {
  instrument: "XAUUSD";
  provider: string;
  candleFrom: string | null;
  candleTo: string | null;
  bars: number;
  assumptions: BacktestAssumptions;
  trades: number;
  wins: number;
  losses: number;
  ambiguous: number;
  expired: number;
  winRate: number | null;
  expectancyR: number | null;
  totalR: number | null;
  maxDrawdownR: number | null;
  inSample: { trades: number; totalR: number | null };
  outOfSample: { trades: number; totalR: number | null };
  limitations: string[];
  disclaimer: string;
  tradeLog: BacktestTrade[];
};

const DEFAULT_ASSUMPTIONS: BacktestAssumptions = {
  spread: 0.3,
  slippage: 0.1,
  pipSize: 0.1,
  warmupBars: 60,
  outOfSampleFraction: 0.3,
};

const MINUTES: Partial<Record<Timeframe, number>> = { M5: 5, M15: 15, H1: 60, H4: 240, D1: 1440 };

/** Only candles that were finished when the M15 candle at `openTime` closed. A running H1 candle would show the future. */
export function closedBy(candles: Candle[], timeframe: Timeframe, openTime: string): Candle[] {
  const end = Date.parse(openTime) + 15 * 60_000;
  return candles.filter((candle) => Date.parse(candle.openTime) + (MINUTES[timeframe] ?? 1) * 60_000 <= end);
}

function applyCosts(direction: "LONG" | "SHORT", price: number, assumptions: BacktestAssumptions, side: "entry" | "exit"): number {
  const cost = assumptions.spread / 2 + assumptions.slippage;
  if (side === "entry") return direction === "LONG" ? price + cost : price - cost;
  return direction === "LONG" ? price - cost : price + cost;
}

function maxDrawdown(rs: number[]): number | null {
  if (!rs.length) return null;
  let equity = 0;
  let peak = 0;
  let dd = 0;
  for (const value of rs) {
    equity += value;
    peak = Math.max(peak, equity);
    dd = Math.min(dd, equity - peak);
  }
  return Math.round(dd * 100) / 100;
}

export function runBacktest(input: {
  provider: string;
  series: Partial<Record<Timeframe, Candle[]>>;
  settings?: Partial<SignalSettings>;
  assumptions?: Partial<BacktestAssumptions>;
}): BacktestReport {
  const settings = { ...SIGNAL_SETTING_DEFAULTS, ...input.settings };
  const assumptions = { ...DEFAULT_ASSUMPTIONS, ...input.assumptions };
  const m15 = (input.series.M15 ?? []).filter((candle) => candle.complete);
  const splitIndex = Math.floor(m15.length * (1 - assumptions.outOfSampleFraction));
  const trades: BacktestTrade[] = [];
  let open: {
    signal: MonitoredSignal;
    strategyCode: string;
    entryTime: string;
    sample: "in" | "out";
    filledEntry: number;
  } | null = null;

  for (let i = assumptions.warmupBars; i < m15.length; i += 1) {
    const bar = m15[i];
    const history: Partial<Record<Timeframe, Candle[]>> = {
      M15: closedBy(input.series.M15 ?? [], "M15", bar.openTime),
      M5: closedBy(input.series.M5 ?? [], "M5", bar.openTime),
      H1: closedBy(input.series.H1 ?? [], "H1", bar.openTime),
      H4: closedBy(input.series.H4 ?? [], "H4", bar.openTime),
      D1: closedBy(input.series.D1 ?? [], "D1", bar.openTime),
    };

    if (open) {
      const events = monitorCandle(open.signal, bar, new Date(bar.openTime));
      open.signal = applyMonitorEvents(open.signal, events);
      const terminal = events.find((event) => ["STOP_LOSS_HIT", "CLOSED", "EXPIRED", "AMBIGUOUS", "BREAK_EVEN", "INVALIDATED"].includes(event.toStatus) && !event.key.startsWith("be-arm:"));
      if (terminal) {
        const exit = terminal.toStatus === "AMBIGUOUS" ? null : applyCosts(open.signal.direction, terminal.price, assumptions, "exit");
        trades.push({
          strategyCode: open.strategyCode,
          direction: open.signal.direction,
          entryTime: open.entryTime,
          exitTime: bar.openTime,
          entry: open.filledEntry,
          exit,
          stopLoss: open.signal.originalStopLoss ?? open.signal.stopLoss,
          outcome: terminal.toStatus,
          rMultiple: exit === null ? null : rMultipleFor(open.signal.direction, open.filledEntry, open.signal.originalStopLoss ?? open.signal.stopLoss, exit),
          pips: exit === null ? null : pipsFor(open.signal.direction, open.filledEntry, exit, assumptions.pipSize),
          sample: open.sample,
        });
        open = null;
      }
      continue;
    }

    const ctx = buildStrategyContext(history, settings, new Date(bar.openTime));
    const setup = runStrategies(ctx).find((outcome) => outcome.proposal)?.proposal;
    if (!setup) continue;
    const filled = applyCosts(setup.direction, setup.entry, assumptions, "entry");
    open = {
      strategyCode: setup.strategyCode,
      entryTime: bar.openTime,
      sample: i >= splitIndex ? "out" : "in",
      filledEntry: filled,
      signal: {
        direction: setup.direction,
        status: "PENDING_ENTRY",
        entry: filled,
        stopLoss: setup.stopLoss,
        originalStopLoss: setup.stopLoss,
        entryZoneLow: setup.entryZoneLow,
        entryZoneHigh: setup.entryZoneHigh,
        targets: [
          { index: 1, price: setup.tp1, hit: false },
          { index: 2, price: setup.tp2, hit: false },
          ...(setup.tp3 === null ? [] : [{ index: 3, price: setup.tp3, hit: false }]),
        ],
        breakEvenAfterTp1: settings.breakEvenAfterTp1,
      },
    };
  }

  const decided = trades.filter((trade) => trade.outcome !== "AMBIGUOUS" && trade.outcome !== "EXPIRED" && trade.rMultiple !== null);
  const wins = decided.filter((trade) => (trade.rMultiple ?? 0) > 0).length;
  const losses = decided.filter((trade) => (trade.rMultiple ?? 0) < 0).length;
  const rs = decided.map((trade) => trade.rMultiple as number);
  const inRs = decided.filter((trade) => trade.sample === "in").map((trade) => trade.rMultiple as number);
  const outRs = decided.filter((trade) => trade.sample === "out").map((trade) => trade.rMultiple as number);
  const sum = (values: number[]) => values.length ? Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100 : null;

  return {
    instrument: "XAUUSD",
    provider: input.provider,
    candleFrom: m15[0]?.openTime ?? null,
    candleTo: m15.at(-1)?.openTime ?? null,
    bars: m15.length,
    assumptions,
    trades: trades.length,
    wins,
    losses,
    ambiguous: trades.filter((trade) => trade.outcome === "AMBIGUOUS").length,
    expired: trades.filter((trade) => trade.outcome === "EXPIRED").length,
    winRate: wins + losses ? Math.round((wins / (wins + losses)) * 1000) / 10 : null,
    expectancyR: rs.length ? Math.round((rs.reduce((a, b) => a + b, 0) / rs.length) * 100) / 100 : null,
    totalR: sum(rs),
    maxDrawdownR: maxDrawdown(rs),
    inSample: { trades: inRs.length, totalR: sum(inRs) },
    outOfSample: { trades: outRs.length, totalR: sum(outRs) },
    limitations: [
      "Uses only candles available at each bar close. Unconfirmed swings are excluded.",
      "Fill model uses configured spread and slippage; it is not a broker statement.",
      "Provider history may be a rolling window and is not a complete gold tape.",
      "News blackout is not replayed unless calendar history is supplied.",
      "A positive or negative sample is not a forecast and is not a profitability claim.",
    ],
    disclaimer: "Historical simulation only. Past simulated outcomes do not establish future results or profitability.",
    tradeLog: trades,
  };
}

export function formatBacktestReport(report: BacktestReport): string {
  return [
    `XAUUSD backtest · ${report.provider}`,
    `Bars: ${report.bars} · ${report.candleFrom ?? "n/a"} → ${report.candleTo ?? "n/a"}`,
    `Assumptions: spread ${report.assumptions.spread}, slippage ${report.assumptions.slippage}, pip ${report.assumptions.pipSize}`,
    `Trades: ${report.trades} · wins ${report.wins} · losses ${report.losses} · ambiguous ${report.ambiguous} · expired ${report.expired}`,
    `Win rate: ${report.winRate === null ? "unavailable" : `${report.winRate}%`} (decided trades only)`,
    `Expectancy: ${report.expectancyR === null ? "unavailable" : `${report.expectancyR} R`}`,
    `Total R: ${report.totalR === null ? "unavailable" : report.totalR} · max drawdown: ${report.maxDrawdownR === null ? "unavailable" : `${report.maxDrawdownR} R`}`,
    `In-sample trades ${report.inSample.trades}, R ${report.inSample.totalR ?? "unavailable"}`,
    `Out-of-sample trades ${report.outOfSample.trades}, R ${report.outOfSample.totalR ?? "unavailable"}`,
    ...report.limitations.map((line) => `- ${line}`),
    report.disclaimer,
  ].join("\n");
}
