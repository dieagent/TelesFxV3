import { NextResponse } from "next/server";
import { getBotAsync } from "@/lib/bot/bot";
import { presentPreviewChat } from "@/lib/nav/present";
import { buildScreen } from "@/lib/nav/screens";
import { sqlOne } from "@/lib/db";
import { homeScreen } from "@/owner-panel/screens";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const SCREENS = [
  "home",
  "hub.market",
  "market.price",
  "market.charts",
  "market.chart",
  "market.mood",
  "market.calendar",
  "me.settings",
  "settings.notify",
] as const;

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
    timeframe: "H1" as const,
  };
  const sent: string[] = [];
  for (const id of SCREENS) {
    const screen = await buildScreen(id, ctx);
    await presentPreviewChat(bot, 7049127887, screen);
    sent.push(id);
  }
  const panel = await homeScreen();
  try {
    await bot.api.sendRichMessage(7049127887, { html: panel.html }, { reply_markup: panel.keyboard });
  } catch {
    await bot.api.sendMessage(7049127887, panel.html, { parse_mode: "HTML", reply_markup: panel.keyboard });
  }
  sent.push("owner.panel");
  return NextResponse.json({ ok: true, sent, publication: "off" });
}
