# Market-data provider comparison

Checked live on 28 December 2026. A feed is not called broker-grade unless a broker account confirms it.

| Provider | XAUUSD quotes | OHLC M1–D1 | Bid/ask | Key | Live check | Production role |
|---|---|---|---|---|---|---|
| biquote | Yes | Yes, rolling window | Yes | None | Bid/ask and all required timeframes returned | Default development and early-production feed. Indicative, third-party aggregated, no SLA. Terms allow in-product use and storage; forbid raw-feed resale. |
| Swissquote public BBO | Yes | No | Yes | None | Live `XAU/USD` BBO returned | Independent quote cross-check and fallback quote. |
| Twelve Data | Yes, with key | Yes, with key | Plan-dependent | Free key required | Request without a key returned 401 | Preferred upgrade once the owner supplies a key. |
| OANDA v20 | Yes, with account | Yes | Yes | Account token | Not called; no credentials | Preferred broker-sourced feed when the owner has an OANDA account. Practice vs live must be configured explicitly. |
| GoldAPI | Spot gold | Limited | Varies | Paid key | Not called | Optional quote fallback after a key exists. |
| Yahoo `GC=F` | Futures, not spot | Yes | Last only | None | Returned COMEX gold futures | Context only. Never labelled XAUUSD spot. |
| Yahoo `XAUUSD=X` | No | No | No | None | Symbol not found | Rejected. |
| MetaTrader 5 | Broker-specific | Yes | Yes | Terminal | Not usable on Vercel | Future dedicated worker, not this host. |
| TvDatafeed / TradingView scrape | Unofficial | Unofficial | Unofficial | Session | Not used | Rejected as source of truth. |
| XAUS | Spot and some history | Chart endpoint documents COMEX futures for gold candles | Spot only | None | Spot returned | Not used as the candle source because gold chart candles are documented as futures. |

## Selection

- Primary: biquote, unless `MARKET_DATA_PRIMARY` selects another configured adapter.
- Fallback quote: Swissquote.
- Twelve Data and OANDA activate only when their secrets exist.
- Cross-check: if two fresh quotes disagree beyond the configured tolerance, analysis is marked `NEEDS_REVIEW` and publication stays blocked.
- Every stored candle keeps provider, symbol, timeframe, source timestamp, received timestamp, and completeness.

## Gold context

- Session clock is computed locally in UTC: Asian, London, New York.
- Economic calendar and headlines come from biquote when the request succeeds.
- DXY and Treasury yields are shown only when a configured provider returns them. Otherwise the bot says unavailable.
