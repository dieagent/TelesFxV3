import { NextResponse } from "next/server";
import { getBot } from "@/lib/bot/bot";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const base = process.env.PUBLIC_BASE_URL?.trim();
  if (!base) return NextResponse.json({ error: "PUBLIC_BASE_URL is not configured" }, { status: 400 });
  const bot = getBot();
  await bot.api.setWebhook(`${base.replace(/\/$/, "")}/api/telegram/webhook`, {
    secret_token: process.env.TELEGRAM_WEBHOOK_SECRET || undefined,
    allowed_updates: ["message", "callback_query", "chat_member", "my_chat_member", "chat_join_request"],
  });
  await bot.api.setMyCommands([
    { command: "start", description: "Open the desk" },
    { command: "menu", description: "Main menu" },
    { command: "alert", description: "Create a price alert" },
  ]);
  return NextResponse.json({ ok: true });
}
