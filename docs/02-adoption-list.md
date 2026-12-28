# Recommended adoption list

Adopt libraries and services. Do not vendor strategy repositories.

## Adopted now

| Item | Role | Why |
|---|---|---|
| grammY 1.48+ | Telegram Bot API 10.5 | Current Bot API support, webhook mode, TypeScript |
| Next.js | Vercel host for webhook, jobs, and owner dashboard | One deployable app |
| Supabase Postgres | System of record | Owner connected Supabase |
| biquote HTTP API | Default XAUUSD quotes, OHLC, calendar, news | Live XAUUSD verified; terms allow use inside a bot and storage for the product; raw-feed redistribution is forbidden |
| Swissquote public BBO | Independent quote cross-check | Live `XAU/USD` bid/ask verified; quotes only, no candles |
| `@napi-rs/canvas` | Server-side candlestick PNG | Genuine chart images from stored candles, no browser required |
| TypeScript indicator implementations | EMA, RSI, MACD, ATR, ADX, Bollinger | Avoids native TA-Lib on Vercel |

## Adapter-ready, not enabled until credentials exist

| Item | Needs |
|---|---|
| Twelve Data | `TWELVE_DATA_API_KEY` |
| OANDA v20 | `OANDA_API_TOKEN`, account id |
| GoldAPI | Owner key |
| AI commentary provider | `AI_API_KEY` and model name |

## Studied, not bundled

- Vibe-Trading, TradingAgents, Claude trading skills: architecture and review patterns only.
- smart-money-concepts: concepts reimplemented with confirmation lag.
- Lightweight Charts: dashboard charting later; Telegram images use the server renderer.
- Backtesting.py, Backtrader, NautilusTrader: licence or hosting mismatch for this release.
- TvDatafeed and TradingView website scraping: rejected.
- biquote demo-trading endpoints: rejected. This release does not execute trades, including paper orders through a third-party trading API.

## Licence notes

- MIT, BSD-2-Clause, and Apache-2.0 dependencies are acceptable with notice retention.
- AGPL-3.0 and GPL-3.0 trading libraries are not copied or linked.
- biquote terms (updated 30 September 2026) allow commercial use inside a product, storage for that product, and derived signals/charts. They forbid reselling the raw feed, presenting the data as exchange-licensed or guaranteed tradable prices, and misrepresenting the source.
- Market-data API terms are separate from GitHub licences. A paid broker feed remains the recommended production upgrade.
