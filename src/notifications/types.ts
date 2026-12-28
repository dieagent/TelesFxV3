export const NOTIFICATION_KEYS = [
  "new_signals",
  "tp_sl_hits",
  "market_open",
  "vip_expiry",
  "promos",
] as const;

export type NotificationKey = (typeof NOTIFICATION_KEYS)[number];

export type NotificationPrefs = Record<NotificationKey, boolean>;

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  new_signals: true,
  tp_sl_hits: true,
  market_open: true,
  vip_expiry: true,
  promos: true,
};
