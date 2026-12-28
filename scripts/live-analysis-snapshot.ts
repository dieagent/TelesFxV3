import { loadMarketBundle } from "../src/lib/signals/engine";
import { buildStrategyContext, runStrategies } from "../src/lib/analysis/setups";
import { SIGNAL_SETTING_DEFAULTS } from "../src/lib/signals/settings";

async function main() {
  const bundle = await loadMarketBundle();
  console.log(JSON.stringify({
    provider: bundle.quote.provider,
    mid: bundle.quote.mid,
    sourceTimestamp: bundle.quote.sourceTimestamp,
    stale: bundle.stale,
    disagreement: bundle.disagreement,
    calendarAvailable: bundle.calendar !== null,
    calendarCount: bundle.calendar?.length ?? 0,
    candleCounts: Object.fromEntries(Object.entries(bundle.candles).map(([key, value]) => [key, value?.length ?? 0])),
    issues: bundle.candleIssues.slice(0, 8),
  }, null, 2));
  const ctx = buildStrategyContext(bundle.candles, SIGNAL_SETTING_DEFAULTS);
  for (const outcome of runStrategies(ctx)) {
    console.log(
      outcome.strategyCode,
      outcome.status,
      outcome.proposal
        ? `${outcome.proposal.direction} entry ${outcome.proposal.entry} sl ${outcome.proposal.stopLoss} rr ${outcome.proposal.rewardRisk}`
        : outcome.reasons.join(","),
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
