import { BiquoteProvider } from "../src/lib/market/biquote";
import { formatBacktestReport, runBacktest } from "../src/lib/signals/backtest";
import type { Timeframe } from "../src/lib/config";

async function main() {
  const provider = new BiquoteProvider();
  const series: Partial<Record<Timeframe, Awaited<ReturnType<BiquoteProvider["getCandles"]>>>> = {};
  for (const timeframe of ["D1", "H4", "H1", "M15", "M5"] as Timeframe[]) {
    series[timeframe] = await provider.getCandles("XAUUSD", timeframe, 300);
  }
  const report = runBacktest({ provider: "biquote", series });
  console.log(formatBacktestReport(report));
  console.log(JSON.stringify({
    providerTimestamp: series.M15?.at(-1)?.sourceTimestamp ?? null,
    trades: report.trades,
    bars: report.bars,
  }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
