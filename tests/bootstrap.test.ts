import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/telegram/bootstrap/route";
import { sql, sqlOne } from "@/lib/db";
import { redactSecrets } from "@/lib/telegram/redact";
import { clearBotTokenCache, resolveBotToken } from "@/lib/telegram/token";
import { resetBot } from "@/lib/bot/bot";

const TOKEN = "9170219213:AA-test-token-value-not-real-0001";
const OTHER = "1000000001:AA-other-bot-token-value-0002";

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearBotTokenCache();
  resetBot();
  delete process.env.TELEGRAM_BOT_TOKEN;
  await sql("delete from bootstrap_attempts");
  await sql("delete from encrypted_secrets where name = 'telegram_bot_token'");
});

function request(body: unknown, ip: string): Request {
  return new Request("https://example.test/api/telegram/bootstrap", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

describe("telegram bootstrap", () => {
  it("rejects a token for a different bot id", async () => {
    process.env.CRON_SECRET = "test-cron-secret";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request({ token: OTHER }, "203.0.113.10"));
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body).toEqual({ ok: false, error: "wrong_bot" });
    expect(JSON.stringify(body)).not.toContain(OTHER);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await resolveBotToken()).toBe("");
  });

  it("rejects getMe results whose id or username do not match", async () => {
    process.env.CRON_SECRET = "test-cron-secret";
    process.env.TELEGRAM_BOT_ID = "9170219213";
    process.env.TELEGRAM_BOT_USERNAME = "TelesFxV3bot";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      ok: true,
      result: { id: 42, is_bot: true, username: "SomeoneElseBot" },
    })));

    const response = await POST(request({ token: TOKEN }, "203.0.113.11"));
    const body = await response.json();
    expect(response.status).toBe(403);
    expect(body.error).toBe("wrong_bot");
    expect(JSON.stringify(body)).not.toContain(TOKEN);
  });

  it("does not log the request body or token when Telegram verification fails", async () => {
    process.env.CRON_SECRET = "test-cron-secret";
    const lines: string[] = [];
    const capture = (...args: unknown[]) => {
      lines.push(args.map((arg) => String(arg)).join(" "));
    };
    vi.spyOn(console, "log").mockImplementation(capture);
    vi.spyOn(console, "info").mockImplementation(capture);
    vi.spyOn(console, "warn").mockImplementation(capture);
    vi.spyOn(console, "error").mockImplementation(capture);
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error(`connect failed for https://api.telegram.org/bot${TOKEN}/getMe`);
    }));

    const response = await POST(request({ token: TOKEN, smokeTest: false }, "203.0.113.12"));
    const body = await response.text();

    expect(response.status).toBe(502);
    expect(body).not.toContain(TOKEN);
    expect(lines.join("\n")).not.toContain(TOKEN);
    expect(redactSecrets(`bot${TOKEN}`)).not.toContain(TOKEN);
  });

  it("stores an accepted token encrypted and resolves it when the env token is absent", async () => {
    process.env.CRON_SECRET = "test-cron-secret";
    process.env.PUBLIC_BASE_URL = "https://teles-fx-v3.vercel.app";
    process.env.TELEGRAM_WEBHOOK_SECRET = "webhook-secret";
    process.env.TELEGRAM_BOT_ID = "9170219213";
    process.env.TELEGRAM_BOT_USERNAME = "TelesFxV3bot";

    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/getMe")) {
        return Response.json({ ok: true, result: { id: 9170219213, is_bot: true, username: "TelesFxV3bot" } });
      }
      return Response.json({ ok: true, result: true });
    }));

    const response = await POST(request({ token: TOKEN }, "203.0.113.13"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, webhookSet: true, botUsername: "TelesFxV3bot" });
    expect(JSON.stringify(body)).not.toContain(TOKEN);

    const row = await sqlOne<{ ciphertext: string }>("select ciphertext from encrypted_secrets where name = 'telegram_bot_token'");
    expect(row?.ciphertext).toBeTruthy();
    expect(row?.ciphertext).not.toContain(TOKEN);

    clearBotTokenCache();
    expect(await resolveBotToken()).toBe(TOKEN);
  });

  it("rate-limits bootstrap attempts by IP", async () => {
    process.env.CRON_SECRET = "test-cron-secret";
    for (let i = 0; i < 5; i += 1) {
      const response = await POST(request({ token: OTHER }, "203.0.113.14"));
      expect(response.status).toBe(403);
    }
    const blocked = await POST(request({ token: OTHER }, "203.0.113.14"));
    expect(blocked.status).toBe(429);
  });
});
