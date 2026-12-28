# Database schema and ERD

Postgres on Supabase. Primary keys are `bigint generated always as identity`. Timestamps are `timestamptz` in UTC. Money and prices use `numeric`. Financial and signal events are append-only.

```mermaid
erDiagram
  users ||--o| telegram_accounts : has
  users ||--o{ memberships : holds
  users ||--o{ referral_attributions : referred
  instruments ||--o{ market_candles : prints
  market_data_providers ||--o{ market_candles : supplies
  market_data_providers ||--o{ market_quotes : supplies
  signals ||--o{ signal_events : records
  signals ||--o{ signal_targets : targets
  signals ||--o{ signal_chart_artifacts : charts
  signals ||--o{ telegram_messages : posts
  subscription_plans ||--o{ memberships : grants
  payments ||--o{ commissions : sources
  commission_rules ||--o{ commissions : versions
  referral_partners ||--o{ telegram_invite_links : owns
```

## Table groups

- Identity: `users`, `telegram_accounts`, `admin_roles`
- Market: `instruments`, `instrument_aliases`, `market_data_providers`, `market_quotes`, `market_candles`, `market_raw_payloads`, `data_health_events`
- Research: `analysis_runs`, `strategy_definitions`, `strategy_results`, `signal_proposals`
- Signals: `signals`, `signal_targets`, `signal_events`, `signal_chart_artifacts`, `telegram_messages`
- Growth: `telegram_invite_links`, `referral_partners`, `referral_attributions`, `memberships`, `subscription_plans`, `payments`, `payment_events`
- Money: `commission_rules`, `commissions`, `commission_events`, `payout_records`
- Product extras: `watchlists`, `price_alerts`, `support_threads`, `education_progress`, `broadcast_jobs`, `broadcast_recipients`
- Ops: `system_settings`, `audit_logs`, `background_jobs`, `telegram_updates`

## Integrity rules

- Unique `(provider_id, instrument_id, timeframe, open_time)` on candles.
- Unique Telegram `update_id`.
- Unique signal `public_id`.
- Unique referral attribution per referred user.
- Commission rows reference a verified payment and a rule version.
- RLS is enabled on public tables. The bot and dashboard use the server database role. Anon clients receive no table grants.

The executable schema is `supabase/migrations/20261228220000_init.sql`.
