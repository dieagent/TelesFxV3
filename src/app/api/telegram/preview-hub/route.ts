import { NextResponse } from "next/server";
import { getBotAsync } from "@/lib/bot/bot";
import { presentChat } from "@/lib/nav/present";
import { buildScreen } from "@/lib/nav/screens";
import { sqlOne } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const SCREENS = ["home", "hub.signals", "hub.market", "hub.vip", "hub.me", "market.mood", "me.stats"] as const;

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const bot = await getBotAsync();
  const owner = await sqlOne<{ user_id: string }>(
    "select user_id::text as user_id from telegram_accounts where telegram_user_id = 7049127887",
  );
  const ctx = {
    userId: owner?.user_id ?? "0",
    telegramUserId: 7049127887,
    firstName: "Teles",
    locale: "en",
    owner: true,
  };
  const sent: string[] = [];
  for (const id of SCREENS) {
    const screen = await buildScreen(id, ctx);
    await presentChat(bot, 7049127887, screen);
    sent.push(id);
  }
  return NextResponse.json({ ok: true, sent, publication: "off" });
}
