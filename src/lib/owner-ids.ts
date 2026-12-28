import { createHash, randomBytes } from "node:crypto";
import { env, ownerIds as envOwnerIds } from "@/lib/config";
import { sql, sqlOne } from "@/lib/db";

let cached = new Set<number>();
let loadedAt = 0;

function parseIds(value: unknown): number[] {
  if (Array.isArray(value)) {
    return value.map((item) => Number(item)).filter((id) => Number.isFinite(id));
  }
  if (typeof value === "string") {
    return value.split(",").map((part) => Number(part.trim())).filter((id) => Number.isFinite(id));
  }
  if (typeof value === "number" && Number.isFinite(value)) return [value];
  return [];
}

export async function refreshOwnerIds(): Promise<Set<number>> {
  const ids = new Set(envOwnerIds());
  try {
    const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'owner_telegram_ids'");
    for (const id of parseIds(row?.value)) ids.add(id);
  } catch {
    // Database may be unavailable during boot. Env ids still apply.
  }
  cached = ids;
  loadedAt = Date.now();
  return cached;
}

export async function isOwnerId(telegramUserId: number | undefined): Promise<boolean> {
  if (!telegramUserId) return false;
  if (Date.now() - loadedAt > 15_000) await refreshOwnerIds();
  return cached.has(telegramUserId) || envOwnerIds().has(telegramUserId);
}

export async function rememberOwnerId(telegramUserId: number): Promise<void> {
  const ids = await refreshOwnerIds();
  ids.add(telegramUserId);
  cached = ids;
  await sql(
    `insert into system_settings (key, value, updated_at) values ('owner_telegram_ids', $1::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [JSON.stringify([...ids])],
  );
}

function hashClaim(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

export async function ensureOwnerClaimCode(): Promise<string | null> {
  const existingOwner = await refreshOwnerIds();
  if (existingOwner.size > 0) return null;
  const current = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'owner_claim_hash'");
  if (typeof current?.value === "string" && current.value) return null;
  const code = randomBytes(4).toString("hex");
  await sql(
    `insert into system_settings (key, value, updated_at) values ('owner_claim_hash', $1::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [JSON.stringify(hashClaim(code))],
  );
  console.log(`Owner claim code: ${code}. Send /claim ${code} to the bot.`);
  return code;
}

export async function claimOwner(telegramUserId: number, code: string): Promise<boolean> {
  const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'owner_claim_hash'");
  if (typeof row?.value !== "string" || row.value !== hashClaim(code.trim())) return false;
  await rememberOwnerId(telegramUserId);
  await sql("delete from system_settings where key = 'owner_claim_hash'");
  return true;
}

export async function storedChatId(key: "signal_channel_id" | "owner_log_group_id"): Promise<string | null> {
  const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = $1", [key]);
  if (typeof row?.value === "string" && row.value.trim()) return row.value.trim();
  if (typeof row?.value === "number") return String(row.value);
  const fromEnv = env(key === "signal_channel_id" ? "SIGNAL_CHANNEL_ID" : "OWNER_LOG_GROUP_ID");
  return fromEnv || null;
}

export async function rememberChatId(key: "signal_channel_id" | "owner_log_group_id", chatId: string): Promise<void> {
  const existing = await storedChatId(key);
  if (existing) return;
  await sql(
    `insert into system_settings (key, value, updated_at) values ($1, $2::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, JSON.stringify(chatId)],
  );
}
