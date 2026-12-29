# Market news sources and channel alerts

## Source integration

The market desk keeps the existing Biquote XAUUSD news API as its first source, filling missing article slots from independent official publisher feeds. Only headline, publisher, publication date, and HTTPS source link are displayed. The fallback uses no API keys, no new package dependencies, no downloaded article bodies, and no made-up news.

Public official feeds verified 29 December 2026:

- Federal Reserve: [RSS documentation](https://www.federalreserve.gov/feeds/feeds.htm), monetary-policy and speeches feeds.
- US BEA: [release RSS](https://www.bea.gov/rss/rss.xml).
- US BLS: [RSS documentation](https://www.bls.gov/feed/), CPI and employment releases.
- ECB: [RSS documentation](https://www.ecb.europa.eu/home/html/rss.pl.html), press feed filtered to macroeconomic topics.

Open-source implementations reviewed: [rss-parser](https://github.com/rbren/rss-parser) (MIT) and [GDELT DOC client](https://github.com/alex9smith/gdelt-doc-api) (MIT). The former illustrates RSS consumption; for six fixed endpoints we use a bounded metadata-only parser. The latter depends on the public GDELT DOC API, whose live gold query returned HTTP 503 during evaluation, so it is not a runtime dependency. Source access does not confer permission to republish full articles.

The market desk drops invalid/undated headlines and items older than 14 days, dedupes titles and URLs, and displays actual timestamps. Partial results remain partial; if all sources fail, the feed reports unavailable. Each HTTP request has an 8-second deadline, independent official sources run in parallel, and fallback results are briefly cached. A real combined probe returned five items including the ECB fallback. The upstream calendar returned no high-impact events for the checked next-day window.

## Automatic channel posting

Separate system setting `news_publication_enabled` is off by default. It does not change trade-signal publication settings. News requires the existing configured signal channel, and the global kill switch applies. No private broadcasts.

At five-minute intervals, the tick looks for recent (three hours or less), relevant gold/market or macroeconomic headlines from an explicit reputable publisher list or official sources. It also checks calendared USD/EUR/GBP provider-labelled high-impact events 1–35 minutes ahead. Event times are never guessed. Notices state their source and that they are not trading signals.

The private database ledger remembers reservations before sending and prevents duplicate posts across subsequent ticks. News is capped at two per hour/six per 24 hours; advance events at four per hour/twelve per 24 hours. Uncertain failures are not automatically sent again on later ticks. The existing minute-tick lease and per-channel poll throttle prevent overlapping runs. Provider downtime or lack of qualifying news produces no automatic post.
