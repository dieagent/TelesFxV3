import { sql, sqlOne } from "@/lib/db";

export type PublishMode = "manual" | "auto";

export type SignalSettings = {
  killSwitch: boolean;
  publicationEnabled: boolean;
  publishMode: PublishMode;
  minRewardRisk: number;
  maxSpread: number;
  maxConcurrent: number;
  quoteStaleSeconds: number;
  newsBlackoutMinutesBefore: number;
  newsBlackoutMinutesAfter: number;
  minAtr: number;
  maxAtr: number;
  breakEvenAfterTp1: boolean;
  signalExpiryHours: number;
  pipSize: number;
  adxTrendMin: number;
  adxRangeMax: number;
  atrStopBuffer: number;
  /** tp1 is the original check; tp2 lets the 1R / 2R / 3R strategies pass a 1.5 minimum. */
  rewardTarget: "tp1" | "tp2";
  /** Largest share of the stop distance the spread may take. */
  maxSpreadShare: number;
  /** Smallest stop distance, in H1 ATR. */
  minStopAtr: number;
  /** Open signals allowed in one market. */
  maxPerMarket: number;
  /** Strategies that are off now: switched off in the panel, or off by default and never switched on. */
  strategiesOff: string[];
};

/**
 * New strategies start off. The owner turns one on in the panel, which stores it in `strategies_on`.
 * Kept apart from `strategies_off` so a market with a stored `strategies_off` list still gets the default.
 */
export const STRATEGIES_OFF_BY_DEFAULT: readonly string[] = ["gold_daily"];

/** Off = switched off, plus off-by-default ones that were never switched on. */
export function effectiveStrategiesOff(switchedOff: string[], switchedOn: string[]): string[] {
  const extra = STRATEGIES_OFF_BY_DEFAULT.filter((code) => !switchedOn.includes(code) && !switchedOff.includes(code));
  return [...switchedOff, ...extra];
}

const DEFAULTS: SignalSettings = {
  killSwitch: false,
  publicationEnabled: false,
  publishMode: "manual",
  minRewardRisk: 1.5,
  maxSpread: 1.5,
  maxConcurrent: 3,
  quoteStaleSeconds: 120,
  newsBlackoutMinutesBefore: 30,
  newsBlackoutMinutesAfter: 15,
  minAtr: 0.4,
  maxAtr: 80,
  breakEvenAfterTp1: true,
  signalExpiryHours: 24,
  pipSize: 0.1,
  adxTrendMin: 20,
  adxRangeMax: 18,
  atrStopBuffer: 0.2,
  rewardTarget: "tp1",
  maxSpreadShare: 0.15,
  minStopAtr: 1,
  maxPerMarket: 1,
  strategiesOff: [...STRATEGIES_OFF_BY_DEFAULT],
};

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return fallback;
}

function asNumber(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function asMode(value: unknown): PublishMode {
  return value === "auto" ? "auto" : "manual";
}

export async function loadSignalSettings(): Promise<SignalSettings> {
  try {
    const rows = await sql<{ key: string; value: unknown }>("select key, value from system_settings");
    const map = new Map(rows.map((row) => [row.key, row.value]));
    return {
      killSwitch: asBoolean(map.get("kill_switch"), DEFAULTS.killSwitch),
      publicationEnabled: asBoolean(map.get("publication_enabled"), DEFAULTS.publicationEnabled),
      publishMode: asMode(map.get("signal_publish_mode")),
      minRewardRisk: asNumber(map.get("min_reward_risk"), DEFAULTS.minRewardRisk),
      maxSpread: asNumber(map.get("max_spread"), DEFAULTS.maxSpread),
      maxConcurrent: asNumber(map.get("max_concurrent_signals"), DEFAULTS.maxConcurrent),
      quoteStaleSeconds: asNumber(map.get("quote_stale_seconds"), DEFAULTS.quoteStaleSeconds),
      newsBlackoutMinutesBefore: asNumber(map.get("news_blackout_minutes_before"), DEFAULTS.newsBlackoutMinutesBefore),
      newsBlackoutMinutesAfter: asNumber(map.get("news_blackout_minutes_after"), DEFAULTS.newsBlackoutMinutesAfter),
      minAtr: asNumber(map.get("min_atr"), DEFAULTS.minAtr),
      maxAtr: asNumber(map.get("max_atr"), DEFAULTS.maxAtr),
      breakEvenAfterTp1: asBoolean(map.get("break_even_after_tp1"), DEFAULTS.breakEvenAfterTp1),
      signalExpiryHours: asNumber(map.get("signal_expiry_hours"), DEFAULTS.signalExpiryHours),
      pipSize: asNumber(map.get("pip_size"), DEFAULTS.pipSize),
      adxTrendMin: asNumber(map.get("adx_trend_min"), DEFAULTS.adxTrendMin),
      adxRangeMax: asNumber(map.get("adx_range_max"), DEFAULTS.adxRangeMax),
      atrStopBuffer: asNumber(map.get("atr_stop_buffer"), DEFAULTS.atrStopBuffer),
      rewardTarget: map.get("reward_check_target") === "tp2" ? "tp2" : "tp1",
      maxSpreadShare: asNumber(map.get("max_spread_share"), DEFAULTS.maxSpreadShare),
      minStopAtr: asNumber(map.get("min_stop_atr"), DEFAULTS.minStopAtr),
      maxPerMarket: asNumber(map.get("max_signals_per_market"), DEFAULTS.maxPerMarket),
      strategiesOff: effectiveStrategiesOff(asList(map.get("strategies_off")), asList(map.get("strategies_on"))),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export async function setSetting(key: string, value: unknown, actorTelegramId?: number): Promise<void> {
  await sql(
    `insert into system_settings (key, value, updated_at) values ($1, $2::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
  if (actorTelegramId) {
    await sql("insert into audit_logs (actor_telegram_id, action, detail) values ($1,$2,$3::jsonb)", [
      actorTelegramId,
      "setting",
      JSON.stringify({ key, value }),
    ]);
  }
}

export async function readSetting<T>(key: string): Promise<T | null> {
  const row = await sqlOne<{ value: T }>("select value from system_settings where key = $1", [key]);
  return row?.value ?? null;
}

export { DEFAULTS as SIGNAL_SETTING_DEFAULTS };
