# Teles Fx V3

Premium chat-only Telegram desk for XAUUSD gold signals and VIP membership, built for TELES ADS. No Mini App. Rich Messages, Stars payments, and owner-editable copy.

## What this release does

- Live gold price, charts, mood, calendar, and news
- Signal cards with entry, stop, TP1 to TP3, owner approval, and TP/SL monitoring
- VIP via Telegram Stars, referrals, and commission from owner-set prices
- Academy and Support hubs with database copy
- Owner panel with Start/Pause automation, broadcasts, users, settings, logs, and health
- Eleven v5 cards rendered with satori and resvg

Publication and automation stay paused until the owner starts them. Prices stay unset until the owner saves real Stars amounts.

## Local

```bash
cp .env.example .env.local
npm install
npm run typecheck
npm test
npm run test:e2e
npm run dev
```

## Docs

- [Owner guide](docs/OWNER_GUIDE.md) — handover for the bot owner, no secrets
- [Handoff](docs/HANDOFF.md)
- [Architecture](docs/03-architecture.md) through [signal engine](docs/13-signal-engine.md)

## Secrets

See `.env.example`. Never commit tokens, database URLs, or webhook secrets. The bot token can be loaded with `POST /api/telegram/bootstrap`, which stores it encrypted and never returns it.
