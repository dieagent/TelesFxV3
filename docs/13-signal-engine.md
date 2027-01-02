# Signal engine

Publication stays off until the owner enables it. The engine can still analyse, store proposals, and ask for approval.

## Pipeline

1. `/api/jobs/tick` stores M5–D1 candles from the configured market-data adapter.
2. Multi-timeframe analysis reads D1, H4, H1, M15, and M5 closed candles.
3. Five strategy modules run independently: trend continuation, pullback, breakout-retest, liquidity sweep, range.
4. Each setup records entry zone, stop, TP1–TP3, reward/risk, confidence, invalidation, and reason codes.
5. The publication gate checks freshness, ATR bounds, spread, reward/risk, duplicates, opposite-direction conflicts, kill switch, and high-impact news blackout. Weekend gold halts are treated as expected gaps. Other missing bars stay review issues.
6. Manual mode stores `PENDING_APPROVAL` and sends owner approve/reject buttons. Auto mode publishes only when `publication_enabled` is true.
7. The monitor walks stored M15 candles after the last processed bar and writes immutable `signal_events`.
8. Closed decided signals feed win rate, pips, and R multiples. Ambiguous and break-even outcomes stay out of the win-rate denominator.

AI commentary is optional. Numbers always come from the stored signal row.

## Owner controls

- Publish mode: `manual` (default) or `auto` in `system_settings.signal_publish_mode`
- Publication: `publication_enabled` remains false by default
- Kill switch blocks new publication and leaves monitoring intact
- `/signaledit TFX-YYYYMMDD-0001 entry … sl … tp1 …` edits a pending signal

## Monitor cadence

Vercel Hobby schedules may run at most every 15 minutes. The tick route is `/api/jobs/tick` and walks every newly stored candle since the last cursor, so a 15-minute gap does not skip M15 bars that were stored.

Tighter options, if the owner wants them:

- Vercel Pro cron at 1-minute intervals against the same route
- Supabase `pg_cron` calling the public tick URL with `CRON_SECRET`
- An external scheduler hitting `POST /api/jobs/tick`

Do not run monitoring inside a Telegram callback.

## Ambiguous candles

If one candle covers both stop and target, and tick order is unknown, the status becomes `AMBIGUOUS`. The monitor does not pick the favourable result.

## Events

`src/lib/events.ts` writes `desk_events` and notifies in-process listeners. The owner log group can mirror those rows.

## Backtest

`npx tsx scripts/backtest-xauusd.ts` fetches provider candles and prints an honest report. Fixture tests cover the same harness. Results are historical simulations, not a profitability claim.

## Defaults that need an owner decision

- Gold pip size defaults to `0.1`
- News blackout defaults to 30 minutes before and 15 minutes after a high-impact event
- ATR publication bounds default to 0.4–80
- Break-even after TP1 is on
- Signal expiry defaults to 24 hours

## Signal quality limits (31 December 2026)

A replay of the five strategies on real prices (2023 to 2026, all 15 markets) gave about 19% wins and a loss of about a quarter of the risk per signal. The largest single cause was stops inside the spread or inside normal hourly movement, plus several signals on the same move. The gate now refuses a signal when:

- the spread takes more than 15% of the stop distance (`max_spread_share`)
- the stop is closer than 1 x ATR on H1 (`min_stop_atr`)
- the market already has an open signal (`max_signals_per_market`)
- the market already sent a signal in this clock hour

In the same replay this cut the loss per signal to about 0.07 of the risk. It is still below break-even: these limits remove bad signals, they do not create an advantage. Each strategy can be switched off in /panel, Markets, Signal rule (`strategies_off`).

The monitor also counts a stop that the price jumped over, at the opening price. Known limit: a stop touched and left again in the first minutes after posting, before the first full M15 candle, is not seen.

/panel, Markets, Accuracy, Old and new rules compares the bot's own signals made before and after these limits went live (`NEW_RULES_SINCE`), by the time a signal was made, not when it ended.

## Daily strategies (branch of 31 December 2026)

`src/lib/analysis/swing.ts` adds two slow strategies on daily candles. They were picked on prices up to 2022 and then checked on 2023 to 2026 and on other markets. "R" is the first risk; spread and overnight cost are paid.

| Strategy | Markets | Rule | Stop / final target / time limit | Past result |
|---|---|---|---|---|
| `index_dip` | NAS100, US500, US30 | buy after three lower daily closes | 3 / 1 daily ATR, 8 trading days | 557 signals since 2012: 74.5% wins, +0.06R. 2023 to 2026: 73.1%, +0.08R. Nine other indices: +0.02R |

**Exit on strength (NAS100, US500; 2 Jan 2027).** Same entry and 3 ATR stop. Half closes at +0.5 ATR, TP2 moves to +2 ATR, and the rest closes at the next price after the first daily close above the day before's high (result post "Closed on strength"), or after 8 trading days. US30 keeps the old exits. Tested with spread and overnight cost, picked on 2012-2022 and checked on 2023-24, then opened once on 2025 to Nov 2026 (NAS100, 24 signals): live-like old exits +0.04R, new exits +0.07 to +0.08R; 2012-2026 +0.085R vs +0.056R, deepest run of losses 3.1R vs 4.0R. Not proven: 24 recent signals, below the 95th percentile of random entries. Past results do not promise future ones.
| `crypto_breakout` | BTCUSD, ETHUSD | daily close outside the previous 100 days, on the right side of EMA100 | 2 / 6 daily ATR, 30 days | 85 signals since September 2019: 50% wins, +0.43R. Fourteen other coins: 36.5%, +0.14R |

The time limit of the breakout was picked among seven exits, so the result on the other coins is the more careful estimate. Random buys with the same exits made +0.02R (indices) and +0.15R (BTC and ETH). Past results are not a promise.

The stop does not move to entry after TP1: that lowered the breakout result. Both have their own place in a market next to the fast strategies, post at most once per daily candle, and only in the first six trading hours after the daily close. A fast signal against an open daily signal is refused. Each one has its switch in /panel, Markets, Signal rule.

## Gold daily slot (branch gold-daily-strategies)

`gold_daily` ("Gold daily", XAUUSD only) is a third daily strategy with no rule yet. `evaluateGoldDaily(input, rule)` in `src/lib/analysis/swing.ts` runs whatever `GOLD_DAILY_RULE` says, with the same entry window, drift check, fixed stop and time limit as the other two. The plugged-in rule is `GOLD_DAILY_PLACEHOLDER`, which never fires, so nothing changes until a tested rule replaces it.

A rule is `{ entry(view) => "LONG" | "SHORT" | null, stop, targets: [tp1, tp2, tp3 | null], days, reason, minDays? }`. `view` holds the closed trading days, oldest first (`closes`, `highs`, `lows`, `daily`). Distances are daily ATR(20); `days` counts trading days after the daily close. A rule that throws, or has a stop of 0 or targets out of order, gives no_trade.

It starts off: `STRATEGIES_OFF_BY_DEFAULT` in `src/lib/signals/settings.ts`. Turning it on in /panel, Markets, Signal rule stores it in the `strategies_on` setting (no migration: `system_settings` is key/value). While the placeholder is in, the panel says "no tested rule yet" and the private BTC and ETH report does not count it. Offline check: `node --experimental-strip-types scripts/gold-daily-check.ts`.

## Private BTC and ETH check

`src/notifications/owner-check.ts` runs at the end of every tick and writes only to the owner's private chat, never to a channel. It sends one status report (signals on or off, strategies, market lists, feed, last signal, most common reason for a held setup). After that it only writes when the BTCUSD or ETHUSD feed is bad for 30 minutes, and once more when it has been fine for 15. It can't tell the owner when the whole tick stops being called.

### Gold daily rule (round 3, 2 Jan 2027)
`GOLD_PRE_HOLIDAY`: buy gold at the daily close two weekdays before a US market holiday; stop 2 x ATR20, TP1 1.5 / TP2 3 x ATR20, closes after 2 trading days (25 Dec, 1 Jan and Good Friday not counted). Past prices after spread: 2003-22 +0.10R on 179 signals (t 3.5), 2023-24 +0.19R on 18, sealed 2025-Nov 2026 +0.12R on 15; random buys with the same exits +0.01 / +0.06 / +0.06. About 9 signals a year. Off by default (`STRATEGIES_OFF_BY_DEFAULT`). Three other gold ideas (inside-day breakout, EMA20 pullback in uptrend, 20-day breakout with EURUSD filter) passed the first checks but lost to random buys on 2025-26 and are not used.
