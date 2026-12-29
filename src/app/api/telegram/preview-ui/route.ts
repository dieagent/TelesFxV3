import { NextResponse } from "next/server";
import { getBotAsync } from "@/lib/bot/bot";
import { sendCopyToChat } from "@/lib/copy/send";
import { loadCommercialSettings, planConfigured } from "@/lib/membership/settings";
import { ownerLogGroupId } from "@/lib/owner-log";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const bot = await getBotAsync();
  const ownerId = 7049127887;
  await sendCopyToChat(bot, ownerId, "onboarding.welcome", { first_name: "Teles" });
  const settings = await loadCommercialSettings();
  const planRows = planConfigured(settings)
    ? settings.plans.map((plan) => `${plan.name}: ${plan.starsPrice} Stars`).join("\n")
    : "No subscription price is configured yet.";
  await sendCopyToChat(bot, ownerId, "vip.plans", {
    membership_status: "preview",
    plan_rows: planRows,
    plan_name: settings.plans[0]?.name ?? "VIP",
    plan_days: settings.plans[0]?.durationDays ?? "not set",
    stars_price: settings.plans[0]?.starsPrice ?? "not set",
  });
  await sendCopyToChat(bot, ownerId, "referral.hub", {
    referral_count: "0",
    qualified_count: "0",
    commission_on_hold: "0",
    commission_available: "0",
    commission_paid: "0",
    referral_link: "https://t.me/TelesFxV3bot",
    commission_rule: "Commission is shown only after a rule is configured.",
  });
  const logGroup = (await ownerLogGroupId()) || "-1005813052240";
  await bot.api.sendMessage(logGroup, "[health] Rich UI updated. Signal publication is off.");
  return NextResponse.json({ ok: true, publication: "off" });
}
