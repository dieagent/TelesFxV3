import { sql, sqlOne } from "@/lib/db";
import { deskTimeZone } from "@/lib/time/display";

export type DeskPrefs = {
  timezone: string;
  notifyNewSignal: boolean;
  notifyTpSl: boolean;
  notifyMarketOpen: boolean;
  notifyVipExpiry: boolean;
};

const DEFAULTS: DeskPrefs = {
  timezone: "Asia/Kolkata",
  notifyNewSignal: true,
  notifyTpSl: true,
  notifyMarketOpen: true,
  notifyVipExpiry: true,
};

export async function loadDeskPrefs(userId: string): Promise<DeskPrefs> {
  try {
    const row = await sqlOne<{
      timezone: string;
      notify_new_signal: boolean;
      notify_tp_sl: boolean;
      notify_market_open: boolean;
      notify_vip_expiry: boolean;
    }>("select timezone, notify_new_signal, notify_tp_sl, notify_market_open, notify_vip_expiry from user_desk_prefs where user_id = $1", [userId]);
    if (!row) {
      const setting = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'display_timezone'");
      const zone = typeof setting?.value === "string" ? setting.value : DEFAULTS.timezone;
      return { ...DEFAULTS, timezone: deskTimeZone(zone) };
    }
    return {
      timezone: deskTimeZone(row.timezone),
      notifyNewSignal: row.notify_new_signal,
      notifyTpSl: row.notify_tp_sl,
      notifyMarketOpen: row.notify_market_open,
      notifyVipExpiry: row.notify_vip_expiry,
    };
  } catch {
    return DEFAULTS;
  }
}

export async function saveDeskPrefs(userId: string, patch: Partial<DeskPrefs>): Promise<DeskPrefs> {
  const current = await loadDeskPrefs(userId);
  const next = { ...current, ...patch, timezone: deskTimeZone(patch.timezone ?? current.timezone) };
  await sql(
    `insert into user_desk_prefs (user_id, timezone, notify_new_signal, notify_tp_sl, notify_market_open, notify_vip_expiry, updated_at)
     values ($1,$2,$3,$4,$5,$6, now())
     on conflict (user_id) do update set
       timezone = excluded.timezone,
       notify_new_signal = excluded.notify_new_signal,
       notify_tp_sl = excluded.notify_tp_sl,
       notify_market_open = excluded.notify_market_open,
       notify_vip_expiry = excluded.notify_vip_expiry,
       updated_at = now()`,
    [userId, next.timezone, next.notifyNewSignal, next.notifyTpSl, next.notifyMarketOpen, next.notifyVipExpiry],
  );
  return next;
}
