/**
 * Offline check of the gold daily slot. No database, no network, no packages:
 *   node --experimental-strip-types scripts/gold-daily-check.ts
 * swing.ts has only type imports, so Node can load it straight from the source file.
 */
import type { Candle } from "@/lib/market/types";
import type { GoldDailyRule } from "@/lib/analysis/swing";

const swing: typeof import("@/lib/analysis/swing") = await import(new URL("../src/lib/analysis/swing.ts", import.meta.url).href);
const { dailyAtr, evaluateGoldDaily, runSwingStrategies, GOLD_DAILY_READY, SWING_STRATEGIES, hasSwingStrategy, isSwing } = swing;

const DAY = 86_400_000;
let failed = 0;
function check(name: string, ok: boolean, detail: unknown = ""): void {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` -> ${JSON.stringify(detail)}`}`);
}
const near = (a: number, b: number, tolerance = 0.01) => Math.abs(a - b) <= tolerance;

const make = (at: number, close: number, timeframe: Candle["timeframe"], range = 10, complete = true) =>
  ({ provider: "t", symbol: "XAUUSD", timeframe, openTime: new Date(at).toISOString(), open: close, high: close + range / 2, low: close - range / 2, close, volume: 0, tickVolume: 0, complete, sourceTimestamp: "", receivedAt: "" }) as Candle;

/** Weekday daily candles ending on `last`. */
function days(closes: number[], last: string): Candle[] {
  const rows: Candle[] = [];
  let at = Date.parse(last);
  for (const close of [...closes].reverse()) {
    while ([0, 6].includes(new Date(at).getUTCDay())) at -= DAY;
    rows.unshift(make(at, close, "D1"));
    at -= DAY;
  }
  return rows;
}
const m5 = (from: string, count: number, close: number) => Array.from({ length: count }, (_, i) => make(Date.parse(from) + i * 300_000, close, "M5", 1));

// 100 calm days around 2650, last closed day Wednesday 4 March 2026, market open again at 00:00 UTC Thursday.
const closes = Array.from({ length: 100 }, (_, i) => 2650 + (i % 2));
const input = { symbol: "XAUUSD", digits: 2, daily: days(closes, "2026-03-04T00:00:00Z"), m5: m5("2026-03-05T00:00:00Z", 3, 2651) };
const atr = dailyAtr(input.daily.filter((c) => c.complete))!;

check("gold_daily is a swing strategy", SWING_STRATEGIES.includes("gold_daily") && isSwing("gold_daily"));
check("XAUUSD keeps daily candles", hasSwingStrategy("XAUUSD"));
check("tested pre-holiday rule is plugged in (ready)", GOLD_DAILY_READY === true);

// Wednesday 23 Dec 2026 is two weekdays before Christmas: the rule buys.
const xmas = { ...input, daily: days(closes, "2026-12-23T00:00:00Z"), m5: m5("2026-12-24T00:00:00Z", 3, 2651) };
const hit = evaluateGoldDaily(xmas);
const xatr = dailyAtr(xmas.daily)!;
check("pre-holiday day gives a LONG setup", hit.status === "setup" && hit.proposal?.direction === "LONG", hit);
check("pre-holiday stop is 2 ATR, TP2 is 3 ATR", !!hit.proposal && near(hit.proposal.entry - hit.proposal.stopLoss, 2 * xatr) && near(hit.proposal.tp2 - hit.proposal.entry, 3 * xatr), hit.proposal);
check("pre-holiday closes after 2 trading days, skipping Christmas", String(hit.proposal?.evidence.closeAfter).startsWith("2026-12-29"), hit.proposal?.evidence);
const mlk = evaluateGoldDaily({ ...input, daily: days(closes, "2027-01-14T00:00:00Z"), m5: m5("2027-01-15T00:00:00Z", 3, 2651) });
check("MLK: signal on Thu 14 Jan 2027, closes after Fri and Mon", mlk.status === "setup" && String(mlk.proposal?.evidence.closeAfter).startsWith("2027-01-19"), mlk.proposal?.evidence);
const placeholder = evaluateGoldDaily(input);
check("placeholder returns no_trade", placeholder.status === "no_trade" && placeholder.proposal === null, placeholder);
check("placeholder reason is no_gold_setup", placeholder.reasons[0] === "no_gold_setup", placeholder.reasons);
const all = runSwingStrategies(input);
check("runSwingStrategies on XAUUSD gives only gold_daily, no setup", all.length === 1 && all[0].strategyCode === "gold_daily" && all[0].status === "no_trade", all);
check("other markets do not get gold_daily", runSwingStrategies({ ...input, symbol: "NAS100" }).every((o) => o.strategyCode !== "gold_daily"));

let seen: { closes: number; highs: number; lows: number; daily: number } | null = null;
const testLong: GoldDailyRule = {
  entry: (view) => { seen = { closes: view.closes.length, highs: view.highs.length, lows: view.lows.length, daily: view.daily.length }; return view.closes.at(-1)! >= view.closes.at(-2)! ? "LONG" : "SHORT"; },
  stop: 1.5, targets: [1, 2, 3], days: 5, reason: "TEST_RULE",
};
const long = evaluateGoldDaily(input, testLong);
const p = long.proposal!;
check("test rule returns a setup", long.status === "setup" && !!p, long);
check("rule sees 100 closed days in every array", JSON.stringify(seen) === JSON.stringify({ closes: 100, highs: 100, lows: 100, daily: 100 }), seen);
check("LONG, D1, entry = last M5 close", p.direction === "LONG" && p.timeframe === "D1" && p.entry === 2651, p);
check("stop = entry - 1.5 ATR", near(p.stopLoss, 2651 - 1.5 * atr), { stop: p.stopLoss, want: 2651 - 1.5 * atr });
check("TP1/TP2/TP3 = entry + 1/2/3 ATR", near(p.tp1, 2651 + atr) && near(p.tp2, 2651 + 2 * atr) && near(p.tp3!, 2651 + 3 * atr), p);
check("reward/risk = 3 / 1.5 = 2", p.rewardRisk === 2, p.rewardRisk);
// Wednesday's candle closes Thursday 00:00; five trading days later is Thursday 12 March, 00:00 UTC.
check("closeAfter = 5 trading days after the daily close", p.evidence.closeAfter === "2026-03-12T00:00:00.000Z" && p.evidence.keepStop === true, p.evidence);
check("reason and invalidation come from the rule", p.reasonCodes[0] === "TEST_RULE" && p.invalidation === "Closes by itself after 5 trading days", p);

const short = evaluateGoldDaily({ ...input, daily: days([...closes.slice(0, 99), 2640], "2026-03-04T00:00:00Z"), m5: m5("2026-03-05T00:00:00Z", 3, 2641) },
  { ...testLong, targets: [1, 2, null] });
const s = short.proposal!;
check("SHORT mirrors stop/targets, no TP3", short.status === "setup" && s.direction === "SHORT" && s.stopLoss > s.entry && s.tp1 < s.entry && s.tp2 < s.tp1 && s.tp3 === null && s.rewardRisk === Math.round((2 / 1.5) * 100) / 100, s);

check("missing data below 60 days", evaluateGoldDaily({ ...input, daily: input.daily.slice(-40) }, testLong).reasons[0] === "missing_daily_data");
check("minDays is respected", evaluateGoldDaily(input, { ...testLong, minDays: 150 }).reasons[0] === "missing_daily_data");
check("bad rule numbers are refused", evaluateGoldDaily(input, { ...testLong, stop: 0 }).reasons[0] === "rule_not_valid");
check("a rule that throws is a no_trade", evaluateGoldDaily(input, { ...testLong, entry: () => { throw new Error("x"); } }).reasons[0] === "rule_failed");
check("waits for the market to open", evaluateGoldDaily({ ...input, m5: m5("2026-03-04T23:00:00Z", 6, 2651) }, testLong).reasons[0] === "waiting_for_market_open");
check("too late after 72 M5 candles", evaluateGoldDaily({ ...input, m5: m5("2026-03-05T00:00:00Z", 73, 2651) }, testLong).reasons[0] === "daily_setup_too_old");
check("price moved away by > 0.5 ATR", evaluateGoldDaily({ ...input, m5: m5("2026-03-05T00:00:00Z", 3, 2651 + atr) }, testLong).reasons[0] === "price_moved_away");
check("ignores an open daily candle", evaluateGoldDaily({ ...input, daily: [...input.daily, make(Date.parse("2026-03-05T00:00:00Z"), 9999, "D1", 10, false)] }, testLong).proposal?.direction === "LONG");

console.log(failed ? `\n${failed} check(s) failed` : "\nAll gold daily checks passed");
process.exit(failed ? 1 : 0);
