# Signal lifecycle

Each signal has a public id such as `TFX-YYYYMMDD-####` and an immutable event log.

## States

`DRAFT` → `VALIDATING` → `PENDING_APPROVAL` → `PENDING_ENTRY` → `ACTIVE` → `TP1_HIT` → `TP2_HIT` → `TP3_HIT` → `CLOSED`

Manual owner mode inserts `PENDING_APPROVAL` before publication. Auto mode still requires `publication_enabled` and a passing gate.

Terminal or alternate states: `STOP_LOSS_HIT`, `BREAK_EVEN`, `EXPIRED`, `CANCELLED`, `INVALIDATED`.

Only the state that matches the observed event is stored.

## Monitoring rules

- Pending entry activates when the configured price source trades through the entry zone.
- Long targets hit when bid/high reaches the target. Short targets hit when ask/low reaches the target. The exact side is stored on the signal.
- Partial targets are independent events. A later target does not erase an earlier one.
- Break-even is applied only when the configured rule is met, usually after TP1, and only if the owner enabled it.
- Expiry uses the signal's stored expiry timestamp.
- Telegram posts are edited when a message id is stored and the edit succeeds.
- Duplicate TP/SL notices are prevented by a unique event key.

## Ambiguous candles

If a single candle's range covers both the stop and a target, and tick order is unavailable, the outcome is `AMBIGUOUS`. The monitor does not choose the favourable result. The owner reviews it. The public post says the outcome is under review.

Gaps through both levels are also ambiguous unless a quote sequence stored during the gap establishes order.

## Restart recovery

On each job tick the monitor loads non-terminal signals, replays candles with `open_time` after the last processed candle, and writes only new events. Reprocessing the same candle is a no-op.

## Publication gate

A signal is published only when validation returns `APPROVED`, the kill switch is off, required chart artifacts exist, and the destination chat is configured. `REJECTED` and `NEEDS_REVIEW` are never published silently.
