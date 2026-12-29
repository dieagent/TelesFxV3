import { loadCommercialSettings, planConfigured } from "@/lib/membership/settings";
import { currentMembership, membershipIsActive } from "@/lib/membership/ledger";
import { storedVipChannelId } from "@/lib/membership/channel";
import { loadMarketLists } from "@/lib/market/instruments";
import { readSetting, setSetting } from "@/lib/signals/settings";

/** Channel posts the owner switches on one by one. Every switch is off until then. */
export const CHANNEL_EXTRAS = {
  early: { key: "early_close_post_enabled", label: "Early close post" },
  weekly: { key: "weekly_results_enabled", label: "Weekly results card" },
  teaser: { key: "vip_teaser_enabled", label: "VIP teaser" },
  sessions: { key: "session_cards_enabled", label: "Session open cards" },
  events: { key: "event_alerts_enabled", label: "News alerts" },
} as const;
export type ChannelExtra = keyof typeof CHANNEL_EXTRAS;

export function isChannelExtra(value: string): value is ChannelExtra {
  return Object.hasOwn(CHANNEL_EXTRAS, value);
}

export async function extraEnabled(extra: ChannelExtra): Promise<boolean> {
  return (await readSetting<unknown>(CHANNEL_EXTRAS[extra].key)) === true;
}

/** The teaser hides levels from free users, so there must be a place where VIP members get them. */
export async function teaserMissing(): Promise<string[]> {
  const missing: string[] = [];
  const vip = Number(await storedVipChannelId());
  if (!Number.isSafeInteger(vip) || vip >= 0) missing.push("a confirmed VIP channel");
  if (!planConfigured(await loadCommercialSettings())) missing.push("a VIP price");
  return missing;
}

export async function toggleExtra(extra: ChannelExtra, actor: number): Promise<{ on: boolean; missing: string[] }> {
  const on = !(await extraEnabled(extra));
  const missing = on && extra === "teaser" ? await teaserMissing() : [];
  if (missing.length) return { on: false, missing };
  await setSetting(CHANNEL_EXTRAS[extra].key, on, actor);
  return { on, missing: [] };
}

/**
 * Tells which open signals a user may not open yet: with the teaser on all of them, and always
 * the markets that only the VIP channel gets.
 */
export async function openLevelsLock(user: { userId: string; owner: boolean }): Promise<(symbol?: string | null) => boolean> {
  if (user.owner) return () => false;
  const [teaser, lists] = await Promise.all([extraEnabled("teaser"), loadMarketLists()]);
  if (!teaser && lists.vip.every((symbol) => lists.public.includes(symbol))) return () => false;
  if (membershipIsActive(await currentMembership(user.userId))) return () => false;
  return (symbol) => teaser || !lists.public.includes(symbol ?? "XAUUSD");
}
