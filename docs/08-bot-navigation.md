# Telegram bot navigation map

Chat-only. No Mini App and no Web App buttons.

Button labels below are the current product defaults. The owner can replace them in settings. Premium emoji ids are left unset until the owner supplies authorised ids.

## Onboarding

`/start` or `/start ref_<code>`

1. Language
2. Risk acknowledgement
3. Main menu

Referral codes are stored only when the start payload matches an issued code. Attribution is first-touch and is not reassigned on rejoin.

## Main menu

- Market — live XAUUSD quote, spread, session, data source, timestamp
- Chart — genuine candle image for a chosen timeframe
- Signals — pending, active, and completed records from the database
- Calendar — upcoming high-impact events from the stored or live calendar feed
- News — sourced headlines with publisher and time
- Alerts — user price alerts and watchlist
- Academy — education cards; progress is stored, scores are not invented
- Referrals — personal link, verified joins, paid conversions, commission balances, payout request
- Membership — current status, configured Stars price, invoice or 30-day subscription link, VIP invite, auto-renew
- Support — opens or continues a support thread
- Language
- Owner desk — visible only to configured owner ids

## Owner desk

- Health
- Kill switch
- Data refresh
- Pending proposals
- Members
- Broadcast queue
- Settings checklist

## Signal post

Header, instrument, direction, chart image, entry, stop, targets, timeframe, reward/risk, analysis summary, invalidation, signal id, data timestamp, disclaimer. Numbers come from the signal row.

## Fallbacks

Rich messages are used when the client path supports them. Otherwise the bot sends HTML text with the same facts and an inline keyboard. Callback answers are ephemeral where the Bot API allows it.
