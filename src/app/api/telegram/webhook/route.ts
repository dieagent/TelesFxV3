import { webhookCallback } from "grammy";
import { getBot } from "@/lib/bot/bot";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (secret) {
    const header = request.headers.get("x-telegram-bot-api-secret-token");
    if (header !== secret) return new Response("unauthorized", { status: 401 });
  }
  const cloned = request.clone();
  try {
    const update = (await cloned.json()) as { update_id?: number };
    if (typeof update.update_id === "number") {
      const inserted = await sql<{ update_id: string }>(
        `insert into telegram_updates (update_id, status) values ($1, 'received')
         on conflict (update_id) do nothing
         returning update_id`,
        [update.update_id],
      );
      if (!inserted.length) return new Response("duplicate", { status: 200 });
    }
  } catch {
    // Persistence failure should not hide a missing bot token; the handler below will fail closed.
  }
  const bot = getBot();
  const handler = webhookCallback(bot, "std/http", {
    secretToken: secret || undefined,
    timeoutMilliseconds: 25_000,
  });
  return handler(request);
}
