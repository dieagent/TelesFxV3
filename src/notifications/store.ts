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
    const row = await sqlOne<{
      notify_new_signal: boolean;
      notify_tp_sl: boolean;
      notify_market_open: boolean;
      notify_vip_expiry: boolean;
      notify_promos: boolean | null;
    }>(
      `select notify_new_signal, notify_tp_sl, notify_market_open, notify_vip_expiry, notify_promos
       from user_desk_prefs where user_id = $1`,
      [userId],
    );
    if (!row) return defaults;
    return {
      new_signals: asBool(row.notify_new_signal, defaults.new_signals),
      tp_sl_hits: asBool(row.notify_tp_sl, defaults.tp_sl_hits),
      market_open: asBool(row.notify_market_open, defaults.market_open),
      vip_expiry: asBool(row.notify_vip_expiry, defaults.vip_expiry),
      promos: asBool(row.notify_promos, defaults.promos),
    };
  } catch {
    return defaults;
  }
}

export async function saveNotificationPrefs(userId: string, prefs: NotificationPrefs): Promise<void> {
  await sql(
    `insert into user_desk_prefs (
       user_id, notify_new_signal, notify_tp_sl, notify_market_open, notify_vip_expiry, notify_promos, updated_at
     ) values ($1,$2,$3,$4,$5,$6, now())
     on conflict (user_id) do update set
       notify_new_signal = excluded.notify_new_signal,
       notify_tp_sl = excluded.notify_tp_sl,
       notify_market_open = excluded.notify_market_open,
       notify_vip_expiry = excluded.notify_vip_expiry,
       notify_promos = excluded.notify_promos,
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
