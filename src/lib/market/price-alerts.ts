import type { Bot } from "grammy";
import { sendRichDesk } from "@/copy/sendRich";
import { formatPrice } from "@/lib/bot/format";
import { sql } from "@/lib/db";

type AlertRow = { id: string; direction: string; price: string; telegram_user_id: string | null; is_blocked: boolean };

/**
 * Fires every active alert the quote has crossed and tells its owner. The alert is claimed
 * before the message goes out, so an overlapping tick cannot send it twice.
 */
export async function triggerPriceAlerts(bot: Bot | null, mid: number): Promise<{ triggered: number; notified: number }> {
  if (!Number.isFinite(mid)) return { triggered: 0, notified: 0 };
  const alerts = await sql<AlertRow>(
    `select p.id::text as id, p.direction, p.price::text as price, a.telegram_user_id::text as telegram_user_id, u.is_blocked
     from price_alerts p
     join users u on u.id = p.user_id
     left join telegram_accounts a on a.user_id = p.user_id
     where p.is_active = true`,
  );
  let triggered = 0;
  let notified = 0;
  for (const alert of alerts) {
    const price = Number(alert.price);
    if (!(alert.direction === "above" ? mid >= price : mid <= price)) continue;
    const claimed = await sql<{ id: string }>(
      "update price_alerts set is_active = false, triggered_at = now() where id = $1 and is_active = true returning id",
      [alert.id],
    );
    if (!claimed.length) continue;
    triggered += 1;
    const chatId = Number(alert.telegram_user_id);
    if (!bot || alert.is_blocked || !Number.isSafeInteger(chatId) || chatId <= 0) continue;
    const sent = await sendRichDesk(bot, chatId, {
      situation: "alerts.triggered",
      values: { alert_condition: alert.direction, alert_price: formatPrice(price), price: formatPrice(mid) },
      fallbackHtml: `<h3>{e:alert} Price alert</h3><p>Gold is now <b>${formatPrice(mid)}</b>.</p><blockquote>Your alert: ${alert.direction === "above" ? "above" : "below"} ${formatPrice(price)}</blockquote><footer>This alert is now off. Send /alert to set a new one.</footer>`,
      buttons: [
        [{ text: "Live price", callback_data: "mkt:price", icon_key: "gold", style: "primary" }],
        [{ text: "My alerts", callback_data: "sig:alerts", icon_key: "alert" }, { text: "Home", callback_data: "nav:home", icon_key: "home" }],
      ],
    }).catch(() => null);
    if (sent) notified += 1;
  }
  return { triggered, notified };
}
