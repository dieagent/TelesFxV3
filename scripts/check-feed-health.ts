import { BiquoteProvider } from "../src/lib/market/biquote";
import { SwissquoteQuoteProvider } from "../src/lib/market/swissquote";
import { CHART_TIMEFRAMES } from "../src/lib/market/aggregate";
import { goldMarketClock } from "../src/lib/market/hours";
import { classifyQuoteStatus, marketStatusLabel } from "../src/lib/market/status";
import { loadCandles, loadQuote } from "../src/lib/market/service";

type Check = { name: string; ok: boolean; detail: string };

async function main() {
  const now = new Date();
  const hours = goldMarketClock(now);
  const checks: Check[] = [];

  try {
    const quote = await new BiquoteProvider().getQuote("XAUUSD");
    const status = classifyQuoteStatus(quote, now);
    checks.push({
      name: "biquote",
      ok: Number.isFinite(quote.mid) && quote.mid > 1000,
      detail: `mid ${quote.mid.toFixed(2)} at ${quote.sourceTimestamp} · ${marketStatusLabel(status)}`,
    });
  } catch (error) {
    checks.push({ name: "biquote", ok: false, detail: error instanceof Error ? error.message : "error" });
  }

  try {
    const quote = await new SwissquoteQuoteProvider().getQuote();
    const status = classifyQuoteStatus(quote, now);
    checks.push({
      name: "swissquote",
      ok: Number.isFinite(quote.mid) && quote.mid > 1000,
      detail: `mid ${quote.mid.toFixed(2)} at ${quote.sourceTimestamp} · ${marketStatusLabel(status)}`,
    });
  } catch (error) {
    checks.push({ name: "swissquote", ok: false, detail: error instanceof Error ? error.message : "error" });
  }

  try {
    const loaded = await loadQuote();
    checks.push({
      name: "service",
      ok: loaded.status !== "delayed",
      detail: `${loaded.quote.provider} ${loaded.quote.mid.toFixed(2)} · ${loaded.statusLabel}`,
    });
  } catch (error) {
    checks.push({ name: "service", ok: false, detail: error instanceof Error ? error.message : "error" });
  }

  for (const timeframe of CHART_TIMEFRAMES) {
    try {
      const { candles } = await loadCandles(timeframe, 20);
      checks.push({
        name: `candles:${timeframe}`,
        ok: candles.length >= 2,
        detail: `${candles.length} bars, last ${candles.at(-1)?.openTime ?? "none"}`,
      });
    } catch (error) {
      checks.push({
        name: `candles:${timeframe}`,
        ok: false,
        detail: error instanceof Error ? error.message : "error",
      });
    }
  }

  const report = {
    checkedAt: now.toISOString(),
    marketOpen: !hours.closed,
    marketReason: hours.reason,
    checks,
  };
  console.log(JSON.stringify(report, null, 2));
  if (checks.some((check) => !check.ok)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
