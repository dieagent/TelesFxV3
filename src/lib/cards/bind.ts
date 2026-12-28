import {
  liveAnnouncementCard,
  liveCalendarCard,
  liveCommissionCard,
  liveLeaderboardCard,
  liveLoyaltyCard,
  liveOwnerCard,
  livePerformanceCard,
  livePriceCard,
  liveProfileCard,
  liveRecapCard,
  liveResultCard,
} from "@/lib/cards/live";
import type { CardPayload } from "@/lib/cards/schema";

export async function bindLiveCard(
  kind: string,
  context: { userId?: string; name?: string; telegramUserId?: number; period?: "24H" | "7D" | "30D" } = {},
): Promise<CardPayload> {
  if (kind === "price") {
    const data = await livePriceCard();
    return { sample: false, positive: data.positive, series: data.points, values: data };
  }
  if (kind === "calendar") {
    const data = await liveCalendarCard();
    return { sample: false, values: data };
  }
  if (kind === "performance") {
    const data = await livePerformanceCard(context.period ?? "24H");
    return { sample: false, positive: data.positive, series: data.points, values: data };
  }
  if (kind === "profile") {
    const data = await liveProfileCard(context.userId ?? "0", context.name ?? "", context.telegramUserId ?? 0);
    return { sample: false, values: data };
  }
  if (kind === "recap") {
    const data = await liveRecapCard(context.userId ?? "0");
    return { sample: false, values: data };
  }
  if (kind === "leaderboard") {
    const data = await liveLeaderboardCard();
    return { sample: false, values: data };
  }
  if (kind === "commission") {
    const data = await liveCommissionCard();
    return { sample: false, values: data };
  }
  if (kind === "loyalty") {
    const data = await liveLoyaltyCard(context.userId ?? "0", context.name ?? "");
    return { sample: false, values: data };
  }
  if (kind === "owner") {
    const data = await liveOwnerCard();
    return { sample: false, values: data };
  }
  if (kind === "result") {
    const data = await liveResultCard();
    return { sample: false, positive: data.outcome === "TP" ? true : data.outcome === "SL" ? false : null, values: data };
  }
  if (kind === "announcement") {
    const data = await liveAnnouncementCard();
    return { sample: false, values: data };
  }
  throw new Error(`no live binder for card ${kind}`);
}
