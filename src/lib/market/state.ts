import { sql } from "@/lib/db";
import { readSetting } from "@/lib/signals/settings";

/** What the last check saw for each market. Used by the owner panel, open signals and currency rates. */
export type MarketState = {
  price: number;
  at: string;
  live: boolean;
  note: string;
  checkedAt: string;
  lastBar?: string;
};
export type MarketStates = Record<string, MarketState>;

export async function loadMarketStates(): Promise<MarketStates> {
  const value = await readSetting<MarketStates>("market_state").catch(() => null);
  return value && typeof value === "object" ? value : {};
}

export async function saveMarketStates(changes: MarketStates): Promise<void> {
  if (!Object.keys(changes).length) return;
  await sql(
    `insert into system_settings (key, value, updated_at) values ('market_state', $1::jsonb, now())
     on conflict (key) do update set value = system_settings.value || excluded.value, updated_at = now()`,
    [JSON.stringify(changes)],
  );
}

export const FRESH_MS = 5 * 60_000;

export function freshPrice(states: MarketStates, symbol: string, now = Date.now()): number | null {
  const state = states[symbol];
  return state?.live && now - Date.parse(state.at) <= FRESH_MS && state.price > 0 ? state.price : null;
}
