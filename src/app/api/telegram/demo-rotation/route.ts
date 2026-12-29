import { NextResponse } from "next/server";
import { getBotAsync } from "@/lib/bot/bot";
import { sendCopyToChat } from "@/lib/copy/send";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const bot = await getBotAsync();
  const chatId = 7049127887;
  for (let i = 0; i < 3; i += 1) {
    await sendCopyToChat(bot, chatId, "onboarding.welcome", { first_name: "Teles" });
  }
  for (let i = 0; i < 3; i += 1) {
    await sendCopyToChat(bot, chatId, "signal.tp1_hit", {
      signal_id: "DEMO",
      direction: "BUY",
      direction_icon: "",
      tp1: "live level unavailable",
      tp2: "next target pending",
      tp3: "next target pending",
      pips_moved: "next target pending",
      hit_at: "Demo only. No signal outcome was invented.",
    });
  }
  return NextResponse.json({ ok: true, publication: "off" });
}
