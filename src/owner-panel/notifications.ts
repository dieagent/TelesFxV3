import type { CopyButton } from "@/lib/copy/types";
import { loadNotificationCopy, notificationLabel } from "@/notifications/copy";
import { loadNotificationPrefs } from "@/notifications/store";
import { NOTIFICATION_KEYS } from "@/notifications/types";

const CALLBACK: Record<(typeof NOTIFICATION_KEYS)[number], string> = {
  new_signals: "notify:new_signals",
  tp_sl_hits: "notify:tp_sl",
  market_open: "notify:market_open",
  vip_expiry: "notify:vip_expiry",
  promos: "notify:promos",
};

/** Linked from Me › Settings › Notifications by the hub navigation module. */
export async function notificationSettingsScreen(input: { userId: string }): Promise<{ html: string; buttons: CopyButton[][] }> {
  const copy = await loadNotificationCopy();
  const prefs = await loadNotificationPrefs(input.userId);
  const rows = NOTIFICATION_KEYS.map((key) => {
    const state = prefs[key] ? notificationLabel(copy, "on") : notificationLabel(copy, "off");
    return `<tr><td>${notificationLabel(copy, key)}</td><td>${state}</td></tr>`;
  }).join("");
  const html = [
    `<h3>Me › Settings › Notifications</h3>`,
    `<p>${notificationLabel(copy, "intro")}</p>`,
    `<table bordered striped><tr><th>Alert</th><th>Status</th></tr>${rows}</table>`,
    `<details><summary>How these alerts work</summary><p>New signals, TP or SL hits, market open, VIP expiry, and promos can each be switched. Choices are stored on your desk prefs.</p></details>`,
  ].join("");
  const buttons: CopyButton[][] = NOTIFICATION_KEYS.map((key) => {
    const state = prefs[key] ? notificationLabel(copy, "on") : notificationLabel(copy, "off");
    return [{ text: `${state} · ${notificationLabel(copy, key)}`, callback_data: CALLBACK[key] }];
  });
  return { html, buttons };
}

export function notificationKeyFromCallback(data: string): (typeof NOTIFICATION_KEYS)[number] | null {
  const found = Object.entries(CALLBACK).find(([, callback]) => callback === data);
  return (found?.[0] as (typeof NOTIFICATION_KEYS)[number] | undefined) ?? null;
}
