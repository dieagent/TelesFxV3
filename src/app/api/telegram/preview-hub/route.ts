import { NextResponse } from "next/server";
import { getBotAsync } from "@/lib/bot/bot";
import { presentPreviewChat } from "@/lib/nav/present";
import { buildScreen } from "@/lib/nav/screens";
import { sqlOne } from "@/lib/db";
import type { ScreenContext } from "@/lib/nav/screens";
import type { DeskScreen } from "@/lib/nav/types";
import { loadCardPhoto, loadSnapshotSafe, snapshotValues, styledNav } from "@/lib/nav/premium";
import { computeLiveProgress, liveProgressCopyValues, liveProgressFallbackHtml } from "@/lib/signals/live-progress";
import { formatPrice } from "@/lib/bot/format";
import { formatDeskTime } from "@/lib/time/display";
import { homeScreen } from "@/owner-panel/screens";
import { sendPanelPreview } from "@/owner-panel/present";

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

const FULL_SCREENS = [
  "home",
  "hub.signals",
  "hub.market",
  "market.price",
  "market.chart",
  "market.calendar",
  "market.mood",
  "vip.plans",
  "hub.me",
  "me.stats",
  "signals.detail",
  "signals.summary",
] as const;

/** Uses the latest stored signal, or a clearly labelled demo that is never saved or published. */
async function signalPreview(ctx: ScreenContext): Promise<DeskScreen> {
  const latest = await sqlOne<{ public_id: string }>(
    "select public_id from signals order by (status in ('ACTIVE','TP1_HIT','TP2_HIT','BREAK_EVEN')) desc, id desc limit 1",
  );
  if (latest) return buildScreen("signals.detail", { ...ctx, signalId: latest.public_id });

  const snapshot = await loadSnapshotSafe();
  const mid = snapshot?.raw.mid;
  if (mid == null || !Number.isFinite(mid)) throw new Error("No gold quote available for the signal preview");
  const entry = Math.round((mid - 2) * 100) / 100;
  const stop = entry - 8;
  const tp1 = entry + 6;
  const progress = computeLiveProgress({
    direction: "LONG",
    entry,
    stop,
    tp1,
    tp2: entry + 12,
    tp3: entry + 18,
    price: mid,
    status: "ACTIVE",
  });
  const values = snapshotValues(snapshot, {
    first_name: ctx.firstName,
    signal_id: "PREVIEW",
    direction: "BUY",
    entry: formatPrice(entry),
    sl: formatPrice(stop),
    tp1: formatPrice(tp1),
    signal_status: "preview",
    status: "preview",
    price: formatPrice(mid),
    updated_at: formatDeskTime(new Date()),
    ...liveProgressCopyValues(progress),
  });
  return {
    id: "signals.detail",
    parent: "signals.today",
    html: liveProgressFallbackHtml(progress),
    buttons: [styledNav("signals.today")],
    photo: await loadCardPhoto("signal_new"),
    values,
    appendHtml: "<blockquote>{e:info} Preview only. These sample levels are not a published signal.</blockquote>",
  };
}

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
  const body = (await request.json().catch(() => null)) as { full?: boolean; screens?: unknown } | null;
  if (body?.full === true) {
    const allowed: readonly string[] = [...FULL_SCREENS, "owner.panel"];
    const requested = Array.isArray(body.screens)
      ? body.screens.filter((id): id is string => typeof id === "string" && allowed.includes(id))
      : allowed;
    const sentPreviews: Array<{ screen: string; messageId: number }> = [];
    const failed: Array<{ screen: string; error: string }> = [];
    for (const id of allowed.filter((item) => requested.includes(item))) {
      try {
        let messageId: number | null;
        if (id === "owner.panel") {
          messageId = await sendPanelPreview(bot, 7049127887, await homeScreen());
        } else {
          const preview = id === "signals.detail" ? await signalPreview(ctx) : await buildScreen(id, ctx);
          if (preview.html.includes("This screen could not load")) throw new Error("Screen could not load");
          messageId = await presentPreviewChat(bot, 7049127887, preview);
        }
        if (messageId == null) throw new Error("Telegram did not deliver the preview");
        sentPreviews.push({ screen: id, messageId });
      } catch (error) {
        failed.push({ screen: id, error: error instanceof Error ? error.message : "error" });
      }
      await new Promise((resolve) => setTimeout(resolve, 1100));
    }
    return NextResponse.json({ ok: failed.length === 0, sent: sentPreviews, failed, publication: "off" });
  }

  const sent: string[] = [];
  for (const id of SCREENS) {
    const screen = await buildScreen(id, ctx);
    await presentPreviewChat(bot, 7049127887, screen);
    sent.push(id);
  }
  const panel = await homeScreen();
  await sendPanelPreview(bot, 7049127887, panel);
  sent.push("owner.panel");
  return NextResponse.json({ ok: true, sent, publication: "off" });
}
