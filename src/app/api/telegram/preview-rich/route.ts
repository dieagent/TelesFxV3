import { NextResponse } from "next/server";
import { getBotAsync } from "@/lib/bot/bot";
import { sendCopyToChat } from "@/lib/copy/send";
import { presentPreviewChat } from "@/lib/nav/present";
import { buildScreen } from "@/lib/nav/screens";
import { sqlOne } from "@/lib/db";
import { formatDeskTime } from "@/lib/time/display";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const bot = await getBotAsync();
  const ownerId = 7049127887;
  const owner = await sqlOne<{ user_id: string }>(
    "select user_id::text as user_id from telegram_accounts where telegram_user_id = 7049127887",
  );
  const { loadDeskHomeValues } = await import("@/lib/nav/homeValues");
  const startValues = await loadDeskHomeValues(owner?.user_id ?? "0", "Teles Official Ads");
  await sendCopyToChat(bot, ownerId, "onboarding.welcome", startValues);
  const home = await buildScreen("home", {
    userId: owner?.user_id ?? "0",
    telegramUserId: ownerId,
    firstName: "Teles Official Ads",
    locale: "en",
    owner: true,
  });
  await presentPreviewChat(bot, ownerId, home);
  await sendCopyToChat(bot, ownerId, "vip.plans", {
    membership_status: "preview",
    plan_rows: "Prices stay unset until the owner configures them.",
    plan_name: "VIP",
    stars_price: "not stored",
    plan_days: "not stored",
  });
  await sendCopyToChat(bot, ownerId, "signal.new", {
    signal_id: "PREVIEW",
    direction: "BUY",
    entry_low: "live level unavailable",
    entry_high: "live level unavailable",
    sl: "not stored",
    tp1: "not stored",
    tp2: "not stored",
    tp3: "not stored",
  });
  await sendCopyToChat(bot, ownerId, "signal.tp1_hit", {
    signal_id: "PREVIEW",
    direction: "BUY",
    tp1: "not stored",
    tp2: "not stored",
    tp3: "not stored",
    pips_moved: "not stored",
    hit_at: formatDeskTime(new Date()),
  });
  await sendCopyToChat(bot, ownerId, "summary.daily", {
    signal_count: "0",
    wins: "0",
    losses: "0",
    win_rate: "Win rate waits for decided closes",
    summary_date: formatDeskTime(new Date()),
  });
  return NextResponse.json({ ok: true, sent: ["home", "vip.plans", "signal.new", "signal.tp1_hit", "summary.daily"], publication: "off" });
}
