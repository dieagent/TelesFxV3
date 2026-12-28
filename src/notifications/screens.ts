import { InlineKeyboard } from "grammy";
import { escapeHtml } from "@/lib/bot/format";
import { notificationSettingsScreen } from "@/owner-panel/notifications";
import { loadNotificationCopy, notificationLabel } from "@/notifications/copy";

export type NotificationScreen = {
  html: string;
  keyboard: InlineKeyboard;
  buttons: string[];
};

export async function buildNotificationScreen(userId: string): Promise<NotificationScreen> {
  const copy = await loadNotificationCopy();
  try {
    const linked = await notificationSettingsScreen({ userId });
    const keyboard = new InlineKeyboard();
    const buttons: string[] = [];
    for (const row of linked.buttons) {
      for (const button of row) {
        keyboard.text(button.text, button.callback_data ?? "ns:home");
        buttons.push(button.text);
      }
      keyboard.row();
    }
    keyboard.text(notificationLabel(copy, "back"), "set:notify").text(notificationLabel(copy, "home"), "nav:home");
    buttons.push(notificationLabel(copy, "back"), notificationLabel(copy, "home"));
    return { html: linked.html, keyboard, buttons };
  } catch {
    return {
      html: `<h2>${escapeHtml(notificationLabel(copy, "title"))}</h2><p>${escapeHtml(notificationLabel(copy, "error"))}</p>`,
      keyboard: new InlineKeyboard().text(notificationLabel(copy, "home"), "nav:home"),
      buttons: [notificationLabel(copy, "home")],
    };
  }
}
