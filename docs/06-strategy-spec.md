# Trading strategy specification

XAUUSD is the first instrument. Strategies are independent modules. A proposal records the strategy id, evidence, and rejection reasons. Conflicting strategies are not blended into one AI score.

Indicator defaults, all configurable: EMA 20/50/200, RSI 14, MACD 12/26/9, ADX 14, ATR 14, Bollinger 20/2.

Timeframes: D1 direction, H4 structure, H1 bias, M15 setup, M5 confirmation. M1 is unused unless a strategy enables it.

Swing points are confirmed only after the right-side candles have closed. Live analysis never uses an unconfirmed swing.

## 1. Trend continuation

- Required: H4 and H1 closed candles, EMA stack, ADX.
- Setup: H4 higher-high/higher-low or lower-high/lower-low, H1 close on the trend side of EMA 50.
- Confirmation: M15 pullback holds the EMA 20/50 area and M5 closes back in trend direction.
- Entry: confirmation close, or a configured zone around it.
- Stop: beyond the pullback swing plus an ATR buffer.
- Targets: 1R, 2R, and the next H1 structure level when that level is beyond 2R.
- No trade: ADX below threshold, stale data, spread above limit, or opposing H4 CHOCH.

## 2. Pullback entry

- Required: established H1 trend and a measured pullback.
- Setup: price retraces into a prior breakout area or EMA zone without an H1 structure break.
- Confirmation: M15 rejection candle and M5 higher low for longs, lower high for shorts.
- Invalidation: H1 close through the pullback origin.

## 3. Breakout and retest

- Required: a confirmed range or swing level on H1/M15.
- Setup: closed break beyond the level, then a retest that holds.
- Confirmation: M5 close back in the breakout direction.
- No trade: break on an incomplete candle, or retest that closes back inside the range.

## 4. Liquidity sweep and reversal

- Required: equal highs or equal lows, or a prior session extreme.
- Setup: wick through the liquidity level and close back inside.
- Confirmation: M5 CHOCH against the sweep direction.
- Stop: beyond the sweep extreme.
- No trade: sweep without a close back inside, or during a configured high-impact news blackout.

## 5. Range-bound setup

- Required: ADX below the trend threshold and a bounded H1 range.
- Setup: price at range edge with rejection.
- Targets: range midpoint and opposite edge, only if reward/risk clears the configured minimum.
- No trade: range width smaller than spread plus ATR noise, or a confirmed H1 break.

## AI boundary

The model may summarise stored evidence and draft commentary. Entry, stop, targets, reward/risk, and outcomes are calculated only from stored market data and strategy rules.

## Risk defaults

Owner-configurable. No universal gold stop distance is hard-coded as a trading rule. Publication also requires fresh data, valid level ordering, minimum reward/risk, duplicate checks, max concurrent signals, and the kill switch to be off.
