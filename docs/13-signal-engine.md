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
