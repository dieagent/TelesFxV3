import type { Bot } from "grammy";
import { InlineKeyboard } from "grammy";
import { waitingForRule } from "@/lib/analysis/swing";
import { escapeHtml } from "@/lib/bot/format";
import { sql } from "@/lib/db";
import { DEFAULT_PUBLIC, DEFAULT_VIP, loadMarketLists, MARKETS, marketPrice, marketSpec, saveMarketLists } from "@/lib/market/instruments";
import { freshPrice, loadMarketStates } from "@/lib/market/state";
import { storedVipChannelId, vipCandidates } from "@/lib/membership/channel";
import { loadCommercialSettings } from "@/lib/membership/settings";
import { storedChatId } from "@/lib/owner-ids";
import { loadAutomationState, setAutomation } from "@/lib/signals/automation";
import { CHANNEL_EXTRAS } from "@/lib/signals/extras";
import { calculationLots, loadLedger, LOT_CHOICES, money, readPlan, sumNet, tradeResult, usdRate, type LedgerRow } from "@/lib/signals/profit";
import { loadSignalSettings, readSetting, setSetting, STRATEGIES_OFF_BY_DEFAULT } from "@/lib/signals/settings";
import { classifyOutcome } from "@/lib/signals/stats";
import { applyProfile, BOT_BIO, BOT_DESCRIPTION, currentProfile } from "@/lib/telegram/profile";
import { formatDeskTime } from "@/lib/time/display";
import { loadOwnerPanelCopy } from "@/owner-panel/copy";
import type { PanelScreen } from "@/owner-panel/present";
import { screen, table, withNav } from "@/owner-panel/screens";

export const VIP_STARS = 5000;
export const VIP_DAYS = 30;
const PAGE = 8;

export type ChannelInfo = { id: number; title: string; members: string; canPost: boolean };
type Channels = { open: ChannelInfo | null; vip: ChannelInfo | null };

/** Live names, so the owner sees exactly which two channels the bot will post in. */
export async function signalChannels(bot: Bot, botId: number): Promise<Channels> {
  const read = async (raw: string | null): Promise<ChannelInfo | null> => {
    const id = Number(raw);
    if (!Number.isSafeInteger(id) || id >= 0) return null;
    const [chat, member, count] = await Promise.all([
      bot.api.getChat(id).catch(() => null),
      bot.api.getChatMember(id, botId).catch(() => null),
      bot.api.getChatMemberCount(id).catch(() => null),
    ]);
    const canPost = member?.status === "creator" || (member?.status === "administrator" && member.can_post_messages === true);
    return { id, title: chat && "title" in chat && chat.title ? chat.title : "Name not readable", members: count === null ? "unknown" : String(count), canPost };
  };
  const [open, vip] = await Promise.all([read(await storedChatId("signal_channel_id")), read(await storedVipChannelId())]);
  return { open, vip };
}

export function startProblems(channels: Channels): string[] {
  const problems: string[] = [];
  if (!channels.open) problems.push("No public signal channel is set.");
  else if (!channels.open.canPost) problems.push(`The bot cannot post in ${channels.open.title}. Make it admin with the right to post.`);
  if (!channels.vip) problems.push("No VIP channel is saved. Add the bot as admin to your VIP channel, then tap Use as VIP here. If it is admin already and no button shows, remove it from the channel and add it again.");
  else if (!channels.vip.canPost) problems.push(`The bot cannot post in ${channels.vip.title}. Make it admin with the right to post.`);
  if (channels.open && channels.vip && channels.open.id === channels.vip.id) problems.push("Public and VIP point to the same channel.");
  return problems;
}

/** A missed or buried confirm message must not block the owner: the same choice sits here too. */
export async function addVipChoices(keyboard: InlineKeyboard, saved: ChannelInfo | null): Promise<void> {
  for (const row of await vipCandidates()) {
    if (Number(row.chatId) !== saved?.id) keyboard.text(`Use as VIP: ${row.title.slice(0, 40)}`, `vipch:yes:${row.chatId}`).row();
  }
}

const channelRow = (label: string, info: ChannelInfo | null) => [label, info ? info.title : "not set", info ? info.members : "-", info ? (info.canPost ? "yes" : "no") : "-"];
const note = (text: string) => (text ? `<blockquote>${escapeHtml(text)}</blockquote>` : "");

export async function marketsScreen(channels: Channels, notice = ""): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const [lists, automation, settings, commercial] = [await loadMarketLists(), await loadAutomationState(), await loadSignalSettings(), await loadCommercialSettings()];
  const ready = lists.started && automation.running;
  const keyboard = new InlineKeyboard();
  if (ready) keyboard.text("Pause all signals", "op:auto:pause").danger().row();
  else keyboard.text("Start both channels", "op:mk:go").success().row();
  keyboard.text("Accuracy", "op:mk:acc").text("Profit and loss", "op:mk:pl:0").row();
  keyboard.text("Market lists", "op:mk:l").text("Signal rule", "op:mk:rr").row();
  if (!(await sql("select key from system_settings where key = 'vip_test_round'")).length) keyboard.text("One test round for VIP", "op:mk:vt").row();
  return screen([
    "<h3>{e:chart_up} Markets and signals</h3>",
    note(notice),
    table(["Channel", "Name", "Members", "Can post"], [channelRow("Public", channels.open), channelRow("VIP", channels.vip)]),
    table(["Setting", "Now"], [
      ["Signals", automation.running ? "running" : "paused"],
      ["Public markets", lists.started ? String(lists.public.length) : "gold only"],
      ["VIP markets", lists.started ? String(lists.vip.length) : "gold only"],
      ["VIP price", commercial.plan.starsPrice ? `${commercial.plan.starsPrice} Stars / ${commercial.plan.durationDays ?? "?"} days` : "not set"],
      ["Lot size for profit", `${await calculationLots()} lot`],
      ["Signal rule", settings.rewardTarget === "tp2" ? "reward checked on TP2" : "reward checked on TP1"],
    ]),
    ready ? "" : `<p>{e:info} Nothing is posted from the new markets until you start.</p>`,
  ].join(""), withNav(keyboard, copy, "op:home"), { prominentFirstButton: true });
}

export async function startConfirmScreen(channels: Channels): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const lists = await loadMarketLists();
  const problems = startProblems(channels);
  const keyboard = new InlineKeyboard();
  if (!problems.length) keyboard.text("Yes, start both", "op:mk:go:yes").danger().text("Cancel", "op:mk").row();
  else await addVipChoices(keyboard, channels.vip);
  return screen([
    `<h3>{e:warning} Start both channels?</h3>`,
    problems.length
      ? `<blockquote>${problems.map(escapeHtml).join("<br>")}</blockquote><p>Fix this first, then open this screen again.</p>`
      : [
        `<p>Real signals go out by themselves to <b>${escapeHtml(channels.open!.title)}</b> and <b>${escapeHtml(channels.vip!.title)}</b>.</p>`,
        lists.started ? "<p>Your market lists, VIP price and alerts stay as you set them.</p>" : table(["What changes", "Value"], [
          ["Public markets", DEFAULT_PUBLIC.join(", ")],
          ["VIP markets", `All ${DEFAULT_VIP.length}: the public ones and ${DEFAULT_VIP.filter((symbol) => !DEFAULT_PUBLIC.includes(symbol)).join(", ")}`],
          ["VIP price", `${VIP_STARS} Stars for ${VIP_DAYS} days`],
          ["News alerts", "on in both channels"],
          ["Session cards", "on in both channels"],
          ["Bot profile", "new bio, description and commands"],
        ]),
        "<p>{e:info} To stop everything later: /panel, then Pause.</p>",
      ].join(""),
  ].join(""), withNav(keyboard, copy, "op:mk"));
}

/** Everything the owner asked for, in one confirmed step. Each part can be changed again in the panel. */
export async function startBothChannels(bot: Bot, botId: number, actor: number): Promise<string> {
  const channels = await signalChannels(bot, botId);
  const problems = startProblems(channels);
  if (problems.length) return `Not started. ${problems.join(" ")}`;
  const lists = await loadMarketLists();
  let profile = "";
  if (!lists.started) {
    await setVipPrice(actor);
    await setSetting(CHANNEL_EXTRAS.sessions.key, true, actor);
    await setSetting(CHANNEL_EXTRAS.events.key, true, actor);
    profile = await applyProfile(bot.api, actor).then(() => "").catch(() => " The bot profile text could not be set, try it again from Settings.");
    // Last: this marks the first start as done, so a failure above can simply be tried again.
    await saveMarketLists({ public: DEFAULT_PUBLIC, vip: DEFAULT_VIP }, actor);
  }
  await setAutomation(true, actor);
  if (lists.started) return `Started again. Signals now go to ${channels.open!.title} and ${channels.vip!.title}. Your lists, price and alerts stay as you set them.`;
  return `Started. Signals now go to ${channels.open!.title} and ${channels.vip!.title}. VIP costs ${VIP_STARS} Stars for ${VIP_DAYS} days.${profile}`;
}

async function setVipPrice(actor: number): Promise<void> {
  const { updatePlanPrice } = await import("@/owner-panel/settings");
  await updatePlanPrice("vip_30d", VIP_STARS, actor);
  await sql("update subscription_plans set duration_days = $1, name = 'VIP membership' where code = 'vip_30d'", [VIP_DAYS]);
}

const place = (symbol: string, lists: { public: string[]; vip: string[] }) =>
  lists.public.includes(symbol) ? "Public + VIP" : lists.vip.includes(symbol) ? "VIP" : "Off";

export async function marketListScreen(notice = ""): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const lists = await loadMarketLists();
  const plan = lists.started ? lists : { public: DEFAULT_PUBLIC, vip: DEFAULT_VIP };
  const states = await loadMarketStates();
  const keyboard = new InlineKeyboard();
  if (lists.started) MARKETS.forEach((market, index) => {
    keyboard.text(`${market.symbol}: ${place(market.symbol, plan)}`, `op:mk:t:${market.symbol}`);
    if (index % 2) keyboard.row();
  });
  if (lists.started && MARKETS.length % 2) keyboard.row();
  keyboard.text("Market lists", "op:mk:l").row();
  return screen([
    "<h3>{e:chart_up} Market lists</h3>", note(notice),
    table(["Market", "Goes to", "Price", "Feed"], MARKETS.map((market) => {
      const state = states[market.symbol];
      return [market.symbol, place(market.symbol, plan), state?.price ? marketPrice(state.price, market.symbol) : "-", state ? state.note : lists.started ? "Checking" : "Checked after start"];
    })),
    lists.started ? "<p>Tap a market to switch it: Public + VIP, VIP only, off.</p>" : "<p>These lists become active when you start both channels.</p>",
    "<details><summary>When a market gets no signal</summary><p>A signal needs a live price, complete candles, a normal spread, no big news close by and a setup that passes the strategy rules. If one of these is missing, the market waits. Nothing is forced to get more signals.</p></details>",
  ].join(""), withNav(keyboard, copy, "op:mk"));
}

export async function toggleMarket(symbol: string, actor: number): Promise<string> {
  const lists = await loadMarketLists();
  if (!lists.started || !DEFAULT_VIP.includes(symbol)) return "";
  const now = place(symbol, lists);
  const without = { public: lists.public.filter((row) => row !== symbol), vip: lists.vip.filter((row) => row !== symbol) };
  const next = now === "Public + VIP" ? { public: without.public, vip: [...without.vip, symbol] }
    : now === "VIP" ? without
      : { public: [...without.public, symbol], vip: [...without.vip, symbol] };
  await saveMarketLists(next, actor);
  return `${symbol}: ${place(symbol, next)}`;
}

type Score = { sent: number; open: number; wins: number; losses: number; even: number; unclear: number; rate: string; averageR: string; net: number };
export function scoreOf(closed: LedgerRow[], open: number): Score {
  const kinds = closed.map((row) => classifyOutcome(row.status, row.rMultiple));
  const count = (kind: string) => kinds.filter((value) => value === kind).length;
  const [wins, losses] = [count("win"), count("loss")];
  const multiples = closed.filter((row) => row.status !== "AMBIGUOUS" && row.rMultiple !== null).map((row) => row.rMultiple!);
  return {
    sent: closed.length + open, open, wins, losses, even: count("breakeven"), unclear: count("ambiguous"),
    rate: wins + losses ? `${Math.round((wins / (wins + losses)) * 1000) / 10}%` : "no closes yet",
    averageR: multiples.length ? `${(multiples.reduce((sum, value) => sum + value, 0) / multiples.length).toFixed(2)}R` : "-",
    net: sumNet(closed),
  };
}

/** All strategies of the engine, in plain names. */
export const STRATEGY_NAMES: Record<string, string> = {
  trend_continuation: "Trend",
  pullback_entry: "Pullback",
  breakout_retest: "Breakout",
  liquidity_sweep: "Liquidity sweep",
  range_bound: "Range",
  index_dip: "Index dip (daily)",
  crypto_breakout: "Crypto breakout (daily)",
  gold_daily: "Gold daily",
};
const FEW = 20;
/** A percentage never stands alone: it carries the number of decided signals behind it. */
export function countedRate(score: Score): string {
  const decided = score.wins + score.losses;
  return decided ? `${score.rate} (${decided}${decided < FEW ? ", too few" : ""})` : "no closes yet";
}

function split(closed: LedgerRow[], running: LedgerRow[], first: string, groups: Array<{ name: string; match: (row: LedgerRow) => boolean }>): string {
  return table([first, "Sent", "W / L", "Accuracy", "P/L"], groups.map(({ name, match }) => {
    const score = scoreOf(closed.filter(match), running.filter(match).length);
    return [name, String(score.sent), `${score.wins} / ${score.losses}`, countedRate(score), money(score.net)];
  }));
}

export async function accuracyScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const ids = { Public: Number(await storedChatId("signal_channel_id")), VIP: Number(await storedVipChannelId()) };
  const data = await Promise.all((["Public", "VIP"] as const).map(async (name) => {
    const chatId = ids[name] < 0 ? ids[name] : 0;
    const [closed, open] = [await loadLedger({ chatId }), await loadLedger({ chatId, open: true })];
    return { name, closed, open, score: scoreOf(closed, open.length) };
  }));
  const [open, vip] = data.map((row) => row.score);
  const detail = data.map(({ name, closed, open: running }) => {
    const rows = [...closed, ...running];
    const symbols = DEFAULT_VIP.filter((symbol) => rows.some((row) => row.symbol === symbol));
    const byHand = rows.some((row) => !STRATEGY_NAMES[row.strategyCode]);
    const strategies = [
      ...Object.entries(STRATEGY_NAMES).map(([code, label]) => ({ name: label, match: (row: LedgerRow) => row.strategyCode === code })),
      ...(byHand ? [{ name: "Made by you", match: (row: LedgerRow) => !STRATEGY_NAMES[row.strategyCode] }] : []),
    ];
    return `<details><summary>${name}, by strategy</summary>${split(closed, running, "Strategy", strategies)}</details>`
      + `<details><summary>${name}, by chart</summary>${symbols.length
        ? split(closed, running, "Chart", symbols.map((symbol) => ({ name: symbol, match: (row) => row.symbol === symbol })))
        : "<p>No signal has been posted here yet.</p>"}</details>`;
  }).join("");
  const keyboard = new InlineKeyboard().text("Profit and loss", "op:mk:pl:0").text("Accuracy", "op:mk:acc").row()
    .text("Old and new rules", "op:mk:rules").row();
  return screen([
    "<h3>{e:stats} Accuracy: public and VIP</h3>",
    table(["", "Public", "VIP"], [
      ["Accuracy", countedRate(open), countedRate(vip)],
      ["Signals sent", String(open.sent), String(vip.sent)],
      ["Running", String(open.open), String(vip.open)],
      ["Wins", String(open.wins), String(vip.wins)],
      ["Losses", String(open.losses), String(vip.losses)],
      ["Break-even", String(open.even), String(vip.even)],
      ["Unclear", String(open.unclear), String(vip.unclear)],
      ["Average result", open.averageR, vip.averageR],
      ["Calculated P/L", money(open.net), money(vip.net)],
    ]),
    detail,
    "<details><summary>How it is counted</summary><p>Only signals that were really posted in that channel count. Accuracy is wins divided by wins and losses. Break-even and unclear results stay out of it. The number in brackets is how many signals the figure rests on: under 20 it can still change a lot. VIP also gets every public market, so a public signal counts in both columns.</p></details>",
  ].join(""), withNav(keyboard, copy, "op:mk"));
}

/** When the spread, stop and one-per-market limits went live. A signal belongs to the rules it was made under. */
export const NEW_RULES_SINCE = "2026-12-31T00:26:00.000Z";

/** The bot's own signals before and after the limits. Signals made by hand never pass them, so they stay out. */
export async function rulesScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const ids = { Public: Number(await storedChatId("signal_channel_id")), VIP: Number(await storedVipChannelId()) };
  const isNew = (row: LedgerRow) => Date.parse(row.createdAt) >= Date.parse(NEW_RULES_SINCE);
  const data = await Promise.all((["VIP", "Public"] as const).map(async (name) => {
    const chatId = ids[name] < 0 ? ids[name] : 0;
    const automatic = (rows: LedgerRow[]) => rows.filter((row) => Object.hasOwn(STRATEGY_NAMES, row.strategyCode));
    const [closed, open] = [automatic(await loadLedger({ chatId })), automatic(await loadLedger({ chatId, open: true }))];
    const part = (match: (row: LedgerRow) => boolean) => scoreOf(closed.filter(match), open.filter(match).length);
    return { name, closed: closed.filter(isNew), open: open.filter(isNew), before: part((row) => !isNew(row)), after: part(isNew) };
  }));
  const keyboard = new InlineKeyboard().text("Accuracy", "op:mk:acc").text("Old and new rules", "op:mk:rules").row();
  return screen([
    "<h3>{e:stats} Old and new rules</h3>",
    `<p>New rules count from ${escapeHtml(formatDeskTime(NEW_RULES_SINCE, "Asia/Kolkata"))}.</p>`,
    ...data.map(({ name, before, after }) => table([name, "Old rules", "New rules"], [
      ["Accuracy", countedRate(before), countedRate(after)],
      ["Signals sent", String(before.sent), String(after.sent)],
      ["Running", String(before.open), String(after.open)],
      ["Wins", String(before.wins), String(after.wins)],
      ["Losses", String(before.losses), String(after.losses)],
      ["Break-even", String(before.even), String(after.even)],
      ["Average result", before.averageR, after.averageR],
      ["Calculated P/L", money(before.net), money(after.net)],
    ])),
    ...data.map(({ name, closed, open }) => `<details><summary>${name}, new rules by strategy</summary>${split(closed, open, "Strategy",
      Object.entries(STRATEGY_NAMES).map(([code, label]) => ({ name: label, match: (row) => row.strategyCode === code })))}</details>`),
    "<details><summary>How it is counted</summary><p>A signal belongs to the rules it was made under, also when it ends later. Only signals the bot made itself and really posted count, so these numbers can be lower than on the other screens. Accuracy is wins divided by wins and losses. Under 20 results it can still change a lot. The average result shows it better: above 0R earns, below 0R loses.</p></details>",
  ].join(""), withNav(keyboard, copy, "op:mk"));
}

const RESULT = { win: "Win", loss: "Loss", breakeven: "Break-even", ambiguous: "Unclear", open: "Open" } as const;

export async function ledgerScreen(page: number, notice = ""): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const all = await loadLedger();
  const pages = Math.max(1, Math.ceil(all.length / PAGE));
  const at = Math.min(Math.max(0, Number.isInteger(page) ? page : 0), pages - 1);
  const rows = all.slice(at * PAGE, (at + 1) * PAGE);
  const running = await loadLedger({ open: true, limit: 10 });
  const states = await loadMarketStates();
  const lots = await calculationLots();
  const since = (days: number) => sumNet(all.filter((row) => row.closedAt && Date.now() - Date.parse(row.closedAt) <= days * 86_400_000));
  const keyboard = new InlineKeyboard();
  LOT_CHOICES.forEach((choice, index) => {
    keyboard.text(`${choice === lots ? "✓ " : ""}${choice} lot`, `op:mk:lot:${choice}`);
    if (index % 3 === 2) keyboard.row();
  });
  if (at > 0) keyboard.text("Newer", `op:mk:pl:${at - 1}`);
  if (at < pages - 1) keyboard.text("Older", `op:mk:pl:${at + 1}`);
  if (pages > 1) keyboard.row();
  const live = await liveRows(running, states);
  return screen([
    "<h3>{e:profit} Profit and loss</h3>", note(notice),
    "<p>Calculated from the recorded levels. No real account, no real order.</p>",
    table(["Period", "Result"], [["Last 24 hours", money(since(1))], ["Last 7 days", money(since(7))], ["All signals", money(sumNet(all))]]),
    rows.length
      ? table(["Signal", "Result", "Pips", "Lot", "P/L"], rows.map((row) => [
        `${row.symbol} ${row.direction === "SHORT" ? "SELL" : "BUY"} ${row.publicId}`,
        RESULT[classifyOutcome(row.status, row.rMultiple)],
        row.pips === null ? "-" : String(row.pips),
        String(row.result?.lots ?? lots),
        row.status === "AMBIGUOUS" ? "not counted" : row.result ? money(row.result.net) : "no rate",
      ]))
      : "<p>No posted signal has ended yet. Every close shows up here by itself.</p>",
    live,
    rows.length ? `<details><summary>Entry, exit and costs</summary>${table(["Signal", "Entry", "Exit", "Spread cost", "Closed"], rows.map((row) => [
      row.publicId, marketPrice(row.entry, row.symbol), row.exit === null ? "-" : marketPrice(row.exit, row.symbol),
      row.result?.cost === null || row.result?.cost === undefined ? "-" : row.result.spread === null ? "not recorded" : `$${row.result.cost.toFixed(2)}`,
      row.closedAt ? formatDeskTime(row.closedAt, "Asia/Kolkata") : "-",
    ]))}</details>` : "",
    `<details><summary>How it is calculated</summary><p>Price move × lot × contract size, minus the spread at the signal, in US dollars. The whole lot stays open until the signal ends, so TP1 alone does not book a part. Commission, swap and slippage are not included.</p><p>1 lot here: ${MARKETS.map((market) => `${market.symbol} ${market.contract.toLocaleString("en-US")}`).join(", ")} units. Brokers use different lots for indices and crypto, so check yours.</p><p>A new lot size counts for new signals only. Page ${at + 1} of ${pages}.</p></details>`,
  ].join(""), withNav(keyboard, copy, "op:mk"));
}

async function liveRows(running: LedgerRow[], states: Awaited<ReturnType<typeof loadMarketStates>>): Promise<string> {
  const active = running.filter((row) => row.status !== "PENDING_ENTRY");
  if (!running.length) return "";
  const evidence = await sql<{ public_id: string; source_evidence: unknown }>("select public_id, source_evidence from signals where public_id = any($1::text[])", [active.map((row) => row.publicId)]);
  const plans = new Map(evidence.map((row) => [row.public_id, row.source_evidence]));
  const rows = active.map((row) => {
    const price = freshPrice(states, row.symbol);
    const market = marketSpec(row.symbol);
    const result = price === null ? null : tradeResult({ market, direction: row.direction, entry: row.entry, exit: price, plan: readPlan(plans.get(row.publicId), row.symbol), rate: usdRate(market, price, states) });
    return [`${row.symbol} ${row.direction === "SHORT" ? "SELL" : "BUY"}`, marketPrice(row.entry, row.symbol), price === null ? "closed now" : marketPrice(price, row.symbol), result ? money(result.net) : "-"];
  });
  const waiting = running.length - active.length;
  return `<details><summary>Running now: ${active.length}${waiting ? `, waiting for entry: ${waiting}` : ""}</summary>${rows.length ? table(["Signal", "Entry", "Now", "Open P/L"], rows) : "<p>No signal is in a trade right now.</p>"}</details>`;
}

export async function rewardRuleScreen(notice = ""): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const settings = await loadSignalSettings();
  const second = settings.rewardTarget === "tp2";
  const keyboard = new InlineKeyboard().text(second ? "Switch back to TP1" : "Check reward on TP2", `op:mk:rr:${second ? "tp1" : "tp2"}`).row();
  const off = new Set(settings.strategiesOff);
  for (const [code, name] of Object.entries(STRATEGY_NAMES)) keyboard.text(`${off.has(code) ? "Turn on" : "Turn off"}: ${name}`, `op:mk:st:${code}`).row();
  return screen([
    "<h3>{e:risk_guard} Signal rule</h3>", note(notice),
    table(["Rule", "Now"], [["Minimum reward / risk", String(settings.minRewardRisk)], ["Checked on", second ? "TP2" : "TP1"], ["Largest spread", `${Math.round(settings.maxSpreadShare * 100)}% of the stop`], ["Smallest stop", `${settings.minStopAtr} x hourly range`], ["Open per market", String(Math.min(settings.maxConcurrent, settings.maxPerMarket))]]),
    table(["Strategy", "Now"], Object.entries(STRATEGY_NAMES).map(([code, name]) => [name, `${off.has(code) ? "off" : "on"}${waitingForRule(code) ? " (no tested rule yet, never fires)" : ""}`])),
    `<p><b>Why this matters:</b> four of the five fast strategies put TP1 at 1R. With the check on TP1 and a minimum of ${settings.minRewardRisk}, those four can never send a signal. Only the range strategy can.</p>`,
    "<p><b>Checked on TP2:</b> all five fast ones can send signals. Entry, stop and target prices stay the same. On past prices these five together stayed a little below break-even, so watch the accuracy screen.</p>",
    "<p><b>The daily strategies</b> have their own fixed targets and don't use this check. Index dip: NAS100, US500, US30. Crypto breakout: BTCUSD, ETHUSD. Together about one signal a week. Gold daily: XAUUSD only, starts off until a tested rule is in.</p>",
  ].join(""), withNav(keyboard, copy, "op:mk"));
}

const asCodes = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

/** Switches one strategy on or off for new signals. Open signals keep running to their result. */
export async function toggleStrategy(code: string, actor: number): Promise<string> {
  if (!Object.hasOwn(STRATEGY_NAMES, code)) return "";
  const { strategiesOff } = await loadSignalSettings();
  const on = strategiesOff.includes(code);
  const [storedOff, storedOn] = [asCodes(await readSetting<unknown>("strategies_off")), asCodes(await readSetting<unknown>("strategies_on"))];
  await setSetting("strategies_off", on ? storedOff.filter((item) => item !== code) : [...new Set([...storedOff, code])], actor);
  // A strategy that starts off also needs to be remembered as switched on.
  const nextOn = on && STRATEGIES_OFF_BY_DEFAULT.includes(code) ? [...new Set([...storedOn, code])] : storedOn.filter((item) => on || item !== code);
  if (nextOn.length !== storedOn.length) await setSetting("strategies_on", nextOn, actor);
  return `${STRATEGY_NAMES[code]} is ${on ? "on" : "off"} for new signals.`;
}

export async function profileScreen(bot: Bot, notice = ""): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const now = await currentProfile(bot.api);
  const same = now.bio === BOT_BIO && now.description === BOT_DESCRIPTION;
  const keyboard = new InlineKeyboard();
  if (!same) keyboard.text("Set this profile text", "op:set:bio:yes").success().row();
  return screen([
    "<h3>{e:profile} Bot profile text</h3>", note(notice),
    `<p><b>Bio</b><br>${escapeHtml(BOT_BIO)}</p>`,
    `<p><b>Description</b><br>${escapeHtml(BOT_DESCRIPTION).replaceAll("\n", "<br>")}</p>`,
    `<p>${same ? "This text is set on the bot." : "This text is not set yet."}</p>`,
    same ? "" : `<details><summary>What is set now</summary><p><b>Bio:</b> ${escapeHtml(now.bio || "empty")}</p><p><b>Description:</b> ${escapeHtml(now.description || "empty")}</p></details>`,
  ].join(""), withNav(keyboard, copy, "op:set"));
}
