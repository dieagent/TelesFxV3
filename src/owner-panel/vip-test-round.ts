import type { Bot } from "grammy";
import { InlineKeyboard } from "grammy";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { escapeHtml } from "@/lib/bot/format";
import { renderV5Card } from "@/lib/cards/v5-render";
import { sql, sqlOne } from "@/lib/db";
import { formatAbsoluteTime } from "@/lib/format/time";
import { marketPrice, marketSpec } from "@/lib/market/instruments";
import { storedVipChannelId } from "@/lib/membership/channel";
import { refreshOwnerIds } from "@/lib/owner-ids";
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
import { sendPanelPreview, type PanelScreen } from "@/owner-panel/present";
import { screen, table, withNav } from "@/owner-panel/screens";

/**
 * One test round the owner asked for: every kind of channel post, once, in the VIP channel only.
 * It writes no signal, no message record and no result, so accuracy and profit never see it.
 */
const KEY = "vip_test_posts";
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

type Round = { state: "waiting" | "queued" | "used"; actor: number; since: string; next: number; arrived: string[]; missed: string[] };

export async function loadRound(): Promise<(Round & { quiet: boolean }) | null> {
  const row = await sqlOne<{ value: Round; quiet: boolean }>("select value, updated_at < now() - interval '3 minutes' as quiet from system_settings where key = $1", [KEY]);
  return row ? { ...row.value, quiet: row.quiet } : null;
}
export async function testRoundUsed(): Promise<boolean> {
  return (await loadRound())?.state === "used";
}

/** Channel names often use styled letters, which look the same to a person but not to a comparison. */
export const isVipName = (title: string) => /teles\s*fx.*vip/i.test(title.normalize("NFKC"));

export function testRoundProblem(vip: ChannelInfo | null, open: ChannelInfo | null): string {
  if (!vip) return "No VIP channel is saved yet. Tap Use as VIP here. If no such button shows, remove the bot from the VIP channel and add it again as admin.";
  if (open && open.id === vip.id) return "Public and VIP point to the same channel, so nothing is sent.";
  if (!vip.canPost) return `The bot cannot post in ${vip.title}. Make it admin with the right to post.`;
  return "";
}

const STATE = { waiting: "waiting", queued: "sending now", used: "sent" } as const;

export async function testRoundScreen(bot: Bot, botId: number, notice = ""): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const { open, vip } = await signalChannels(bot, botId);
  const round = await loadRound();
  const ready = !round || round.state === "waiting";
  const problem = ready ? testRoundProblem(vip, open) : "";
  const keyboard = new InlineKeyboard();
  if (ready && !problem) keyboard.text("Send it once to VIP", "op:mk:vt:yes").danger().row();
  if (ready && problem) await addVipChoices(keyboard, vip);
  const posts = testRoundPosts();
  return screen([
    "<h3>{e:send} One test round for VIP</h3>",
    notice ? `<blockquote>${escapeHtml(notice)}</blockquote>` : "",
    problem ? `<blockquote>${escapeHtml(problem)}</blockquote>` : "",
    ready && !problem ? `<p><b>${posts.length} posts</b> go to <b>${escapeHtml(vip!.title)}</b> (${escapeHtml(vip!.members)} members), each one marked as a test. The public channel gets nothing. This works one time only.</p>` : "",
    ready ? "" : table(["Test round", STATE[round!.state]], [["Arrived", `${round!.arrived.length} of ${posts.length}`], ["Not sent", round!.missed.length ? round!.missed.join("; ") : "none"]]),
    ready ? `<details><summary>What is sent</summary>${table(["Post", "Card"], posts.map((post) => [post.name, post.photo ? "yes" : "text"]))}</details>` : "",
  ].join(""), withNav(keyboard, copy, "op:mk"));
}

async function setRound(state: "waiting" | "queued", actor: number): Promise<boolean> {
  const fresh: Round = { state, actor, since: new Date().toISOString(), next: 0, arrived: [], missed: [] };
  return Boolean(await sqlOne(
    `insert into system_settings (key, value, updated_at) values ($1, $2::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now() where system_settings.value->>'state' = 'waiting' returning key`,
    [KEY, JSON.stringify(fresh)],
  ));
}

/** The owner's tap. Sending 14 posts takes longer than Telegram waits for an answer, so it runs outside the tap. */
export async function queueTestRound(bot: Bot, botId: number, actor: number): Promise<string> {
  const { open, vip } = await signalChannels(bot, botId);
  const problem = testRoundProblem(vip, open);
  if (problem) return "Not sent.";
  if (!(await setRound("queued", actor))) return "The test round was already started.";
  return `Sending to ${vip!.title}. All posts should be there in about two minutes, and you get a message here.`;
}

async function tellOwners(bot: Bot, botId: number, notice: string): Promise<void> {
  for (const owner of await refreshOwnerIds()) {
    await sendPanelPreview(bot, owner, await testRoundScreen(bot, botId, notice)).catch(() => undefined);
  }
}

/** Every post is claimed before it is sent, so two runs at the same time or a crash never repeat one. */
export async function sendQueuedPosts(bot: Bot, botId: number, transport: TelegramTransport, spacingMs = 1500, budgetMs = 80_000): Promise<number> {
  const posts = testRoundPosts();
  const started = Date.now();
  const vipId = Number(await storedVipChannelId());
  let sent = 0;
  while (Date.now() - started < budgetMs) {
    const claim = await sqlOne<{ next: number }>(
      `update system_settings set value = jsonb_set(value, '{next}', to_jsonb((value->>'next')::int + 1)), updated_at = now()
        where key = $1 and value->>'state' = 'queued' and (value->>'next')::int < $2 returning (value->>'next')::int as next`,
      [KEY, posts.length],
    );
    if (!claim) break;
    const post = posts[claim.next - 1];
    const options = { channelPost: post.kind, vipTestRound: true };
    let list = "arrived";
    let line = post.name;
    try {
      const card = post.photo && transport.sendPhoto ? await post.photo().catch(() => null) : null;
      if (card && transport.sendPhoto) await transport.sendPhoto(vipId, card, LABEL + post.html, "test.png", options);
      else await transport.sendMessage(vipId, LABEL + post.html, options);
      if (post.photo && !card) line += " (without its card)";
      sent += 1;
    } catch (error) {
      list = "missed";
      line += `: ${safeErrorMessage(error)}`;
    }
    await sql(`update system_settings set value = jsonb_set(value, array[$2::text], (value->$2::text) || to_jsonb($3::text)), updated_at = now() where key = $1`, [KEY, list, line]);
    await new Promise((resolve) => setTimeout(resolve, spacingMs));
  }
  const round = await loadRound();
  if (round?.state === "queued" && round.next >= posts.length && (round.arrived.length + round.missed.length >= posts.length || round.quiet)) {
    const closed = await sqlOne("update system_settings set value = jsonb_set(value, '{state}', '\"used\"'), updated_at = now() where key = $1 and value->>'state' = 'queued' returning key", [KEY]);
    if (closed) {
      await enqueueOwnerLog("admin", `VIP test round done. Arrived: ${round.arrived.join(", ") || "none"}. Not sent: ${round.missed.join("; ") || "none"}.`);
      await tellOwners(bot, botId, `Test round done: ${round.arrived.length} of ${posts.length} posts arrived in your VIP channel.`);
    }
  }
  return sent;
}

const WAIT_MS = 2 * 3_600_000;

/**
 * The owner asked for this round in words, so it starts without a tap, but only in a channel that is
 * saved as VIP, carries the name the owner gave and lets the bot post. Otherwise the owner is told why once.
 */
export async function tickTestRound(bot: Bot, transport: TelegramTransport | null, spacingMs?: number): Promise<number> {
  const round = await loadRound();
  if (round?.state === "used" || !transport) return 0;
  const botId = (await bot.api.getMe()).id;
  if (!round || (round.state === "waiting" && Date.now() - Date.parse(round.since) < WAIT_MS)) {
    const { open, vip } = await signalChannels(bot, botId);
    const problem = testRoundProblem(vip, open) || (isVipName(vip!.title) ? "" : `The saved VIP channel is called ${vip!.title}. Is that the right one? Then tap Send.`);
    if (problem) {
      if (!round && await setRound("waiting", 0)) await tellOwners(bot, botId, `The VIP test round is not sent yet. ${problem}`);
      return 0;
    }
    await setRound("queued", 0);
  } else if (round.state === "waiting") return 0;
  return sendQueuedPosts(bot, botId, transport, spacingMs);
}
