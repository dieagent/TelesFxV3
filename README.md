# Teles Fx V3

Premium Telegram trading-intelligence and signal-distribution bot for TELES ADS. XAUUSD first. Chat-only. Hosted on Vercel with Supabase Postgres.

## What this release does

- Telegram webhook bot with onboarding, rich/HTML menus, referrals, alerts, academy, calendar, news, and an owner desk
- Provider-agnostic XAUUSD market data, defaulting to the live biquote feed with a Swissquote quote cross-check
- Genuine candlestick PNG charts from provider candles
- Deterministic multi-timeframe signal engine, publication gate, owner approval, monitor, verified stats, and backtest harness
- Owner dashboard that reads stored rows only
- Schema for membership, commissions, broadcasts, and audit logs

Publication stays off until the owner enables it. Subscription prices and commission percentages stay unset until the owner supplies them. Membership checkout, Stars renewals, VIP invites, referrals, and commission payouts read those stored settings.

## Local

```bash
cp .env.example .env.local
npm install
npm test
LIVE_MARKET_TESTS=1 npm test
npm run dev
```

## Required secrets

See `.env.example`. The bot cannot receive Telegram updates until a bot token, `TELEGRAM_WEBHOOK_SECRET`, `DATABASE_URL`, and `PUBLIC_BASE_URL` are set and the webhook is registered. The token may come from `TELEGRAM_BOT_TOKEN` or from `POST /api/telegram/bootstrap`, which stores it encrypted and never returns it.

## Docs

Start at `docs/01-repository-inspection.md` through `docs/12-testing-plan.md`.
