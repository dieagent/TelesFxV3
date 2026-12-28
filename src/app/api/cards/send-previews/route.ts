import { NextResponse } from "next/server";
import { InputFile } from "grammy";
import { getBotAsync } from "@/lib/bot/bot";
import { renderLiveCard } from "@/lib/cards/renderLive";
import { V5_KINDS } from "@/lib/cards/v5-data";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const bot = await getBotAsync();
  const sent: string[] = [];
  const failed: Array<{ kind: string; error: string }> = [];
  for (const kind of V5_KINDS) {
    try {
      const png = await renderLiveCard(kind, { name: "Teles", telegramUserId: 7049127887, period: "30D" });
      await bot.api.sendPhoto(7049127887, new InputFile(png, `${kind}.png`), {
        caption: `<b>${kind}</b>\nLive data where stored. Signal publication is off.`,
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[
            { text: "Back", callback_data: "nav:back" },
            { text: "Home", callback_data: "nav:home" },
          ]],
        },
      });
      sent.push(kind);
    } catch (error) {
      failed.push({ kind, error: error instanceof Error ? error.message : "error" });
    }
  }
  return NextResponse.json({ ok: failed.length === 0, sent, failed, publication: "off" });
}
