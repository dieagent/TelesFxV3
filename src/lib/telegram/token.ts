import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { sql, sqlOne } from "@/lib/db";

const CACHE_MS = 5 * 60 * 1000;
const SECRET_NAME = "telegram_bot_token";

type TokenCache = { token: string; expiresAt: number };

const memory = globalThis as unknown as { telesBotToken?: TokenCache | null };

export function envBotToken(): string {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
}

export function cachedBotToken(): string {
  const fromEnv = envBotToken();
  if (fromEnv) return fromEnv;
  const cached = memory.telesBotToken;
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  return "";
}

export function rememberBotToken(token: string): void {
  memory.telesBotToken = { token, expiresAt: Date.now() + CACHE_MS };
}

export function clearBotTokenCache(): void {
  memory.telesBotToken = null;
}

export async function resolveBotToken(): Promise<string> {
  const fromEnv = envBotToken();
  if (fromEnv) return fromEnv;
  const cached = cachedBotToken();
  if (cached) return cached;
  const stored = await loadStoredBotToken();
  if (!stored) {
    clearBotTokenCache();
    return "";
  }
  rememberBotToken(stored);
  return stored;
}

export async function telegramConfigured(): Promise<boolean> {
  return Boolean(await resolveBotToken());
}

export async function storeBotToken(token: string): Promise<"vault" | "aes"> {
  try {
    await sql("select public.store_telegram_bot_token($1)", [token]);
    rememberBotToken(token);
    return "vault";
  } catch {
    await storeAesToken(token);
    rememberBotToken(token);
    return "aes";
  }
}

async function loadStoredBotToken(): Promise<string> {
  try {
    const row = await sqlOne<{ token: string | null }>("select public.read_telegram_bot_token() as token");
    if (row?.token?.trim()) return row.token.trim();
  } catch {
    // Vault helpers are absent in local Postgres. Fall through to the encrypted row.
  }
  return readAesToken();
}

function encryptionKey(): Buffer {
  const secret = process.env.CRON_SECRET?.trim() || process.env.DASHBOARD_SECRET?.trim() || "";
  if (!secret) throw new Error("token encryption key is not configured");
  return Buffer.from(hkdfSync("sha256", secret, "teles-fx-v3", "telegram-bot-token", 32));
}

async function storeAesToken(token: string): Promise<void> {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  await sql(
    `insert into encrypted_secrets (name, ciphertext, iv, tag, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (name) do update
       set ciphertext = excluded.ciphertext, iv = excluded.iv, tag = excluded.tag, updated_at = now()`,
    [SECRET_NAME, ciphertext.toString("base64"), iv.toString("base64"), tag.toString("base64")],
  );
}

async function readAesToken(): Promise<string> {
  const row = await sqlOne<{ ciphertext: string; iv: string; tag: string }>(
    "select ciphertext, iv, tag from encrypted_secrets where name = $1",
    [SECRET_NAME],
  );
  if (!row) return "";
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(row.iv, "base64"));
  decipher.setAuthTag(Buffer.from(row.tag, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(row.ciphertext, "base64")), decipher.final()]);
  return plain.toString("utf8");
}
