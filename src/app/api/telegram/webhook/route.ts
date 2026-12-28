import { webhookCallback } from "grammy";
import { getBotAsync } from "@/lib/bot/bot";
import { claimTelegramUpdate, markTelegramUpdateDone, markTelegramUpdateFailed } from "@/lib/telegram/idempotency";
import { webhookSecretMatches } from "@/lib/telegram/webhook-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!webhookSecretMatches(request.headers.get("x-telegram-bot-api-secret-token"))) {
    return new Response("unauthorized", { status: 401 });
  }

  const raw = await request.text();
  let updateId: number | null = null;
  try {
    const update = JSON.parse(raw) as { update_id?: number };
    if (typeof update.update_id === "number") updateId = update.update_id;
  } catch {
    return new Response("bad request", { status: 400 });
  }

  if (updateId !== null) {
    try {
      const claim = await claimTelegramUpdate(updateId);
      if (claim === "done") return new Response("ok", { status: 200 });
      if (claim === "busy") return new Response("busy", { status: 503 });
    } catch {
      return new Response("unavailable", { status: 503 });
    }
  }

  try {
    const { refreshOwnerIds } = await import("@/lib/owner-ids");
    await refreshOwnerIds();
    const bot = await getBotAsync();
    const handler = webhookCallback(bot, "std/http", {
      secretToken: process.env.TELEGRAM_WEBHOOK_SECRET?.trim(),
      timeoutMilliseconds: 25_000,
    });
    const replay = new Request(request.url, {
      method: "POST",
      headers: request.headers,
      body: raw,
    });
    const response = await handler(replay);
    if (updateId !== null) {
      if (response.ok) await markTelegramUpdateDone(updateId);
      else await markTelegramUpdateFailed(updateId, `handler ${response.status}`);
    }
    return response;
  } catch (error) {
    if (updateId !== null) {
      await markTelegramUpdateFailed(updateId, error instanceof Error ? error.message : "handler failed").catch(() => undefined);
    }
    return new Response("handler failed", { status: 500 });
  }
}
