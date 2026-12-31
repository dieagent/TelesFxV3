import { sqlOne } from "@/lib/db";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { loadCommercialSettings, planConfigured } from "@/lib/membership/settings";
import { currentMembership, membershipIsActive } from "@/lib/membership/ledger";
import { storedVipChannelId } from "@/lib/membership/channel";
import { loadMarketLists, saveMarketLists } from "@/lib/market/instruments";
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

/** Tells which open signals a user may not open yet: those of the markets that only VIP gets. */
export async function openLevelsLock(user: { userId: string; owner: boolean }): Promise<(symbol?: string | null) => boolean> {
  if (user.owner) return () => false;
  const lists = await loadMarketLists();
  if (lists.vip.every((symbol) => lists.public.includes(symbol))) return () => false;
  if (membershipIsActive(await currentMembership(user.userId))) return () => false;
  return (symbol) => !lists.public.includes(symbol ?? "XAUUSD");
}

const ASKED_ON: ChannelExtra[] = ["early", "weekly", "teaser"];

/** The owner asked for every strategy. Done a single time, so his later choice in the panel stands. */
export async function switchOnAskedStrategies(): Promise<boolean> {
  const claim = await sqlOne("insert into system_settings (key, value, updated_at) values ('all_strategies_asked_on', 'true'::jsonb, now()) on conflict (key) do nothing returning key");
  if (!claim || (await readSetting<unknown>("reward_check_target")) === "tp2") return false;
  await setSetting("reward_check_target", "tp2");
  await enqueueOwnerLog("admin", "All five strategies can send signals now, as asked: reward is checked on TP2. Change back: /panel, Markets, Signal rule.");
  return true;
}

/** The few charts the owner chose for the public channel. VIP keeps its own list. */
export const PUBLIC_CHOICE = ["XAUUSD", "BTCUSD", "NAS100"];

/**
 * Shortens the public list a single time, once the lists are started. A later change in the panel stands.
 * Signals that are already open keep posting their results where they were posted.
 */
export async function applyPublicChoice(): Promise<boolean> {
  const key = "public_charts_chosen";
  if ((await readSetting<unknown>(key)) !== null) return false;
  const lists = await loadMarketLists();
  if (!lists.started) return false;
  const before = lists.public;
  // Marked last: a failure above is simply tried again on the next run.
  await saveMarketLists({ public: PUBLIC_CHOICE, vip: lists.vip }, 0);
  await setSetting(key, true);
  await enqueueOwnerLog("admin", `Public channel charts are now ${PUBLIC_CHOICE.join(", ")}. Before: ${before.join(", ")}. VIP stays at ${lists.vip.length}. Change it: /panel, Markets, Market lists.`);
  return true;
}

/**
 * The owner asked for these three to be on. Each one is switched on a single time, so a later
 * "Turn off" in the panel stays off. The teaser waits until VIP has a channel and a price.
 */
export async function switchOnAskedExtras(): Promise<ChannelExtra[]> {
  const switched: ChannelExtra[] = [];
  for (const extra of ASKED_ON) {
    if (extra === "teaser" && (await teaserMissing()).length) continue;
    const claim = await sqlOne("insert into system_settings (key, value, updated_at) values ($1, 'true'::jsonb, now()) on conflict (key) do nothing returning key", [`extra_asked_on:${extra}`]);
    if (!claim || await extraEnabled(extra)) continue;
    await setSetting(CHANNEL_EXTRAS[extra].key, true);
    switched.push(extra);
  }
  if (switched.length) await enqueueOwnerLog("admin", `Channel posts switched on as asked: ${switched.map((extra) => CHANNEL_EXTRAS[extra].label).join(", ")}. Turn off: /panel, Settings, Channel posts.`);
  return switched;
}
