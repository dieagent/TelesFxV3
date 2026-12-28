import { afterEach, describe, expect, it } from "vitest";
import {
  allowedUpdatesFromHandlers,
  noteUpdateTypes,
  registerPaymentHooks,
  resetRegisteredUpdates,
} from "@/lib/bot/events";
import { claimTelegramUpdate, markTelegramUpdateDone, markTelegramUpdateFailed } from "@/lib/telegram/idempotency";
import { webhookSecretMatches } from "@/lib/telegram/webhook-auth";
import { sql } from "@/lib/db";
import { POST as webhookPost } from "@/app/api/telegram/webhook/route";
import { getBot } from "@/lib/bot/bot";

afterEach(() => {
  delete process.env.TELEGRAM_WEBHOOK_SECRET;
  resetRegisteredUpdates();
  registerPaymentHooks({});
});

describe("webhook hardening", () => {
  it("derives allowed updates from registered handlers, including payment events", () => {
    resetRegisteredUpdates();
    noteUpdateTypes("message");
    noteUpdateTypes("callback_query:data");
    noteUpdateTypes("pre_checkout_query");
    noteUpdateTypes("subscription");
    noteUpdateTypes("purchased_paid_media");
    expect(allowedUpdatesFromHandlers()).toEqual([
      "callback_query",
      "message",
      "pre_checkout_query",
      "purchased_paid_media",
      "subscription",
    ]);
  });

  it("records payment and message handlers when the bot is constructed", () => {
    process.env.TELEGRAM_BOT_TOKEN = "123456:test-token";
    getBot();
    const allowed = allowedUpdatesFromHandlers();
    expect(allowed).toContain("message");
    expect(allowed).toContain("callback_query");
    expect(allowed).toContain("pre_checkout_query");
    expect(allowed).toContain("subscription");
    expect(allowed).toContain("purchased_paid_media");
    delete process.env.TELEGRAM_BOT_TOKEN;
  });

  it("rejects a missing or mismatched webhook secret", async () => {
    expect(webhookSecretMatches("anything")).toBe(false);
    process.env.TELEGRAM_WEBHOOK_SECRET = "expected-secret";
    expect(webhookSecretMatches(null)).toBe(false);
    expect(webhookSecretMatches("wrong")).toBe(false);
    expect(webhookSecretMatches("expected-secret")).toBe(true);

    const missing = await webhookPost(new Request("https://example.test/api/telegram/webhook", {
      method: "POST",
      body: JSON.stringify({ update_id: 1 }),
    }));
    expect(missing.status).toBe(401);
  });

  it("skips only completed updates and allows retry after failure or a stale lease", async () => {
    const doneId = 900001;
    const failedId = 900002;
    const staleId = 900003;
    await sql("delete from telegram_updates where update_id in ($1,$2,$3)", [doneId, failedId, staleId]);

    expect(await claimTelegramUpdate(doneId)).toBe("claimed");
    await markTelegramUpdateDone(doneId);
    expect(await claimTelegramUpdate(doneId)).toBe("done");

    expect(await claimTelegramUpdate(failedId)).toBe("claimed");
    await markTelegramUpdateFailed(failedId, "boom");
    expect(await claimTelegramUpdate(failedId)).toBe("claimed");

    expect(await claimTelegramUpdate(staleId)).toBe("claimed");
    expect(await claimTelegramUpdate(staleId)).toBe("busy");
    await sql("update telegram_updates set lease_expires_at = now() - interval '1 second' where update_id = $1", [staleId]);
    expect(await claimTelegramUpdate(staleId)).toBe("claimed");
  });
});
