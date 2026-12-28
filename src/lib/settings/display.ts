import { sql, sqlOne } from "@/lib/db";
import { DEFAULT_DISPLAY_TIMEZONE, isValidTimeZone, resolveTimeZone } from "@/lib/format/time";

export const DISPLAY_TIMEZONE_KEY = "display_timezone";

function asTimeZone(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "timeZone" in value && typeof (value as { timeZone: unknown }).timeZone === "string") {
    return (value as { timeZone: string }).timeZone;
  }
  return null;
}

export async function loadDisplayTimeZone(): Promise<string> {
  try {
    const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = $1", [DISPLAY_TIMEZONE_KEY]);
    return resolveTimeZone(asTimeZone(row?.value) ?? DEFAULT_DISPLAY_TIMEZONE);
  } catch {
    return DEFAULT_DISPLAY_TIMEZONE;
  }
}

export async function setDisplayTimeZone(timeZone: string, actorTelegramId?: number): Promise<string> {
  if (!isValidTimeZone(timeZone)) {
    throw new Error(`Unsupported timezone ${timeZone}`);
  }
  await sql(
    `insert into system_settings (key, value, updated_at) values ($1, $2::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [DISPLAY_TIMEZONE_KEY, JSON.stringify(timeZone)],
  );
  if (actorTelegramId) {
    await sql("insert into audit_logs (actor_telegram_id, action, detail) values ($1,$2,$3::jsonb)", [
      actorTelegramId,
      "display_timezone",
      JSON.stringify({ timeZone }),
    ]);
  }
  return timeZone;
}
