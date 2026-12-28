import { NextResponse } from "next/server";
import { allowedUpdatesFromHandlers } from "@/lib/bot/events";
import { getBotAsync } from "@/lib/bot/bot";
import { webhookSecretConfigured } from "@/lib/telegram/webhook-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!webhookSecretConfigured()) {
    return NextResponse.json({ error: "TELEGRAM_WEBHOOK_SECRET is not configured" }, { status: 500 });
  }
  const base = process.env.PUBLIC_BASE_URL?.trim();
  if (!base) return NextResponse.json({ error: "PUBLIC_BASE_URL is not configured" }, { status: 400 });
  const { ensureOwnerClaimCode } = await import("@/lib/owner-ids");
  await ensureOwnerClaimCode();
  const bot = await getBotAsync();
  const allowed = allowedUpdatesFromHandlers();
  await bot.api.setWebhook(`${base.replace(/\/$/, "")}/api/telegram/webhook`, {
    secret_token: process.env.TELEGRAM_WEBHOOK_SECRET?.trim(),
    allowed_updates: allowed as never,
  });
  await bot.api.setMyCommands([
    { command: "start", description: "Open the desk" },
    { command: "menu", description: "Main menu" },
    { command: "alert", description: "Create a price alert" },
  ]);
  const { disablePrivateChatTopics, deleteBotCreatedPrivateTopics } = await import("@/lib/bot/topics");
  await disablePrivateChatTopics(bot);
  const deletedTopics = await deleteBotCreatedPrivateTopics(bot);
  return NextResponse.json({ ok: true, allowed_updates: allowed, topics: false, deletedTopics });
}
