const STEP_MS: Record<string, number> = {
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
  "30m": 1_800_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1d": 86_400_000,
};

const TIMEFRAME_TO_INTERVAL: Record<string, string> = {
  M1: "1m",
  M5: "5m",
  M15: "15m",
  M30: "30m",
  H1: "1h",
  H4: "4h",
  D1: "1d",
};

export type MarketMockState = {
  mid: number;
  bid: number;
  ask: number;
  stale: boolean;
  quoteTime: string;
};

const state: MarketMockState = {
  mid: 2650.125,
  bid: 2650.0,
  ask: 2650.25,
  stale: false,
  quoteTime: new Date().toISOString(),
};

let originalFetch: typeof fetch | null = null;

export function marketMockState(): MarketMockState {
  return state;
}

export function setMarketMock(partial: Partial<MarketMockState>): void {
  Object.assign(state, partial);
  if (partial.mid !== undefined && partial.bid === undefined && partial.ask === undefined) {
    state.bid = Number((partial.mid - 0.125).toFixed(3));
    state.ask = Number((partial.mid + 0.125).toFixed(3));
  }
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function bars(interval: string, limit: number) {
  const step = STEP_MS[interval] ?? 900_000;
  const count = Math.max(2, Math.min(limit, 240));
  const end = Date.now() - step;
  const out = [];
  let price = state.mid - count * 0.15;
  for (let i = 0; i < count; i += 1) {
    const open = price;
    const close = price + 0.15;
    out.push({
      openTime: new Date(end - (count - 1 - i) * step).toISOString(),
      open,
      high: Math.max(open, close) + 0.4,
      low: Math.min(open, close) - 0.4,
      close,
      volume: 12,
      tickVolume: 12,
      isOpen: false,
    });
    price = close;
  }
  return out;
}

function intervalFromUrl(url: URL): string {
  return url.searchParams.get("interval") ?? "15m";
}

async function mockedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const host = url.hostname;

  if (host === "api.telegram.org") {
    throw new Error(`e2e harness blocked a live Telegram call to ${url.pathname}`);
  }

  if (host === "biquote.io") {
    if (url.pathname === "/api/XAUUSD" || url.pathname === "/api/XAU") {
      state.quoteTime = new Date().toISOString();
      return json({
        symbol: "XAUUSD",
        bid: state.bid,
        ask: state.ask,
        mid: state.mid,
        spread: Number((state.ask - state.bid).toFixed(3)),
        timestamp: state.quoteTime,
        source: "e2e-fixture",
        stale: state.stale,
        marketState: "open",
        direction: "up",
        high: state.mid + 8,
        low: state.mid - 8,
        dayDiffPercent: 0.24,
      });
    }
    if (url.pathname === "/api/XAUUSD/ohlc" || url.pathname === "/api/XAU/ohlc") {
      const interval = intervalFromUrl(url);
      const limit = Number(url.searchParams.get("limit") ?? "80");
      return json({ bars: bars(interval, Number.isFinite(limit) ? limit : 80) });
    }
    if (url.pathname === "/api/calendar") {
      return json([
        {
          id: "cal-1",
          time: "13:30",
          countryCode: "US",
          currency: "USD",
          name: "Core PCE",
          importance: "high",
          actual: null,
          forecast: 0.2,
          previous: 0.3,
          source: "e2e-fixture",
        },
      ]);
    }
    if (url.pathname === "/api/news/market") {
      return json([
        {
          title: "Gold holds range as dollar steadies",
          url: "https://example.test/gold-holds-range",
          publisher: "Desk Wire",
          publishedDate: "28 Dec 2026 12:00 UTC",
        },
      ]);
    }
    return json({ error: "unmocked biquote path" }, 404);
  }

  // The independent official macro feeds are mocked as well as Biquote.
  // No Telegram E2E test performs external news requests.
  if (["www.federalreserve.gov", "www.bea.gov", "www.bls.gov", "www.ecb.europa.eu"].includes(host)) {
    if (host !== "www.bea.gov") return new Response("<rss><channel/></rss>", { headers: { "content-type": "application/rss+xml" } });
    return new Response(`<rss><channel><item><title>GDP estimate released</title><link>https://www.bea.gov/news/example-gdp</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`, { headers: { "content-type": "application/rss+xml" } });
  }

  if (host === "forex-data-feed.swissquote.com") {
    return json([
      {
        ts: Date.now(),
        spreadProfilePrices: [{ spreadProfile: "premium", bid: state.bid, ask: state.ask }],
      },
    ]);
  }

  if (host === "api.groq.com" || host === "openrouter.ai") {
    return json({
      choices: [{ message: { content: "E2E AI reply: XAUUSD quote is a fixture, not a live order." } }],
      usage: { prompt_tokens: 8, completion_tokens: 12 },
    });
  }

  if (originalFetch) return originalFetch(input, init);
  throw new Error(`e2e harness has no mock for ${url.href}`);
}

export function installMarketMock(): void {
  if (originalFetch) return;
  originalFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = mockedFetch as typeof fetch;
}

export function restoreMarketMock(): void {
  if (!originalFetch) return;
  globalThis.fetch = originalFetch;
  originalFetch = null;
}

export function intervalForTimeframe(timeframe: string): string {
  return TIMEFRAME_TO_INTERVAL[timeframe] ?? "15m";
}
