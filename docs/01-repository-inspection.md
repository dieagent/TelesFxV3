# Repository inspection report

Inspected 28 December 2026 for Teles Fx V3. Stars are not evidence of trading performance. No third-party strategy code was copied into this repository.

| Repository | Licence (GitHub metadata) | Last relevant observation | Decision |
|---|---|---|---|
| [HKUDS/Vibe-Trading](https://github.com/HKUDS/Vibe-Trading) | MIT | Active; Python research agent with MT5 loaders and a local data gateway | Study adapter and provenance patterns. Do not vendor the agent runtime. |
| [TauricResearch/TradingAgents](https://github.com/TauricResearch/TradingAgents) | Apache-2.0 | Active multi-agent research framework | Study role separation. Do not import as an XAUUSD signal engine. |
| [Jakeschincariol/day-trader-skill](https://github.com/Jakeschincariol/day-trader-skill) | MIT | Skill pack, stock-oriented | Adapt workflow ideas only: scan, risk review, postmortem. |
| [tradermonty/claude-trading-skills](https://github.com/tradermonty/claude-trading-skills) | MIT | Equity/trader skills | Adapt review and audit patterns only. |
| [joshyattridge/smart-money-concepts](https://github.com/joshyattridge/smart-money-concepts) | MIT | Python SMC indicators; swing logic looks forward | Reimplement confirmed-swing logic in TypeScript. Do not call the library live without a confirmation lag. |
| [TA-Lib/ta-lib-python](https://github.com/TA-Lib/ta-lib-python) | BSD-2-Clause | Native TA-Lib wrapper | Not used on Vercel serverless. Indicators are implemented in TypeScript and tested. |
| [bukosabino/ta](https://github.com/bukosabino/ta) | MIT | Pandas indicators | Reference only. |
| [tradingview/lightweight-charts](https://github.com/tradingview/lightweight-charts) | Apache-2.0 | Browser canvas renderer | Suitable for the owner dashboard. Telegram chart images are rendered server-side from stored candles. |
| [kernc/backtesting.py](https://github.com/kernc/backtesting.py) | AGPL-3.0 | Lightweight backtester | Do not bundle. AGPL obligations are incompatible with a closed commercial bot unless the owner accepts them. |
| [nautechsystems/nautilus_trader](https://github.com/nautechsystems/nautilus_trader) | LGPL-3.0 | Event-driven engine | Research option later. Too heavy for Vercel functions. |
| [mementum/backtrader](https://github.com/mementum/backtrader) | GPL-3.0 | Older backtester | Do not bundle. |
| [oanda/v20-python](https://github.com/oanda/v20-python) | MIT | Last push 2021 | Use the OANDA v20 HTTP API directly from TypeScript when the owner supplies credentials. |
| [halitcanbaba/biquote-sdk](https://github.com/halitcanbaba/biquote-sdk) | MIT | Official biquote client | HTTP adapter implemented directly. SDK not required. |
| [goldapi-io/gold-api-examples-python](https://github.com/goldapi-io/gold-api-examples-python) | MIT | Example only | GoldAPI needs a paid key. Not wired until the owner supplies one. |
| [3aLaee/aurum-momentum](https://github.com/3aLaee/aurum-momentum) | MIT | Small MT5 scalper | Reference only. Fixed SL/TP values are not adopted. |
| [Rushi-Javiya/xauusd-day-trader](https://github.com/Rushi-Javiya/xauusd-day-trader) | MIT | Small research repo | Reference only. |
| [rongardF/tvdatafeed](https://github.com/rongardF/tvdatafeed) | Not accessible via the connected GitHub app | Unofficial TradingView feed | Rejected as a production source. |
| MetaTrader 5 Python | MetaTrader/broker terms | Requires a running terminal | Not compatible with Vercel serverless. |

## Hosting constraints that drove the stack

- Vercel team `teles ads` is on the Hobby plan.
- Hobby Cron Jobs run once per day. Vercel Schedules can run every 15 minutes, with a 15-minute jitter window.
- Signal monitoring therefore reconciles from stored candles and quotes on each schedule tick, and records ambiguous outcomes instead of guessing intrabar order.
- MT5, NautilusTrader, and native TA-Lib are outside this hosting model.

## Live checks performed

- `GET https://biquote.io/api/XAUUSD` returned a live bid/ask with source `arwenprime.com`.
- `GET https://biquote.io/api/XAUUSD/ohlc` returned M1, M5, M15, M30, H1, H4, and D1 bars.
- `GET https://biquote.io/api/calendar` and `/api/news/market?symbol=XAUUSD` returned real calendar and news rows.
- Swissquote public BBO for `XAU/USD` returned an independent bid/ask.
- Yahoo `XAUUSD=X` returned no data. Yahoo `GC=F` returned COMEX gold futures, which are not labelled as spot XAUUSD.
- Twelve Data and Alpha Vantage rejected requests without an owner API key.
