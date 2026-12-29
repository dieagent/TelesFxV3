import { sql } from "@/lib/db";
import { readSetting, setSetting, type SignalSettings } from "@/lib/signals/settings";

export type MarketGroup = "metal" | "crypto" | "index" | "forex" | "energy";

/**
 * Everything a market needs before the desk may publish it. `contract` is the number of units
 * in one standard lot; `quote` is the currency a price move is paid in. Index and crypto
 * contract sizes differ between brokers, so the panel always shows the size it used.
 */
export type MarketSpec = {
  symbol: string;
  name: string;
  /** Symbol on the price feed. */
  feed: string;
  /** A second symbol of the same market from another source, for the price cross-check. */
  cross?: string;
  group: MarketGroup;
  digits: number;
  pip: number;
  contract: number;
  quote: "USD" | "JPY" | "CAD" | "CHF";
  maxSpread: number;
  /** ATR limits and the duplicate distance as a share of price; gold keeps its own settings. */
  minAtrShare: number;
  maxAtrShare: number;
  duplicateShare: number;
  crossShare: number;
  /** Currencies whose big news usually moves this market. */
  news: string[];
};

const calm = { minAtrShare: 0.0001, maxAtrShare: 0.023, duplicateShare: 0.0004, crossShare: 0.003 };
const wild = { minAtrShare: 0.0003, maxAtrShare: 0.05, duplicateShare: 0.0015, crossShare: 0.005 };

export const MARKETS: MarketSpec[] = [
  { symbol: "XAUUSD", name: "Gold", feed: "XAUUSD", group: "metal", digits: 2, pip: 0.1, contract: 100, quote: "USD", maxSpread: 1.5, news: ["USD"], ...calm },
  { symbol: "BTCUSD", name: "Bitcoin", feed: "BTCUSD", cross: "BTCUSDT", group: "crypto", digits: 2, pip: 1, contract: 1, quote: "USD", maxSpread: 80, news: ["USD"], ...wild },
  { symbol: "NAS100", name: "Nasdaq 100", feed: "USTEC", group: "index", digits: 2, pip: 1, contract: 1, quote: "USD", maxSpread: 6, news: ["USD"], ...calm },
  { symbol: "ETHUSD", name: "Ethereum", feed: "ETHUSD", cross: "ETHUSDT", group: "crypto", digits: 2, pip: 0.1, contract: 1, quote: "USD", maxSpread: 5, news: ["USD"], ...wild },
  { symbol: "EURUSD", name: "Euro / US Dollar", feed: "EURUSD", group: "forex", digits: 5, pip: 0.0001, contract: 100_000, quote: "USD", maxSpread: 0.0003, news: ["EUR", "USD"], ...calm },
  { symbol: "GBPUSD", name: "Pound / US Dollar", feed: "GBPUSD", group: "forex", digits: 5, pip: 0.0001, contract: 100_000, quote: "USD", maxSpread: 0.0004, news: ["GBP", "USD"], ...calm },
  { symbol: "USDJPY", name: "US Dollar / Yen", feed: "USDJPY", group: "forex", digits: 3, pip: 0.01, contract: 100_000, quote: "JPY", maxSpread: 0.04, news: ["USD", "JPY"], ...calm },
  { symbol: "US30", name: "Dow Jones 30", feed: "US30", group: "index", digits: 2, pip: 1, contract: 1, quote: "USD", maxSpread: 12, news: ["USD"], ...calm },
  { symbol: "XAGUSD", name: "Silver", feed: "XAGUSD", cross: "XAGUSDT", group: "metal", digits: 3, pip: 0.01, contract: 5_000, quote: "USD", maxSpread: 0.06, news: ["USD"], ...calm, crossShare: 0.006 },
  { symbol: "US500", name: "S&P 500", feed: "US500", group: "index", digits: 2, pip: 1, contract: 1, quote: "USD", maxSpread: 1.5, news: ["USD"], ...calm },
  { symbol: "USOIL", name: "US Crude Oil", feed: "USOIL", group: "energy", digits: 3, pip: 0.01, contract: 1_000, quote: "USD", maxSpread: 0.08, news: ["USD"], ...calm },
  { symbol: "GBPJPY", name: "Pound / Yen", feed: "GBPJPY", group: "forex", digits: 3, pip: 0.01, contract: 100_000, quote: "JPY", maxSpread: 0.07, news: ["GBP", "JPY"], ...calm },
  { symbol: "AUDUSD", name: "Australian / US Dollar", feed: "AUDUSD", group: "forex", digits: 5, pip: 0.0001, contract: 100_000, quote: "USD", maxSpread: 0.0004, news: ["AUD", "USD"], ...calm },
  { symbol: "USDCAD", name: "US / Canadian Dollar", feed: "USDCAD", group: "forex", digits: 5, pip: 0.0001, contract: 100_000, quote: "CAD", maxSpread: 0.0004, news: ["USD", "CAD"], ...calm },
  { symbol: "USDCHF", name: "US Dollar / Swiss Franc", feed: "USDCHF", group: "forex", digits: 5, pip: 0.0001, contract: 100_000, quote: "CHF", maxSpread: 0.0004, news: ["USD", "CHF"], ...calm },
];

export const GOLD = MARKETS[0];
export const DEFAULT_PUBLIC = ["XAUUSD", "BTCUSD", "NAS100", "ETHUSD", "EURUSD", "GBPUSD", "USDJPY", "US30"];
export const DEFAULT_VIP = MARKETS.map((market) => market.symbol);

const bySymbol = new Map(MARKETS.map((market) => [market.symbol, market]));

export function marketSpec(symbol: string | null | undefined): MarketSpec {
  return bySymbol.get(symbol ?? "XAUUSD") ?? GOLD;
}
export function isMarket(symbol: string): boolean {
  return bySymbol.has(symbol);
}
export function marketPrice(value: number | null | undefined, symbol?: string | null): string {
  return value === null || value === undefined || !Number.isFinite(value) ? "unavailable" : value.toFixed(marketSpec(symbol).digits);
}

export type MarketLists = { started: boolean; public: string[]; vip: string[] };

/** Until the owner starts the lists, the desk stays gold only and both channels get the same. */
export async function loadMarketLists(): Promise<MarketLists> {
  const known = (value: unknown) => (Array.isArray(value) ? DEFAULT_VIP.filter((symbol) => value.includes(symbol)) : null);
  const open = known(await readSetting<unknown>("signal_markets_public"));
  const vip = known(await readSetting<unknown>("signal_markets_vip"));
  if (!open || !vip) return { started: false, public: ["XAUUSD"], vip: ["XAUUSD"] };
  return { started: true, public: open, vip };
}

/** Adds the markets to the instruments table (rows only, no schema change) and stores both lists. */
export async function saveMarketLists(lists: { public: string[]; vip: string[] }, actor: number): Promise<void> {
  const wanted = DEFAULT_VIP.filter((symbol) => lists.public.includes(symbol) || lists.vip.includes(symbol));
  for (const symbol of wanted) {
    const market = marketSpec(symbol);
    await sql(
      `insert into instruments (symbol, display_name, asset_class, price_precision) values ($1,$2,$3,$4)
       on conflict (symbol) do nothing`,
      [market.symbol, market.name, market.group, market.digits],
    );
  }
  await setSetting("signal_markets_public", DEFAULT_VIP.filter((symbol) => lists.public.includes(symbol)), actor);
  await setSetting("signal_markets_vip", DEFAULT_VIP.filter((symbol) => lists.vip.includes(symbol)), actor);
}

/** The gate limits for one market. Gold keeps exactly what the owner has stored. */
export function marketSettings(settings: SignalSettings, market: MarketSpec, price: number): SignalSettings & { duplicateDistance: number } {
  if (market.symbol === "XAUUSD") return { ...settings, duplicateDistance: 1.5 };
  return {
    ...settings,
    pipSize: market.pip,
    maxSpread: market.maxSpread,
    minAtr: price * market.minAtrShare,
    maxAtr: price * market.maxAtrShare,
    duplicateDistance: price * market.duplicateShare,
  };
}

/** Crypto trades all week. Everything else follows the New York week: Sunday to Friday 5 PM. */
export function weekClosed(market: MarketSpec, now: Date): boolean {
  if (market.group === "crypto") return false;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const day = parts.find((part) => part.type === "weekday")?.value ?? "";
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const open = market.group === "forex" ? 17 : 18;
  return day === "Sat" || (day === "Fri" && hour >= 17) || (day === "Sun" && hour < open);
}
