import type { Bot } from "grammy";
import { sqlOne } from "@/lib/db";
import { formatWeeklyResults } from "@/lib/signals/format";
import { loadClosedSignalStats } from "@/lib/signals/stats";
import { formatTeaserPost, renderTeaserCard } from "@/lib/signals/teaser";
import { renderWeeklyCard } from "@/lib/signals/weekly-summary";
import { prepareChannelPost, type ChannelPostKind } from "@/lib/telegram/channel-ui";
import { loadTargets, SELECT_SIGNAL, type SignalRow } from "@/lib/signals/store";

/** Shows the owner the real post in this private chat only. Nothing goes to a channel. */
export async function sendExtraPreview(bot: Bot, ownerId: number, name: "weekly" | "teaser"): Promise<string> {
  if (ownerId <= 0) return "Open the panel in your private chat to see a preview.";
  const send = async (html: string, kind: ChannelPostKind, photo: Buffer) => {
    const { blocks } = await prepareChannelPost(html, kind, { buffer: photo, filename: "preview.png" });
    await bot.api.sendRichMessage(ownerId, { blocks: blocks as never });
  };
  if (name === "weekly") {
    const rows = await loadClosedSignalStats(new Date(Date.now() - 7 * 86_400_000).toISOString());
    if (!rows.length) return "No signal ended in the last 7 days, so there is no weekly card to show yet.";
    const label = "Last 7 days";
    await send(formatWeeklyResults(label, rows), "summary", await renderWeeklyCard(label, rows));
    return "The weekly preview is below. It uses your real results of the last 7 days.";
  }
  const signal = await sqlOne<SignalRow>(`${SELECT_SIGNAL} order by signals.id desc limit 1`);
  if (!signal) return "There is no signal yet, so there is no teaser to show.";
  const targets = await loadTargets(signal.id);
  await send(formatTeaserPost(signal, targets.length), "vip_teaser", await renderTeaserCard(signal, targets.length));
  return "The teaser preview is below. It uses your latest signal.";
}
