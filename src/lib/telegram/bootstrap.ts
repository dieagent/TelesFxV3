import { allowedUpdatesFromHandlers } from "@/lib/bot/events";
import { getBot, resetBot } from "@/lib/bot/bot";
import { resolveBotToken } from "@/lib/telegram/token";
import { sql, sqlOne } from "@/lib/db";
import { ownerLogGroupId } from "@/lib/owner-log";
import { refreshOwnerIds } from "@/lib/owner-ids";
import { webhookSecretConfigured } from "@/lib/telegram/webhook-auth";
import { redactSecrets, safeErrorMessage } from "@/lib/telegram/redact";
import { storeBotToken } from "@/lib/telegram/token";

const RATE_LIMIT = 5;
const RATE_WINDOW = "1 hour";

export type BootstrapResult = {
  status: number;
  body: Record<string, unknown>;
};

export function expectedBotId(): string {
  return process.env.TELEGRAM_BOT_ID?.trim() || "9170219213";
}

export function expectedBotUsername(): string {
  return process.env.TELEGRAM_BOT_USERNAME?.trim() || "TelesFxV3bot";
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded.slice(0, 80);
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 80);
  return "unknown";
}

export async function bootstrapTelegram(request: Request): Promise<BootstrapResult> {
  const ip = clientIp(request);
  try {
    if (await rateLimited(ip)) {
      await recordAttempt(ip, "rate_limited");
      return { status: 429, body: { ok: false, error: "rate_limited" } };
    }

    const parsed = await readBody(request);
    if (!parsed.ok) {
      await recordAttempt(ip, "invalid_body");
      return { status: 400, body: { ok: false, error: "invalid_body" } };
    }

    const identity = await verifyBotToken(parsed.token);
    if (!identity.ok) {
      await recordAttempt(ip, identity.reason);
      return { status: identity.status, body: { ok: false, error: identity.reason } };
    }

    await storeBotToken(parsed.token);
    resetBot();

    const webhook = await configureBot(parsed.token);
    let smoke: Record<string, boolean> | undefined;
    if (parsed.smokeTest) {
      smoke = await sendSmokeTest(parsed.token);
    }

    await recordAttempt(ip, webhook.webhookSet ? "accepted" : "webhook_failed");
    return {
      status: webhook.webhookSet ? 200 : 502,
      body: {
        ok: webhook.webhookSet,
        webhookSet: webhook.webhookSet,
        botUsername: identity.username,
        ...(smoke ? { smoke } : {}),
      },
    };
  } catch (error) {
    await recordAttempt(ip, "error").catch(() => undefined);
    return { status: 500, body: { ok: false, error: safeErrorMessage(error) } };
  }
}

async function readBody(request: Request): Promise<{ ok: true; token: string; smokeTest: boolean } | { ok: false }> {
  let raw = "";
  try {
    raw = await request.text();
    const body = JSON.parse(raw) as { token?: unknown; smokeTest?: unknown };
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!token || token.length > 200) return { ok: false };
    return { ok: true, token, smokeTest: body.smokeTest === true };
  } catch {
    return { ok: false };
  } finally {
    raw = "";
  }
}

async function verifyBotToken(token: string): Promise<
  { ok: true; username: string } | { ok: false; status: number; reason: string }
> {
  const expectedId = expectedBotId();
  if (!token.startsWith(`${expectedId}:`)) {
    return { ok: false, status: 403, reason: "wrong_bot" };
  }
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/getMe`, { method: "GET" });
    const payload = (await response.json()) as {
      ok?: boolean;
      result?: { id?: number; username?: string; is_bot?: boolean };
    };
    const id = payload.result?.id;
    const username = payload.result?.username ?? "";
    if (!response.ok || !payload.ok || !payload.result?.is_bot) {
      return { ok: false, status: 401, reason: "token_rejected" };
    }
    if (String(id) !== expectedId || username.toLowerCase() !== expectedBotUsername().toLowerCase()) {
      return { ok: false, status: 403, reason: "wrong_bot" };
    }
    return { ok: true, username };
  } catch (error) {
    const message = redactSecrets(error instanceof Error ? error.message : "telegram_unreachable");
    if (message.includes(token)) return { ok: false, status: 502, reason: "telegram_unreachable" };
    return { ok: false, status: 502, reason: "telegram_unreachable" };
  }
}

async function telegramCall(token: string, method: string, body?: Record<string, unknown>): Promise<boolean> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    const payload = (await response.json()) as { ok?: boolean };
    return Boolean(response.ok && payload.ok);
  } catch {
    return false;
  }
}

async function configureBot(token: string): Promise<{ webhookSet: boolean }> {
  if (!webhookSecretConfigured()) return { webhookSet: false };
  const base = process.env.PUBLIC_BASE_URL?.trim();
  if (!base) return { webhookSet: false };
  await resolveBotToken();
  getBot();
  const allowed = allowedUpdatesFromHandlers();
  const webhookSet = await telegramCall(token, "setWebhook", {
    url: `${base.replace(/\/$/, "")}/api/telegram/webhook`,
    secret_token: process.env.TELEGRAM_WEBHOOK_SECRET?.trim(),
    allowed_updates: allowed,
  });
  if (!webhookSet) return { webhookSet: false };
  await telegramCall(token, "setMyCommands", {
    commands: [
      { command: "start", description: "Open the desk" },
      { command: "menu", description: "Main menu" },
      { command: "alert", description: "Create a price alert" },
    ],
  });
  await telegramCall(token, "setChatMenuButton", { menu_button: { type: "commands" } });
  await telegramCall(token, "setMySettings", {
    has_topics_enabled: false,
    has_topic_sidebar: false,
    allows_users_to_create_topics: false,
  });
  return { webhookSet: true };
}

async function sendSmokeTest(token: string): Promise<Record<string, boolean>> {
  const owners = [...(await refreshOwnerIds())];
  const ownerId = owners[0] ?? 7049127887;
  const logGroup = (await ownerLogGroupId()) || "-1005813052240";
  return {
    ownerHello: await telegramCall(token, "sendMessage", {
      chat_id: ownerId,
      text: "Hello. Teles Fx V3 is online. Signal publication is off.",
    }),
    logOnline: await telegramCall(token, "sendMessage", {
      chat_id: logGroup,
      text: "[health] Bot online. Signal publication is off.",
    }),
  };
}

async function rateLimited(ip: string): Promise<boolean> {
  const row = await sqlOne<{ n: string }>(
    `select count(*)::text as n from bootstrap_attempts
      where ip = $1 and attempted_at > now() - $2::interval`,
    [ip, RATE_WINDOW],
  );
  return Number(row?.n ?? "0") >= RATE_LIMIT;
}

async function recordAttempt(ip: string, outcome: string): Promise<void> {
  await sql("insert into bootstrap_attempts (ip, outcome) values ($1, $2)", [ip, outcome]);
}
