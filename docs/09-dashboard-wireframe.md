# Owner dashboard wireframe

The dashboard is a Vercel web page for the owner. It is not a Telegram Mini App. Access requires `DASHBOARD_SECRET`. Every number is a query over stored rows. Empty databases show zero or "no records", never sample performance.

```text
+------------------------------------------------------------------+
| TELES FX V3                         UTC clock    kill switch     |
+------------------+-----------------------------------------------+
| Overview         | Signals today | Active | Pending | Closed     |
| Signals          | Win rate definition and denominator           |
| Market data      | Last quote, last candle, provider, freshness  |
| Members          | Joins, active, expired                        |
| Finance          | Verified payments, refunds, commissions       |
| Operations       | Jobs, webhook errors, broadcast queue         |
+------------------+-----------------------------------------------+
| Drill-down table with time filter and record ids                 |
+------------------------------------------------------------------+
```

## Sections

- Trading overview: counts by state, TP/SL/BE, average reward/risk, closed R. Win-rate denominator is closed signals with a decided outcome. Ambiguous outcomes are excluded and counted separately.
- Signal management: filter, event history, chart metadata, approve/reject when the bot or dashboard action is authorised.
- Membership: joins, active subscriptions, expiry, acquisition source.
- Finance: subscription revenue, refunds, commissions. Trading R is not mixed with revenue.
- Health: feed status, last candle, failed jobs, webhook errors, kill switch.

If `DATABASE_URL` is missing, the dashboard says the database is not configured.
