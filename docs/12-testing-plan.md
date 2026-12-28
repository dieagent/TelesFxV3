# Testing plan

Tests use fixtures for deterministic cases and live provider calls only when the network check is explicitly enabled. A passing UI render is not treated as proof of a live feed.

## Market data

- Stale quote rejection
- Missing and duplicate candles
- Symbol alias mapping
- Provider outage fallback
- UTC normalisation
- Abnormal spread
- Cross-provider disagreement

## Analysis and risk

- Long and short level ordering
- Invalid reward/risk
- Stale-data rejection
- Duplicate and max-concurrent rejection
- Kill switch
- Confirmed swings only

## Signal lifecycle

- Pending to active
- TP progression
- Stop loss
- Break-even rule
- Expiry
- Ambiguous TP and SL on one candle
- Restart replay idempotency
- News blackout and ATR bounds
- Manual approval versus auto-publish
- Verified stats from closed signals only
- Backtest report without profitability claims

## Telegram

- Update idempotency
- Owner authorization
- Referral payload parsing
- Menu callback routing
- Rate-limit queue spacing

## Membership

- First-touch referral
- Rejoin without second credit
- Unconfigured price stays hidden
- Commission skipped when no rule exists
- Stars pre-checkout validation and payment idempotency
- Subscription renewal, cancel, and failed updates
- Refund reversal of unpaid commission
- VIP join-request approval and expiry removal
- Payout request and owner approval from stored rows

## Live verification

A separate script may fetch biquote XAUUSD and render a chart from those candles. The report must include the provider timestamp. If the fetch fails, the result is a failure, not a synthetic chart.
