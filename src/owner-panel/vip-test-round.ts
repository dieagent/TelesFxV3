import type { Bot } from "grammy";
import { InlineKeyboard } from "grammy";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { escapeHtml } from "@/lib/bot/format";
import { renderV5Card } from "@/lib/cards/v5-render";
import { sqlOne } from "@/lib/db";
import { formatAbsoluteTime } from "@/lib/format/time";
import { marketPrice, marketSpec } from "@/lib/market/instruments";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { SESSION_OPENINGS } from "@/lib/sessions";
import { formatDailySummary, formatResultPost, formatSignalPost, formatWeeklyResults } from "@/lib/signals/format";
import { summarizeClosedSignals, type ClosedSignalStat } from "@/lib/signals/stats";
import type { SignalRow } from "@/lib/signals/store";
import { formatTeaserPost, renderTeaserCard } from "@/lib/signals/teaser";
import { renderWeeklyCard } from "@/lib/signals/weekly-summary";
import type { ChannelPostKind } from "@/lib/telegram/channel-ui";
import { safeErrorMessage } from "@/lib/telegram/redact";
import { formatNewsPost, formatSessionPost, renderNewsCard, renderSessionCard } from "@/notifications/channel-alerts";
import { loadOwnerPanelCopy } from "@/owner-panel/copy";
import { addVipChoices, signalChannels, type ChannelInfo } from "@/owner-panel/markets";
import type { PanelScreen } from "@/owner-panel/present";
import { screen, table, withNav } from "@/owner-panel/screens";

/**
 * One test round the owner asked for: every kind of channel post, once, in the VIP channel only.
 * It writes no signal, no message record and no result, so accuracy and profit never see it.
 */
const KEY = "vip_test_round";
const LABEL = "<h3>{e:warning} TEST POST, not a real signal</h3><p>Sample numbers only. Do not trade this.</p>";

type Sample = { name: string; kind: ChannelPostKind; html: string; photo?: () => Promise<Buffer> };

export function testRoundPosts(now = new Date()): Sample[] {
  const signal = {
    id: "0", public_id: "TEST-1", symbol: "XAUUSD", direction: "LONG", timeframe: "M15", strategy_code: "sample", status: "ACTIVE",
    entry: "2000", entry_zone_low: "1999.5", entry_zone_high: "2000.5", stop_loss: "1995", original_stop_loss: "1995", reward_risk: "2",
    analysis_summary: "Sample text.", invalidation: null, provider_code: "sample", data_timestamp: now.toISOString(), confidence: null, pips: null, r_multiple: null,
  } as unknown as SignalRow;
  const targets = [{ index: 1, price: 2005 }, { index: 2, price: 2010 }, { index: 3, price: 2015 }];
  const closed = (publicId: string, symbol: string, pips: number, rMultiple: number): ClosedSignalStat => ({
    publicId, symbol, strategyCode: "sample", direction: "LONG", status: rMultiple > 0 ? "CLOSED" : "STOP_LOSS_HIT", outcome: rMultiple > 0 ? "win" : "loss",
    entry: 1, exitPrice: 1, pips, rMultiple, closedAt: now.toISOString(),
  });
  const rows = [closed("TEST-1", "XAUUSD", 100, 2), closed("TEST-2", "BTCUSD", -60, -1), closed("TEST-3", "EURUSD", 25, 1)];
  const slot = {
    at: new Date(now.getTime() + 30 * 60_000),
    events: [{ id: "sample", time: now.toISOString(), countryCode: "US", currency: "USD", name: "Sample release", importance: "high", actual: null, forecast: 1.2, previous: 1.1, source: "sample" }],
  };
  const charts = ["XAUUSD", "BTCUSD", "NAS100", "EURUSD"];
  const prices: Record<string, number> = { XAUUSD: 2000, BTCUSD: 50000, NAS100: 20000, US30: 40000, EURUSD: 1.1, GBPUSD: 1.3, USDJPY: 150, GBPJPY: 195, AUDUSD: 0.65 };
  const watch = (symbols: string[]) => symbols.slice(0, 4).map((symbol) => ({ symbol, name: marketSpec(symbol).name, price: prices[symbol] ? marketPrice(prices[symbol], symbol) : "" }));
  return [
    { name: "New signal", kind: "signal", html: formatSignalPost({ signal, targets }), photo: () => renderV5Card("signal_new", { sample: true }) },
    { name: "VIP teaser", kind: "vip_teaser", html: formatTeaserPost(signal, targets.length), photo: () => renderTeaserCard(signal, targets.length, true) },
    { name: "Entry activated", kind: "signal_update", html: formatResultPost({ signal, status: "ACTIVE", price: 2000 }) },
    { name: "Take profit", kind: "signal_result", html: formatResultPost({ signal, status: "TP1_HIT", price: 2005, eventPips: 50, eventR: 1 }), photo: () => renderV5Card("signal_tp", { sample: true }) },
    { name: "Stop loss", kind: "signal_result", html: formatResultPost({ signal, status: "STOP_LOSS_HIT", price: 1995, eventPips: -50, eventR: -1 }), photo: () => renderV5Card("signal_sl", { sample: true }) },
    { name: "Early close", kind: "signal_result", html: formatResultPost({ signal, status: "CLOSED", price: 2003, eventKey: "owner-close:sample", eventPips: 30, eventR: 0.6 }) },
    { name: "Daily summary", kind: "summary", html: formatDailySummary("Sample day", summarizeClosedSignals(rows)), photo: () => renderV5Card("summary", { sample: true }) },
    { name: "Weekly results", kind: "summary", html: formatWeeklyResults("Sample week", rows), photo: () => renderWeeklyCard("Sample week", rows, true) },
    { name: "News alert", kind: "calendar", html: formatNewsPost(slot, charts, now), photo: () => renderNewsCard(slot, charts, now, true) },
    { name: "News headline", kind: "news", html: `<h3>{e:news} Market news watch</h3><p>Sample headline</p><p>Sample source · ${escapeHtml(formatAbsoluteTime(now.toISOString()) ?? "")}</p><footer>TELES FX V3 · Market context, not a trading signal.</footer>` },
    ...SESSION_OPENINGS.map((session): Sample => ({
      name: `${session.name} session`, kind: "session", html: formatSessionPost(session, now, watch(session.focus)), photo: () => renderSessionCard(session, now, watch(session.focus), true),
    })),
  ];
}

export async function testRoundUsed(): Promise<boolean> {
  return Boolean(await sqlOne("select key from system_settings where key = $1", [KEY]));
}

export function testRoundProblem(vip: ChannelInfo | null, open: ChannelInfo | null): string {
  if (!vip) return "No VIP channel is saved. Add the bot as admin to your VIP channel, then tap Use as VIP here. If it is admin already and no button shows, remove it from the channel and add it again.";
  if (open && open.id === vip.id) return "Public and VIP point to the same channel, so nothing is sent.";
  if (!/teles\s*fx\s*vip/i.test(vip.title)) return `The saved VIP channel is called ${vip.title}, not Teles Fx Vip, so nothing is sent.`;
  if (!vip.canPost) return `The bot cannot post in ${vip.title}. Make it admin with the right to post.`;
  return "";
}

export async function testRoundScreen(bot: Bot, botId: number, notice = ""): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const { open, vip } = await signalChannels(bot, botId);
  const used = await testRoundUsed();
  const problem = used ? "" : testRoundProblem(vip, open);
  const keyboard = new InlineKeyboard();
  if (!used && !problem) keyboard.text("Send it once to VIP", "op:mk:vt:yes").danger().row();
  if (!used && problem) await addVipChoices(keyboard, vip);
  const posts = testRoundPosts();
  return screen([
    "<h3>{e:send} One test round for VIP</h3>",
    notice ? `<blockquote>${escapeHtml(notice)}</blockquote>` : "",
    used ? "<p>The test round was used. It cannot be sent again.</p>"
      : problem ? `<blockquote>${escapeHtml(problem)}</blockquote>`
        : `<p><b>${posts.length} posts</b> go to <b>${escapeHtml(vip!.title)}</b> (${escapeHtml(vip!.members)} members), each one marked as a test. The public channel gets nothing. This works one time only.</p>`,
    used ? "" : `<details><summary>What is sent</summary>${table(["Post", "Card"], posts.map((post) => [post.name, post.photo ? "yes" : "text"]))}</details>`,
  ].join(""), withNav(keyboard, copy, "op:mk"));
}

/** Claimed before the first post: a second tap or a repeated update can never send it twice. */
export async function sendTestRound(bot: Bot, botId: number, transport: TelegramTransport, actor: number): Promise<string> {
  const { open, vip } = await signalChannels(bot, botId);
  const problem = testRoundProblem(vip, open);
  if (problem) return `Not sent. ${problem}`;
  const claim = await sqlOne(
    "insert into system_settings (key, value, updated_at) values ($1, $2::jsonb, now()) on conflict (key) do nothing returning key",
    [KEY, JSON.stringify({ state: "sending", actor })],
  );
  if (!claim) return "The test round was already used.";
  const arrived: string[] = [];
  const missed: string[] = [];
  try {
    for (const post of testRoundPosts()) {
      const options = { channelPost: post.kind, vipTestRound: true };
      try {
        const card = post.photo && transport.sendPhoto ? await post.photo().catch(() => null) : null;
        if (card && transport.sendPhoto) await transport.sendPhoto(vip!.id, card, LABEL + post.html, "test.png", options);
        else await transport.sendMessage(vip!.id, LABEL + post.html, options);
        arrived.push(post.photo && !card ? `${post.name} (without its card)` : post.name);
      } catch (error) {
        missed.push(`${post.name}: ${safeErrorMessage(error)}`);
      }
    }
  } finally {
    await sqlOne("update system_settings set value = $2::jsonb, updated_at = now() where key = $1 returning key", [KEY, JSON.stringify({ state: "used", actor })]);
  }
  await enqueueOwnerLog("admin", `VIP test round by ${actor}. Arrived: ${arrived.join(", ") || "none"}. Not sent: ${missed.join("; ") || "none"}.`);
  return `${arrived.length} posts arrived in ${vip!.title}.${missed.length ? ` Not sent: ${missed.join("; ")}` : ""}`;
}
