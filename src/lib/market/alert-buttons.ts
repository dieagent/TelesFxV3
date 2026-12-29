import { sql, sqlOne } from "@/lib/db";

export type AlertSide = "above" | "below";
export type AlertChoice = { side: AlertSide; price: number };
const DISTANCES = [10, 25, 50, 100];
export const MAX_ACTIVE_ALERTS = 10;

/** Round levels around the live price, so one tap is enough and nobody has to type a number. */
export function alertChoices(mid: number): AlertChoice[] {
  const levels = (side: AlertSide) => {
    const sign = side === "above" ? 1 : -1;
    const prices = DISTANCES.map((distance) => Math.round((mid + sign * distance) / 5) * 5);
    return [...new Set(prices)].filter((price) => price > 0 && (price - mid) * sign > 0).map((price) => ({ side, price }));
  };
  return Number.isFinite(mid) && mid > 0 ? [...levels("above"), ...levels("below")] : [];
}

export function parseAlertChoice(data: string): AlertChoice | null {
  const match = data.match(/^alp:set:(above|below):(\d{1,6}(?:\.\d{1,2})?)$/);
  return match && Number(match[2]) > 0 ? { side: match[1] as AlertSide, price: Number(match[2]) } : null;
}

export type SaveAlertResult = "saved" | "exists" | "crossed" | "full";

export async function savePriceAlert(userId: string, choice: AlertChoice, mid: number | null): Promise<SaveAlertResult> {
  // An old button may offer a level that gold has already passed; that alert would fire at once.
  if (mid !== null && (choice.side === "above" ? mid >= choice.price : mid <= choice.price)) return "crossed";
  const active = await sql<{ direction: string; price: string }>(
    "select direction, price::text as price from price_alerts where user_id = $1 and is_active = true",
    [userId],
  );
  if (active.some((row) => row.direction === choice.side && Number(row.price) === choice.price)) return "exists";
  if (active.length >= MAX_ACTIVE_ALERTS) return "full";
  const instrument = await sqlOne<{ id: string }>("select id from instruments where symbol = 'XAUUSD'");
  if (!instrument) throw new Error("instrument missing");
  await sql("insert into price_alerts (user_id, instrument_id, direction, price) values ($1,$2,$3,$4)", [
    userId,
    instrument.id,
    choice.side,
    choice.price,
  ]);
  return "saved";
}

/** Only the member's own alert, and only one that has not fired yet. */
export async function removePriceAlert(userId: string, alertId: string): Promise<boolean> {
  if (!/^\d{1,18}$/.test(alertId)) return false;
  const rows = await sql("delete from price_alerts where id = $1 and user_id = $2 and is_active = true returning id", [alertId, userId]);
  return rows.length > 0;
}
