import { InlineKeyboard } from "grammy";
import { escapeHtml } from "@/lib/bot/format";
import { loadNotificationCopy, notificationLabel } from "@/notifications/copy";
import { loadNotificationPrefs } from "@/notifications/store";
import { NOTIFICATION_KEYS, type NotificationPrefs } from "@/notifications/types";

export type NotificationScreen = {
  html: string;
  keyboard: InlineKeyboard;
  buttons: string[];
};

function toggleLabel(copy: Record<string, string>, prefs: NotificationPrefs, key: (typeof NOTIFICATION_KEYS)[number]): string {
  const state = prefs[key] ? notificationLabel(copy, "on") : notificationLabel(copy, "off");
  return `${state} · ${notificationLabel(copy, key)}`;
}

export async function buildNotificationScreen(userId: string): Promise<NotificationScreen> {
  const copy = await loadNotificationCopy();
  let prefs: NotificationPrefs;
  try {
    prefs = await loadNotificationPrefs(userId);
  } catch {
    return {
      html: `<h2>${escapeHtml(notificationLabel(copy, "title"))}</h2><p>${escapeHtml(notificationLabel(copy, "error"))}</p>`,
      keyboard: new InlineKeyboard().text(notificationLabel(copy, "home"), "menu:home"),
      buttons: [notificationLabel(copy, "home")],
    };
  }

  const rows = NOTIFICATION_KEYS.map((key) => {
    const state = prefs[key] ? notificationLabel(copy, "on") : notificationLabel(copy, "off");
    return `<tr><td>${escapeHtml(notificationLabel(copy, key))}</td><td>${escapeHtml(state)}</td></tr>`;
  }).join("");

  const html = [
    `<h2>${escapeHtml(notificationLabel(copy, "title"))}</h2>`,
    `<p>${escapeHtml(notificationLabel(copy, "intro"))}</p>`,
    `<table bordered striped><tr><th>Alert</th><th>Status</th></tr>${rows}</table>`,
    `<details><summary>How these alerts work</summary><p>New signals cover published setups. TP and SL hits cover results. Market open fires when a session starts. VIP expiry uses the stored reminder window. Promos cover owner broadcasts.</p></details>`,
    `<hr/>`,
    `<p>Tap a row to switch it on or off.</p>`,
  ].join("");

  const keyboard = new InlineKeyboard();
  const buttons: string[] = [];
  for (const key of NOTIFICATION_KEYS) {
    const label = toggleLabel(copy, prefs, key);
    keyboard.text(label, `ns:t:${key}`).row();
    buttons.push(label);
  }
  keyboard.text(notificationLabel(copy, "back"), "menu:home").text(notificationLabel(copy, "home"), "menu:home");
  buttons.push(notificationLabel(copy, "back"), notificationLabel(copy, "home"));
  return { html, keyboard, buttons };
}
