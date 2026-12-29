import { NextResponse } from "next/server";
import { getBotAsync } from "@/lib/bot/bot";
import { sendCopyToChat } from "@/lib/copy/send";
import { presentChat } from "@/lib/nav/present";
import { buildScreen } from "@/lib/nav/screens";
import { sqlOne } from "@/lib/db";
import { formatDeskTime } from "@/lib/time/display";
import { loadMarketSnapshotView } from "@/lib/market/views";
import { loadCommercialSettings } from "@/lib/membership/settings";
import { displayPlanName } from "@/lib/bot/membership";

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
  const home = await buildScreen("home", {
    userId: owner?.user_id ?? "0",
    telegramUserId: ownerId,
    firstName: "Teles",
    locale: "en",
    owner: true,
  });
  await presentChat(bot, ownerId, home);
  const snapshot = await loadMarketSnapshotView().catch(() => null);
  const mid = snapshot?.raw.mid ?? null;
  const level = (delta: number) => (mid == null ? "level updating" : (mid + delta).toFixed(2));
  const settings = await loadCommercialSettings().catch(() => null);
  const plan = settings?.plans[0];
  await sendCopyToChat(bot, ownerId, "vip.plans", {
    membership_status: "Preview",
    plan_rows: plan ? `${displayPlanName(plan.name)}: ${plan.starsPrice} Stars` : "Plans are being set up",
    plan_name: displayPlanName(plan?.name ?? "VIP"),
    stars_price: String(plan?.starsPrice ?? "coming soon"),
    plan_days: String(plan?.durationDays ?? 30),
  });
  await sendCopyToChat(bot, ownerId, "signal.new", {
    signal_id: "PREVIEW",
    direction: "BUY",
    entry_low: level(-1),
    entry_high: level(1),
    sl: level(-8),
    tp1: level(6),
    tp2: level(12),
    tp3: level(18),
  });
  await sendCopyToChat(bot, ownerId, "signal.tp1_hit", {
    signal_id: "PREVIEW",
    direction: "BUY",
    tp1: level(6),
    tp2: level(12),
    tp3: level(18),
    pips_moved: "60.0",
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
