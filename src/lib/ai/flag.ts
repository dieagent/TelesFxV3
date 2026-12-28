import { sql, sqlOne } from "@/lib/db";
import { aiConfigured } from "@/lib/ai/config";

export async function isAiEnabled(): Promise<boolean> {
  if (!aiConfigured()) return false;
  try {
    const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'ai_enabled'");
    return row?.value === true;
  } catch {
    return false;
  }
}

export async function setAiEnabled(enabled: boolean, actorTelegramId: number): Promise<void> {
  await sql(
    `insert into system_settings (key, value, updated_at) values ('ai_enabled', $1::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [JSON.stringify(enabled)],
  );
  await sql("insert into audit_logs (actor_telegram_id, action, detail) values ($1,$2,$3::jsonb)", [
    actorTelegramId,
    "ai_enabled",
    JSON.stringify({ enabled }),
  ]);
}
