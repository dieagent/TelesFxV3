import type { Bot, Context } from "grammy";
import { upsertTelegramUser } from "@/lib/users";
import { presentNotificationScreen } from "@/notifications/present";
import { buildNotificationScreen } from "@/notifications/screens";
import { toggleNotificationPref } from "@/notifications/store";
import { NOTIFICATION_KEYS, type NotificationKey } from "@/notifications/types";
import { notificationKeyFromCallback, notificationSettingsScreen } from "@/owner-panel/notifications";

export { notificationSettingsScreen };

export { filterTelegramIds, loadNotificationPrefs, telegramUserWants, toggleNotificationPref, userWantsNotification } from "@/notifications/store";
export { formatIst } from "@/notifications/time";
export { maybeNotifyMarketOpen } from "@/notifications/market-open";

async function userFromCtx(ctx: Context) {
  if (!ctx.from) throw new Error("missing telegram user");
  return upsertTelegramUser({
    telegramUserId: ctx.from.id,
    username: ctx.from.username,
    firstName: ctx.from.first_name,
    lastName: ctx.from.last_name,
    languageCode: ctx.from.language_code,
    isPremium: ctx.from.is_premium,
  });
}

/** Entry the navigation module can call from Me › Settings. */
export async function showNotificationSettings(bot: Bot, ctx: Context): Promise<void> {
  const user = await userFromCtx(ctx);
  const screen = await buildNotificationScreen(user.id);
  await presentNotificationScreen(bot, ctx, screen);
}

export function registerNotificationSettings(bot: Bot): void {
  bot.command("notifications", async (ctx) => {
    await showNotificationSettings(bot, ctx);
  });

  bot.on("callback_query:data", async (ctx, next) => {
    const data = ctx.callbackQuery.data;
    const notifyKey = notificationKeyFromCallback(data);
    if (data !== "ns:home" && !data.startsWith("ns:") && !notifyKey) return next();
    await ctx.answerCallbackQuery();
    if (data === "ns:home") {
      await showNotificationSettings(bot, ctx);
      return;
    }
    const user = await userFromCtx(ctx);
    if (notifyKey) {
      await toggleNotificationPref(user.id, notifyKey);
      const { openScreen } = await import("@/lib/nav/open");
      await openScreen(bot, ctx, "settings.notify", { userId: user.id });
      return;
    }
    if (data.startsWith("ns:t:")) {
      const key = data.slice(5) as NotificationKey;
      if (!NOTIFICATION_KEYS.includes(key)) {
        await showNotificationSettings(bot, ctx);
        return;
      }
      await toggleNotificationPref(user.id, key);
      await showNotificationSettings(bot, ctx);
    }
  });
}
