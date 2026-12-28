import { sql, sqlOne } from "@/lib/db";
import { DEFAULT_NOTIFICATION_PREFS, NOTIFICATION_KEYS, type NotificationKey, type NotificationPrefs } from "@/notifications/types";

function asBool(value: unknown, fallback: boolean): boolean {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return fallback;
}

export async function loadNotificationDefaults(): Promise<NotificationPrefs> {
  const prefs = { ...DEFAULT_NOTIFICATION_PREFS };
  try {
    const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'notification_defaults'");
    const value = row?.value;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      for (const key of NOTIFICATION_KEYS) prefs[key] = asBool(record[key], prefs[key]);
    }
  } catch {
    // Keep built-in defaults.
  }
  return prefs;
}

export async function loadNotificationPrefs(userId: string): Promise<NotificationPrefs> {
  const defaults = await loadNotificationDefaults();
  try {
    const row = await sqlOne<NotificationPrefs>(
      `select new_signals, tp_sl_hits, market_open, vip_expiry, promos
       from notification_settings where user_id = $1`,
      [userId],
    );
    if (!row) return defaults;
    return {
      new_signals: asBool(row.new_signals, defaults.new_signals),
      tp_sl_hits: asBool(row.tp_sl_hits, defaults.tp_sl_hits),
      market_open: asBool(row.market_open, defaults.market_open),
      vip_expiry: asBool(row.vip_expiry, defaults.vip_expiry),
      promos: asBool(row.promos, defaults.promos),
    };
  } catch {
    return defaults;
  }
}

export async function saveNotificationPrefs(userId: string, prefs: NotificationPrefs): Promise<void> {
  await sql(
    `insert into notification_settings (user_id, new_signals, tp_sl_hits, market_open, vip_expiry, promos, updated_at)
     values ($1,$2,$3,$4,$5,$6, now())
     on conflict (user_id) do update set
       new_signals = excluded.new_signals,
       tp_sl_hits = excluded.tp_sl_hits,
       market_open = excluded.market_open,
       vip_expiry = excluded.vip_expiry,
       promos = excluded.promos,
       updated_at = now()`,
    [userId, prefs.new_signals, prefs.tp_sl_hits, prefs.market_open, prefs.vip_expiry, prefs.promos],
  );
}

export async function toggleNotificationPref(userId: string, key: NotificationKey): Promise<NotificationPrefs> {
  const current = await loadNotificationPrefs(userId);
  const next = { ...current, [key]: !current[key] };
  await saveNotificationPrefs(userId, next);
  return next;
}

export async function userWantsNotification(userId: string, key: NotificationKey): Promise<boolean> {
  const prefs = await loadNotificationPrefs(userId);
  return prefs[key];
}

export async function telegramUserWants(telegramUserId: number, key: NotificationKey): Promise<boolean> {
  const row = await sqlOne<{ user_id: string; is_blocked: boolean }>(
    `select a.user_id::text as user_id, u.is_blocked
     from telegram_accounts a join users u on u.id = a.user_id
     where a.telegram_user_id = $1`,
    [telegramUserId],
  );
  if (!row) return true;
  if (row.is_blocked) return false;
  return userWantsNotification(row.user_id, key);
}

export async function filterTelegramIds(chatIds: number[], key: NotificationKey): Promise<number[]> {
  const kept: number[] = [];
  for (const chatId of chatIds) {
    if (chatId < 0) {
      kept.push(chatId);
      continue;
    }
    if (await telegramUserWants(chatId, key)) kept.push(chatId);
  }
  return kept;
}
