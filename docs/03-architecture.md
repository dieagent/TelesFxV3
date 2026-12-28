# Architecture

Teles Fx V3 is one Vercel Next.js application plus Supabase Postgres. The Telegram experience is chat-only. There is no Mini App.

```mermaid
flowchart LR
  TG[Telegram users and owner] -->|webhook| WH[ /api/telegram/webhook ]
  WH --> BOT[grammY bot]
  BOT --> DB[(Supabase Postgres)]
  BOT --> MD[Market-data adapters]
  MD --> BQ[biquote]
  MD --> SQ[Swissquote BBO]
  MD --> TD[Twelve Data if keyed]
  MD --> OA[OANDA if keyed]
  SCH[Supabase pg_cron every 1 min] --> JOB[ /api/jobs/tick ]
  FALLBACK[Vercel Schedule every 15 min] --> JOB
  JOB --> MD
  JOB --> AN[Analysis and risk]
  JOB --> MON[Signal monitor]
  JOB --> Q[Broadcast queue]
  AN --> DB
  MON --> DB
  Q --> TG
  OWN[Owner browser] --> DASH[ /dashboard ]
  DASH --> DB
  BOT --> CHART[Candle PNG renderer]
  CHART --> DB
```

## Modules

1. Telegram bot: onboarding, menus, callbacks, admin, referrals.
2. Owner dashboard: read-only analytics from stored rows, protected by `DASHBOARD_SECRET`.
3. Market-data service: provider interface, symbol aliases, validation, provenance.
4. Analysis service: multi-timeframe structure and indicators. No AI prices.
5. Risk validator: APPROVED / REJECTED / NEEDS_REVIEW.
6. Chart renderer: PNG from stored OHLC plus levels.
7. Signal lifecycle: immutable events, ambiguous-outcome rule.
8. Publication queue: respects Telegram rate limits.
9. Membership, referrals, commissions: configurable commercial rules.
10. Audit and health.

## Serverless rules

- Webhook handlers acknowledge quickly and persist the update id before side effects.
- Market polling, monitoring, and broadcasts run in `/api/jobs/tick`, not inside a callback.
- Hobby schedules run at most every 15 minutes. The monitor walks newly stored candles since the last successful tick.
- Long AI commentary, if enabled, is optional and never blocks deterministic validation.

## Data honesty

Every displayed price, candle, news headline, calendar row, signal outcome, and dashboard count is loaded from a provider response or a stored row. If a feed fails, the bot says the data is unavailable.
