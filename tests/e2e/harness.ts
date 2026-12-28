import { POST as webhookPost } from "@/app/api/telegram/webhook/route";
import { getBotAsync, resetBot } from "@/lib/bot/bot";
import { bindTransportBot } from "@/lib/telegram/transport";
import { sql } from "@/lib/db";
import { acceptRisk, upsertTelegramUser } from "@/lib/users";
import { inspectCalls, inspectNavigation, dedupeBugs, type Bug } from "./invariants";
import { installMarketMock, restoreMarketMock } from "./market-mock";
import {
  installTelegramMock,
  resetTelegramMock,
  telegramCalls,
  type TelegramCall,
} from "./telegram-mock";
import {
  callbackUpdate,
  OWNER,
  textUpdate,
  USER,
  type TgUser,
} from "./updates";

export const E2E_ENV = {
  TELEGRAM_BOT_TOKEN: "123456:e2e-test-token",
  TELEGRAM_WEBHOOK_SECRET: "e2e-webhook-secret",
  TELEGRAM_BOT_USERNAME: "telesfxbot",
  OWNER_TELEGRAM_IDS: "42",
  SIGNAL_CHANNEL_ID: "-100400500",
  VIP_CHANNEL_ID: "-100111222",
  OWNER_LOG_GROUP_ID: "-100200300",
  PUBLIC_BASE_URL: "https://example.test",
  CRON_SECRET: "e2e-cron",
};

export type HarnessResult = {
  status: number;
  body: string;
  calls: TelegramCall[];
  error: string | null;
  bugs: Bug[];
};

let mockInstalled = false;
const collected: Bug[] = [];

export function collectedBugs(): Bug[] {
  return collected;
}

export function rememberBugs(bugs: Bug[]): void {
  collected.push(...bugs);
}

export function resetCollectedBugs(): void {
  collected.length = 0;
}

function applyEnv(extra: Record<string, string | undefined> = {}): void {
  for (const [key, value] of Object.entries({ ...E2E_ENV, ...extra })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  delete process.env.DATABASE_URL;
  delete process.env.GROQ_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  process.env.VITEST = "true";
}

export async function bootHarness(options: { ai?: boolean } = {}): Promise<void> {
  applyEnv();
  if (options.ai) {
    process.env.GROQ_API_KEY = "e2e-groq-key";
    await sql(
      `insert into system_settings (key, value, updated_at) values ('ai_enabled', 'true'::jsonb, now())
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
    );
  } else {
    await sql(
      `insert into system_settings (key, value, updated_at) values ('ai_enabled', 'false'::jsonb, now())
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
    );
  }
  installMarketMock();
  resetTelegramMock();
  resetBot();
  await sql("delete from telegram_updates").catch(() => undefined);
  mockInstalled = false;
  const bot = await getBotAsync();
  bindTransportBot(bot);
  installTelegramMock(bot);
  mockInstalled = true;
  await bot.init();
  resetTelegramMock();
}

export async function shutdownHarness(): Promise<void> {
  restoreMarketMock();
}

export async function postUpdate(update: Record<string, unknown>, repro: string[]): Promise<HarnessResult> {
  resetTelegramMock();
  let status = 0;
  let body = "";
  let error: string | null = null;
  try {
    const response = await webhookPost(
      new Request("https://example.test/api/telegram/webhook", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-telegram-bot-api-secret-token": E2E_ENV.TELEGRAM_WEBHOOK_SECRET,
        },
        body: JSON.stringify(update),
      }),
    );
    status = response.status;
    body = await response.text();
  } catch (caught) {
    error = caught instanceof Error ? caught.stack ?? caught.message : String(caught);
  }
  const calls = telegramCalls().slice();
  const callback = update.callback_query as { id?: string } | undefined;
  const chat =
    (update.message as { chat?: { type?: string; id?: number } } | undefined)?.chat ??
    (update.callback_query as { message?: { chat?: { type?: string; id?: number } } } | undefined)?.message?.chat;
  const bugs = inspectCalls({
    calls,
    updateKind: Object.keys(update).filter((key) => key !== "update_id").join(","),
    callbackQueryId: callback?.id,
    privateChat: chat?.type === "private" || (typeof chat?.id === "number" && chat.id > 0),
    repro,
  });
  bugs.push(
    ...inspectNavigation({
      calls,
      fromCallback: Boolean(callback),
      repro,
    }),
  );
  if (error || status >= 500) {
    bugs.push({
      id: `thrown:${repro.join(">")}`,
      title: "Webhook handler threw or returned 5xx",
      area: "handler",
      isolated: true,
      repro,
      detail: error ?? `status ${status} body ${body}`,
    });
  }
  const unique = dedupeBugs(bugs);
  rememberBugs(unique);
  return { status, body, calls, error, bugs: unique };
}

export async function sendText(user: TgUser, text: string, repro: string[] = [text]): Promise<HarnessResult> {
  return postUpdate(textUpdate({ user, text }), repro);
}

export async function press(
  user: TgUser,
  data: string,
  options: { old?: boolean; messageId?: number; repro?: string[] } = {},
): Promise<HarnessResult> {
  return postUpdate(
    callbackUpdate({ user, data, old: options.old, messageId: options.messageId }),
    options.repro ?? [`callback ${data}`],
  );
}

export async function onboard(user: TgUser = USER): Promise<void> {
  await sendText(user, "/start", ["/start"]);
  await press(user, "ob:risk:accept", { repro: ["/start", "ob:risk:accept"] });
  const stored = await upsertTelegramUser({
    telegramUserId: user.id,
    firstName: user.first_name,
    username: user.username,
  });
  if (!stored.risk_accepted_at) await acceptRisk(stored.id);
}

function buttonLabel(text: unknown): string {
  if (typeof text === "string") return text;
  if (Array.isArray(text)) return text.map((part) => buttonLabel(part)).join("");
  if (text && typeof text === "object" && "text" in text) return buttonLabel((text as { text: unknown }).text);
  return "";
}

export function callbackButtons(calls: TelegramCall[]): Array<{ text: string; data: string }> {
  const found: Array<{ text: string; data: string }> = [];
  const seen = new Set<string>();
  const push = (text: string, data: string) => {
    const key = `${text}|${data}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ text, data });
  };
  for (const call of calls) {
    const markup = call.payload.reply_markup as { inline_keyboard?: Array<Array<{ text?: string; callback_data?: string }>> } | undefined;
    for (const row of markup?.inline_keyboard ?? []) {
      for (const button of row) {
        if (button.callback_data) push(button.text ?? "", button.callback_data);
      }
    }
    const rich = call.payload.rich_message as { html?: string; blocks?: unknown[] } | undefined;
    const html = [rich?.html, call.payload.text, call.payload.caption].filter((part) => typeof part === "string").join("\n");
    for (const match of html.matchAll(/<tg-button(?!-row)\b([^>]*)>([\s\S]*?)<\/tg-button>/gi)) {
      const attrs = match[1] ?? "";
      const data = attrs.match(/\b(?:data|callback_data)="([^"]+)"/)?.[1];
      if (data) push(match[2]?.replace(/<[^>]+>/g, "") ?? "", data);
    }
    for (const block of rich?.blocks ?? []) {
      if (!block || typeof block !== "object") continue;
      const item = block as { type?: string; buttons?: Array<{ text?: unknown; callback_data?: string }> };
      if (item.type !== "buttons" || !Array.isArray(item.buttons)) continue;
      for (const button of item.buttons) {
        if (button.callback_data) push(buttonLabel(button.text), button.callback_data);
      }
    }
  }
  return found;
}

export function lastBotMessageId(calls: TelegramCall[]): number | undefined {
  for (let i = calls.length - 1; i >= 0; i -= 1) {
    const call = calls[i];
    if (call.method.startsWith("send") || call.method.startsWith("edit")) {
      const id = Number((call as TelegramCall & { resultId?: number }).payload.message_id);
      if (Number.isFinite(id)) return id;
    }
  }
  return undefined;
}

export async function crawlFromStart(user: TgUser, options: { owner?: boolean; maxPresses?: number } = {}): Promise<{
  screens: number;
  pressed: string[];
  dead: string[];
  bugs: Bug[];
}> {
  const maxPresses = options.maxPresses ?? 80;
  const start = await sendText(user, "/start", [options.owner ? "owner /start" : "/start"]);
  const queue: Array<{ data: string; path: string[] }> = callbackButtons(start.calls).map((button) => ({
    data: button.data,
    path: ["/start", button.data],
  }));
  const seen = new Set<string>();
  const pressed: string[] = [];
  const dead: string[] = [];
  const bugs: Bug[] = [...start.bugs];
  let screens = 1;

  while (queue.length && pressed.length < maxPresses) {
    const next = queue.shift()!;
    if (seen.has(next.data)) continue;
    seen.add(next.data);
    const result = await press(user, next.data, { repro: next.path });
    pressed.push(next.data);
    screens += 1;
    bugs.push(...result.bugs);
    const produced = result.calls.filter((call) => call.method.startsWith("send") || call.method.startsWith("edit"));
    if (!produced.length) dead.push(next.data);
    for (const button of callbackButtons(result.calls)) {
      if (!seen.has(button.data)) queue.push({ data: button.data, path: [...next.path, button.data] });
    }
  }

  for (const data of dead) {
    bugs.push({
      id: `dead:${data}`,
      title: "Callback button produced no screen update",
      area: "nav",
      isolated: false,
      repro: ["/start", `press ${data}`],
      detail: `Pressing ${data} answered the callback but sent or edited nothing visible`,
    });
  }

  rememberBugs(bugs);
  return { screens, pressed, dead, bugs: dedupeBugs(bugs) };
}

export async function seedCommercialDefaults(): Promise<void> {
  await sql("update subscription_plans set stars_price = 1, is_active = true where code in ('vip_30d','one_off')");
  await sql("update subscription_plans set duration_days = 30 where code = 'vip_30d'");
  await sql("update commission_rules set percent = 10, hold_days = 0, is_active = true where plan_code = 'vip_30d'");
  await sql(
    `insert into system_settings (key, value, updated_at) values
      ('min_payout_stars', '1'::jsonb, now()),
      ('commission_hold_days', '0'::jsonb, now()),
      ('commission_percent', '10'::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
  );
}

export { OWNER, USER };
