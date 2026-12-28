import { mkdirSync, writeFileSync } from "node:fs";
import { BiquoteProvider } from "../src/lib/market/biquote";
import { renderCandleChart } from "../src/lib/charts/render";

const provider = new BiquoteProvider();
const quote = await provider.getQuote("XAUUSD");
const candles = await provider.getCandles("XAUUSD", "M15", 80);
const png = await renderCandleChart({
  symbol: "XAUUSD",
  timeframe: "M15",
  provider: `${quote.provider}/${quote.sourceLabel}`,
  candles,
});
mkdirSync("/opt/cursor/artifacts", { recursive: true });
writeFileSync("/opt/cursor/artifacts/xauusd-m15-live-chart.png", png);
writeFileSync(
  "/opt/cursor/artifacts/live-quote.json",
  JSON.stringify(
    {
      mid: quote.mid,
      bid: quote.bid,
      ask: quote.ask,
      sourceTimestamp: quote.sourceTimestamp,
      provider: quote.provider,
      sourceLabel: quote.sourceLabel,
      candles: candles.length,
      lastCandle: candles.at(-1),
    },
    null,
    2,
  ),
);
console.log(`chart ${png.length} bytes mid ${quote.mid} candles ${candles.length} at ${quote.sourceTimestamp}`);
