import { marketPrice } from "@/lib/market/instruments";
import { InlineKeyboard } from "grammy";
import { escapeHtml } from "@/lib/bot/format";
import { formatDeskTime } from "@/lib/time/display";

function formatIst(value: string | Date | null | undefined): string {
  if (!value) return "unavailable";
  const formatted = formatDeskTime(value, "Asia/Kolkata");
  return formatted === "time unavailable" ? "unavailable" : formatted;
}
import { loadOwnerPanelCopy, t } from "@/owner-panel/copy";
import { loadOwnerStats, loadPanelHealth, recentAuditRows, recentJobRows, recentReferralRows, signalsToday } from "@/owner-panel/stats";
import { historySignals, openSignals, pendingSignals, renderSignalPreview, signalDetail } from "@/owner-panel/signals";
import { audienceChatIds, broadcastProgress } from "@/owner-panel/broadcast";
import { CHANNEL_EXTRAS, extraEnabled, teaserMissing, type ChannelExtra } from "@/lib/signals/extras";
import { loadSignalSettings } from "@/lib/signals/settings";
import { loadCommercialSettings } from "@/lib/membership/settings";
import { settingsSnapshot } from "@/owner-panel/settings";
import { findUsers, loadUserCard } from "@/owner-panel/users";
import type { PanelScreen } from "@/owner-panel/present";
import type { PanelSession } from "@/owner-panel/session";
import { formatPrice } from "@/lib/bot/format";
import { fillAutomation, loadAutomationState, statusText } from "@/lib/signals/automation";

function nav(copy: Record<string, string>, back: string): InlineKeyboard {
  return new InlineKeyboard().text(t(copy, "back"), back).text(t(copy, "home"), "nav:home");
}

/** Back + Home row appended to any keyboard. */
export function withNav(keyboard: InlineKeyboard, copy: Record<string, string>, back: string): InlineKeyboard {
  return keyboard.row().text(t(copy, "back"), back).text(t(copy, "home"), "nav:home");
}

function confirmKeyboard(copy: Record<string, string>, yes: string, yesData: string, back: string): InlineKeyboard {
  return withNav(new InlineKeyboard().text(yes, yesData).danger().text(t(copy, "cancel"), back), copy, back);
}

export function screen(html: string, keyboard: InlineKeyboard, extra: Partial<PanelScreen> = {}): PanelScreen {
  const buttons: string[] = [];
  for (const row of keyboard.inline_keyboard) {
    for (const button of row) buttons.push(button.text);
  }
  return { html, keyboard, buttons, ...extra };
}

export function table(headers: string[], rows: string[][]): string {
  const head = `<tr>${headers.map((cell) => `<th>${escapeHtml(cell)}</th>`).join("")}</tr>`;
  const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("");
  return `<table bordered striped>${head}${body}</table>`;
}

export async function homeScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const stats = await loadOwnerStats();
  const [today, health] = await Promise.all([signalsToday(), loadPanelHealth()]);
  const pending = await pendingSignals();
  const automation = await loadAutomationState();
  const keyboard = new InlineKeyboard();
  if (automation.running) keyboard.text(t(copy, "automation_pause"), "op:auto:pause").danger().row();
  else keyboard.text(t(copy, "automation_start"), "op:auto:start").success().row();
  keyboard
    .text(t(copy, "signals"), "op:sig")
    .text(t(copy, "broadcast"), "op:bc").row()
    .text(t(copy, "users"), "op:usr")
    .text(t(copy, "settings"), "op:set").row()
    .text(t(copy, "stats"), "op:stats")
    .text(t(copy, "logs"), "op:log").row()
    .text(t(copy, "settings_vip"), "op:vip").row()
    .text("Markets", "op:mk")
    .text("Accuracy", "op:mk:acc").row()
    .text("Profit and loss", "op:mk:pl:0").row()
    .text(t(copy, "back"), "nav:home")
    .text(t(copy, "home"), "op:home");
  const detailKeys = Object.keys(copy).filter((key) => /^automation_detail(_\d+)?$/.test(key));
  const detailKey = detailKeys.length ? detailKeys[Math.floor(Math.random() * detailKeys.length)] : "automation_detail";
  const channel = escapeHtml(automation.channel || t(copy, "automation_no_channel"));
  const html = [
    `<h2>{e:settings} ${escapeHtml(t(copy, "home_title"))}</h2>`,
    `<blockquote>${await statusText(automation, copy, escapeHtml)}<br>${fillAutomation(t(copy, detailKey), { channel })}</blockquote>`,
    table(
      ["Metric", "Value"],
      [
        ["Total users", stats.users],
        ["New today", stats.newToday],
        ["VIP active", stats.activeVips],
        ["Revenue today", `${stats.revenueToday} Stars`],
        ["Signals today", today],
        ["Pending approval", String(pending.length)],
        ["Bot health", health.database === "ok" ? `ok · gold ${health.gold} · ${health.market}` : "database error"],
      ],
    ),
    `<details><summary>{e:info} How the panel is organised</summary><p>${escapeHtml(t(copy, "home_intro"))}</p><p>Signals, broadcast, users, settings, stats, logs, and VIP channel each open their own sub-menus. Back and Home sit at the bottom of every screen.</p></details>`,
    `<footer>{e:time} ${escapeHtml(formatIst(new Date()))}</footer>`,
  ].join("");
  return screen(html, keyboard, { prominentFirstButton: true });
}

export async function deniedScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  return screen(
    `<h3>Owner panel</h3><p>${escapeHtml(t(copy, "denied"))}</p>`,
    new InlineKeyboard().text(t(copy, "back"), "nav:back").text(t(copy, "home"), "nav:home"),
  );
}

export async function statsHubScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const stats = await loadOwnerStats();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "stats_users"), "op:stats:u")
    .text(t(copy, "stats_revenue"), "op:stats:r").row()
    .text(t(copy, "stats_signals"), "op:stats:s")
    .text(t(copy, "stats_referrals"), "op:stats:f").row()
    .text(t(copy, "back"), "op:home")
    .text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>${escapeHtml(t(copy, "stats_title"))}</h3>`,
    table(
      ["Metric", "Value"],
      [
        ["Users", stats.users],
        ["Active VIPs", stats.activeVips],
        ["Stars today", `${stats.revenueToday} XTR`],
        ["Win rate", stats.winRate],
        ["Referrals", stats.referrals],
      ],
    ),
    `<details><summary>Win-rate definition</summary><p>${escapeHtml(stats.winRateDefinition)}</p></details>`,
    Number(stats.users) === 0 ? `<p>${escapeHtml(t(copy, "stats_empty"))}</p>` : "",
    `<p>Updated ${escapeHtml(formatIst(new Date()))}</p>`,
  ].join("");
  return screen(html, keyboard);
}

export async function statsUsersScreen(channels: string[][] = []): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const stats = await loadOwnerStats();
  const html = [
    `<h3>${escapeHtml(t(copy, "stats_users"))}</h3>`,
    table(["Metric", "Value"], [
      ["Total users", stats.users],
      ["New today", stats.newToday],
      ["New in 7 days", stats.new7d],
      ["Active VIPs", stats.activeVips],
      ["Free users", String(Math.max(0, Number(stats.users) - Number(stats.activeVips)))],
      ["Expired or closed VIP", stats.expiredVips],
      ...channels,
    ]),
    `<details><summary>Notes</summary><p>VIP counts come from membership records only.</p></details>`,
  ].join("");
  const keyboard = new InlineKeyboard()
    .text(t(copy, "settings_vip"), "op:stats:vip").row()
    .text(t(copy, "back"), "op:stats")
    .text(t(copy, "home"), "nav:home");
  return screen(html, keyboard);
}

export async function statsRevenueScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const stats = await loadOwnerStats();
  const html = [
    `<h3>${escapeHtml(t(copy, "stats_revenue"))}</h3>`,
    table(["Window", "Stars", "Payments"], [
      ["Today", stats.revenueToday, stats.paymentsToday],
      ["7 days", stats.revenue7d, stats.payments7d],
      ["30 days", stats.revenue30d, stats.payments30d],
    ]),
    `<details><summary>Scope</summary><p>Verified Stars payments only. Trading results are listed under signals.</p></details>`,
  ].join("");
  return screen(html, nav(copy, "op:stats"));
}

export async function statsSignalsScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const stats = await loadOwnerStats();
  const html = [
    `<h3>${escapeHtml(t(copy, "stats_signals"))}</h3>`,
    table(["Metric", "Value"], [
      ["Stored signals", stats.signals],
      ["Published", stats.published],
      ["Decided", stats.decided],
      ["Wins", stats.wins],
      ["Losses", stats.losses],
      ["Break-even", stats.breakevens],
      ["Win rate", stats.winRate],
      ["Average result", stats.averageR],
    ]),
    `<details><summary>Definition</summary><p>${escapeHtml(stats.winRateDefinition)}</p></details>`,
  ].join("");
  return screen(html, withNav(new InlineKeyboard().text("Old and new rules", "op:mk:rules"), copy, "op:stats"));
}

export async function statsReferralsScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const stats = await loadOwnerStats();
  const rows = await recentReferralRows();
  const html = [
    `<h3>${escapeHtml(t(copy, "stats_referrals"))}</h3>`,
    table(["Metric", "Value"], [
      ["Partners", stats.partners],
      ["Attributed joins", stats.attributed],
    ]),
    rows.length
      ? table(["Code", "Joins"], rows.map((row) => [row.code, row.joins]))
      : `<p>${escapeHtml(t(copy, "stats_empty"))}</p>`,
    `<details><summary>Attribution</summary><p>Joins are first-touch start links recorded by the desk.</p></details>`,
  ].join("");
  return screen(html, nav(copy, "op:stats"));
}

export async function signalsHubScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const pending = await pendingSignals();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "signals_create"), "op:sig:new").row()
    .text(`${t(copy, "signals_pending")} (${pending.length})`, "op:sig:pend").row()
    .text(t(copy, "signals_open"), "op:sig:open")
    .text(t(copy, "signals_history"), "op:sig:hist").row()
    .text(t(copy, "back"), "op:home")
    .text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>${escapeHtml(t(copy, "signals_title"))}</h3>`,
    `<p>Create a setup, preview the card, then approve it for the channel.</p>`,
    `<details><summary>Publication</summary><p>Approve publishes only when publication is enabled and a channel id is configured.</p></details>`,
  ].join("");
  return screen(html, keyboard);
}

export async function signalSideScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "signal_long"), "op:sig:L").success()
    .text(t(copy, "signal_short"), "op:sig:S").danger().row()
    .text(t(copy, "back"), "op:sig")
    .text(t(copy, "home"), "nav:home");
  return screen(`<h3>${escapeHtml(t(copy, "signal_side"))}</h3><p>XAUUSD only. Pick long or short.</p>`, keyboard);
}

export async function signalEntryScreen(session: PanelSession): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "signal_entry_live"), "op:sig:live").row()
    .text(t(copy, "signal_entry_type"), "op:sig:etype").row()
    .text(t(copy, "back"), "op:sig:new")
    .text(t(copy, "home"), "nav:home");
  return screen(
    `<h3>${escapeHtml(t(copy, "signal_entry"))}</h3><p>Side: <b>${escapeHtml(session.signal?.direction ?? "unavailable")}</b></p><p>Use the live mid or type a price.</p>`,
    keyboard,
  );
}

export async function signalWaitScreen(title: string, hint: string, back: string): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  return screen(`<h3>${escapeHtml(title)}</h3><p>${escapeHtml(hint)}</p>`, nav(copy, back));
}

export async function signalPreviewScreen(session: PanelSession): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const preview = await renderSignalPreview(session.signal ?? {});
  const keyboard = new InlineKeyboard()
    .text(t(copy, "signal_save"), "op:sig:save").success().row()
    .text(t(copy, "back"), "op:sig:new")
    .text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>${escapeHtml(t(copy, "signal_preview"))}</h3>`,
    preview.html,
    `<details><summary>Levels</summary><p>Entry ${escapeHtml(formatPrice(session.signal?.entry))} · SL ${escapeHtml(formatPrice(session.signal?.stopLoss))} · TP1 ${escapeHtml(formatPrice(session.signal?.tp1 ?? null))}</p></details>`,
  ].join("");
  return screen(html, keyboard, preview.photo ? { photo: preview.photo, photoName: "signal-preview.png" } : {});
}

export async function signalListScreen(kind: "pend" | "open" | "hist"): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const rows = kind === "pend" ? await pendingSignals() : kind === "open" ? await openSignals() : await historySignals();
  const title = kind === "pend" ? t(copy, "signals_pending") : kind === "open" ? t(copy, "signals_open") : t(copy, "signals_history");
  const keyboard = new InlineKeyboard();
  for (const row of rows.slice(0, 6)) {
    keyboard.text(`${row.public_id} · ${row.direction}`, `op:sig:v:${row.public_id}`).row();
  }
  keyboard.text(t(copy, "back"), "op:sig").text(t(copy, "home"), "nav:home");
  const html = rows.length
    ? [
        `<h3>${escapeHtml(title)}</h3>`,
        table(
          ["Id", "Side", "Status", "Created"],
          rows.map((row) => [row.public_id, row.direction, row.status, formatIst(row.data_timestamp)]),
        ),
      ].join("")
    : `<h3>${escapeHtml(title)}</h3><p>${escapeHtml(t(copy, "signals_empty"))}</p>`;
  return screen(html, keyboard);
}

export async function signalViewScreen(publicId: string): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const detail = await signalDetail(publicId);
  if (!detail) {
    return screen(`<h3>Signal</h3><p>${escapeHtml(t(copy, "signals_empty"))}</p>`, nav(copy, "op:sig"));
  }
  const preview = await renderSignalPreview({
    publicId,
    direction: detail.signal.direction,
    entry: Number(detail.signal.entry),
    stopLoss: Number(detail.signal.stop_loss),
    tp1: detail.targets.find((item) => item.index === 1)?.price ?? null,
    tp2: detail.targets.find((item) => item.index === 2)?.price ?? null,
    tp3: detail.targets.find((item) => item.index === 3)?.price ?? null,
  }, detail.signal.symbol ?? "XAUUSD");
  const keyboard = new InlineKeyboard();
  if (detail.signal.status === "PENDING_APPROVAL") {
    keyboard.text(t(copy, "signal_approve"), `op:sig:ok:${publicId}`).success();
    keyboard.text(t(copy, "signal_reject"), `op:sig:no:${publicId}`).danger().row();
    keyboard.text(t(copy, "signal_edit"), `op:sig:ed:${publicId}`).row();
  }
  if (!["CLOSED", "REJECTED", "EXPIRED", "CANCELLED"].includes(detail.signal.status)) {
    keyboard.text(t(copy, "signal_close"), `op:sig:cl:${publicId}`).danger().row();
  }
  keyboard.text(t(copy, "back"), "op:sig").text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>${escapeHtml(publicId)}</h3>`,
    table(["Field", "Value"], [
      ["Status", detail.signal.status],
      ["Market", detail.signal.symbol ?? "XAUUSD"],
      ["Side", detail.signal.direction],
      ["Entry", marketPrice(Number(detail.signal.entry), detail.signal.symbol)],
      ["Stop", marketPrice(Number(detail.signal.stop_loss), detail.signal.symbol)],
      ["Data time", formatIst(detail.signal.data_timestamp)],
    ]),
    `<details><summary>Card text</summary><p>${detail.card}</p></details>`,
  ].join("");
  return screen(html, keyboard, preview.photo ? { photo: preview.photo, photoName: `${publicId}.png` } : {});
}

export async function broadcastHubScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "broadcast_new"), "op:bc:new").row()
    .text(t(copy, "back"), "op:home")
    .text(t(copy, "home"), "nav:home");
  return screen(
    `<h3>${escapeHtml(t(copy, "broadcast_title"))}</h3><p>Compose text, optionally attach a card, preview, then confirm.</p><details><summary>Rate limit</summary><p>Sends go through the broadcast queue with spacing between recipients.</p></details>`,
    keyboard,
  );
}

export async function broadcastCardScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "broadcast_card"), "op:bc:card").row()
    .text(t(copy, "broadcast_no_card"), "op:bc:nocard").row()
    .text(t(copy, "back"), "op:bc")
    .text(t(copy, "home"), "nav:home");
  return screen(`<h3>Card</h3><p>Attach the announcement card in the same message as the text?</p>`, keyboard);
}

export async function broadcastAudienceScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "broadcast_all"), "op:bc:all")
    .text(t(copy, "broadcast_vip"), "op:bc:vip").row()
    .text(t(copy, "broadcast_free"), "op:bc:free").row()
    .text(t(copy, "back"), "op:bc")
    .text(t(copy, "home"), "nav:home");
  return screen(`<h3>${escapeHtml(t(copy, "broadcast_audience"))}</h3>`, keyboard);
}

export async function broadcastPreviewScreen(session: PanelSession): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const audience = session.broadcast?.audience ?? "all";
  const recipients = await audienceChatIds(audience);
  const keyboard = new InlineKeyboard()
    .text(t(copy, "broadcast_confirm"), "op:bc:cfm").row()
    .text(t(copy, "back"), "op:bc")
    .text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>${escapeHtml(t(copy, "broadcast_preview"))}</h3>`,
    table(["Field", "Value"], [
      ["Audience", audience],
      ["Recipients", String(recipients.length)],
      ["Card", session.broadcast?.withCard ? "yes" : "no"],
    ]),
    `<blockquote>${escapeHtml(session.broadcast?.text ?? "")}</blockquote>`,
    recipients.length ? "" : `<p>${escapeHtml(t(copy, "broadcast_empty"))}</p>`,
  ].join("");
  let photo: Buffer | undefined;
  if (session.broadcast?.withCard) {
    try {
      const { previewBroadcastCard } = await import("@/owner-panel/broadcast");
      photo = await previewBroadcastCard();
    } catch {
      photo = undefined;
    }
  }
  return screen(html, keyboard, photo ? { photo, photoName: "broadcast-preview.png" } : {});
}

export async function broadcastConfirmScreen(session: PanelSession): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const audience = session.broadcast?.audience ?? "all";
  const recipients = await audienceChatIds(audience);
  const keyboard = new InlineKeyboard()
    .text(t(copy, "confirm_send"), "op:bc:go").danger()
    .text(t(copy, "cancel"), "op:bc:prev").row()
    .text(t(copy, "back"), "op:bc:prev")
    .text(t(copy, "home"), "nav:home");
  return screen(
    `<h3>${escapeHtml(t(copy, "broadcast_confirm"))}</h3><p>Send to <b>${recipients.length}</b> chats in <b>${escapeHtml(audience)}</b>?</p>`,
    keyboard,
  );
}

export async function broadcastProgressScreen(jobId: string): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const progress = await broadcastProgress(jobId);
  const keyboard = new InlineKeyboard()
    .text(t(copy, "broadcast_progress"), `op:bc:st:${jobId}`).row()
    .text(t(copy, "back"), "op:bc")
    .text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>Broadcast ${escapeHtml(jobId)}</h3>`,
    table(["Field", "Value"], [
      ["Status", progress.status],
      ["Sent", progress.sent],
      ["Failed", progress.failed],
      ["Queued", progress.queued],
      ["Total", progress.total],
      ["Started", formatIst(progress.createdAt)],
      ["Finished", formatIst(progress.finishedAt)],
    ]),
  ].join("");
  return screen(html, keyboard);
}

export async function settingsHubScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const snap = await settingsSnapshot();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "settings_prices"), "op:set:price")
    .text(t(copy, "settings_referral"), "op:set:ref").row()
    .text(t(copy, "settings_cards"), "op:set:card")
    .text(t(copy, "settings_menu"), "op:set:menu").row()
    .text(t(copy, "settings_emoji"), "op:set:emoji")
    .text(t(copy, "settings_copy"), "op:set:copy").row()
    .text(t(copy, "settings_publish"), "op:set:pub")
    .text(t(copy, "settings_vip"), "op:set:vip").row()
    .text(t(copy, "settings_extras"), "op:set:ex")
    .text("Bot profile text", "op:set:bio").row()
    .text(t(copy, "back"), "op:home")
    .text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>${escapeHtml(t(copy, "settings_title"))}</h3>`,
    table(["Setting", "Value"], [
      ["Plan", snap.commercial.plan.name],
      ["Stars", snap.commercial.plan.starsPrice === null ? "unset" : String(snap.commercial.plan.starsPrice)],
      ["Referral", snap.commercial.commission.percent === null ? "unset" : `${snap.commercial.commission.percent}%`],
      ["Publish mode", snap.signals.publishMode],
      ["Publication", snap.signals.publicationEnabled ? "on" : "off"],
    ]),
    `<details><summary>Stored editors</summary><p>Prices, referral percent, cards, menu config, emoji pools, copy variants, and publication mode each open on their own screen.</p></details>`,
  ].join("");
  return screen(html, keyboard);
}

export async function settingsPricesScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const snap = await settingsSnapshot();
  const keyboard = new InlineKeyboard();
  for (const plan of snap.plans) {
    keyboard.text(`${plan.code} · ${plan.stars_price ?? "unset"}`, `op:set:pl:${plan.code}`).row();
  }
  keyboard.text(t(copy, "back"), "op:set").text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>${escapeHtml(t(copy, "settings_prices"))}</h3>`,
    snap.plans.length
      ? table(["Plan", "Stars", "Days"], snap.plans.map((plan) => [plan.code, String(plan.stars_price ?? "unset"), String(plan.duration_days ?? "open")]))
      : `<p>No plans added yet.</p>`,
  ].join("");
  return screen(html, keyboard);
}

export async function settingsCardsScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const snap = await settingsSnapshot();
  const html = [
    `<h3>${escapeHtml(t(copy, "settings_cards"))}</h3>`,
    `<p>${escapeHtml(t(copy, "settings_cards_help"))}</p>`,
    table(["Template"], snap.cards.map((kind) => [kind])),
    `<details><summary>Existing flow</summary><p>/cardpreview price · /cardedit price copy.title Gold · /cardsave price</p></details>`,
  ].join("");
  return screen(html, nav(copy, "op:set"));
}

export async function settingsPublishScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const snap = await settingsSnapshot();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "settings_manual"), "op:set:man")
    .text(t(copy, "settings_auto"), "op:set:auto").row()
    .text(t(copy, "settings_pub_on"), "op:set:pon")
    .text(t(copy, "settings_pub_off"), "op:set:poff").row()
    .text(t(copy, "back"), "op:set")
    .text(t(copy, "home"), "nav:home");
  return screen(
    `<h3>${escapeHtml(t(copy, "settings_publish"))}</h3>${table(["Setting", "Value"], [
      ["Mode", snap.signals.publishMode],
      ["Publication", snap.signals.publicationEnabled ? "on" : "off"],
    ])}`,
    keyboard,
  );
}

/** One place for the posts the bot can make by itself. The notice line shows the last action. */
export async function settingsExtrasScreen(notice = ""): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const names = Object.keys(CHANNEL_EXTRAS) as ChannelExtra[];
  const on = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await extraEnabled(name)]))) as Record<ChannelExtra, boolean>;
  const signals = await loadSignalSettings();
  const missing = await teaserMissing();
  const plan = (await loadCommercialSettings()).plans[0];
  const keyboard = new InlineKeyboard();
  for (const name of names) {
    keyboard.text(`${on[name] ? "Turn off" : "Turn on"}: ${CHANNEL_EXTRAS[name].label}`, `op:set:ex:t:${name}`);
    if (on[name]) keyboard.danger();
    else keyboard.success();
    keyboard.row();
  }
  keyboard.text("Preview weekly card", "op:set:ex:p:weekly").text("Preview teaser", "op:set:ex:p:teaser").row();
  keyboard.text(t(copy, "back"), "op:set").text(t(copy, "home"), "nav:home");
  return screen(
    [
      `<h3>${escapeHtml(t(copy, "settings_extras"))}</h3>`,
      notice ? `<blockquote>${escapeHtml(notice)}</blockquote>` : "",
      table(["Post", "Now"], [
        ...names.map((name) => [CHANNEL_EXTRAS[name].label, on[name] ? "on" : "off"]),
        ["Signal publication", signals.publicationEnabled ? "on" : "off"],
        ["VIP price", plan?.starsPrice ? `${plan.starsPrice} Stars` : "not set"],
      ]),
      signals.publicationEnabled ? "" : "<p>{e:info} Publication is off, so none of these posts go out yet.</p>",
      missing.length ? `<p>{e:warning} The teaser still needs ${escapeHtml(missing.join(" and "))}.</p>` : "",
      "<details><summary>What each post does</summary><p><b>Early close post:</b> when you close a signal in this panel, the channel gets the close price and pips.</p><p><b>Weekly results card:</b> every Sunday from 10 AM IST, with all wins and losses of the week.</p><p><b>VIP teaser:</b> for markets that only VIP gets, the public channel shows a locked preview and later the result. Signals of the public markets keep their full levels there.</p><p><b>Session open cards:</b> one card when Sydney, Tokyo, London and New York open, with live prices.</p><p><b>News alerts:</b> up to 30 minutes before big scheduled news, with the charts that may move.</p></details>",
    ].join(""),
    keyboard,
  );
}

export async function settingsVipScreen(botApi?: {
  getChatMember: (chatId: number | string, userId: number) => Promise<Record<string, unknown>>;
  getChatMemberCount?: (chatId: number | string) => Promise<number>;
  getChat?: (chatId: number | string) => Promise<{ title?: string; type?: string }>;
  botId?: number;
}, back = "op:set", resync = "op:set:vip:rs"): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const { loadVipChannelSnapshot } = await import("@/lib/membership/channel");
  const snap = await loadVipChannelSnapshot(botApi ?? null, botApi?.botId ?? null);
  const keyboard = new InlineKeyboard()
    .text(t(copy, "settings_vip_resync"), resync).row()
    .text(t(copy, "back"), back)
    .text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>${escapeHtml(t(copy, "settings_vip"))}</h3>`,
    table(["Field", "Value"], [
      ["Channel", snap.title],
      ["Invite users", snap.inviteRight],
      ["Ban users", snap.banRight],
      ["Members", snap.memberCount],
      ["Active VIPs", snap.activeVips],
      ["Expiring soon", snap.expiringSoon],
    ]),
    snap.rightsOk ? "" : `<p>${escapeHtml(snap.missingRights)}</p>`,
    `<details><summary>Setup</summary><p>Create a private channel and add the bot as admin. The desk asks you to confirm, then saves the channel.</p></details>`,
  ].join("");
  return screen(html, keyboard);
}

export async function settingsJsonScreen(title: string, value: unknown, back = "op:set"): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  return screen(
    `<h3>${escapeHtml(title)}</h3><pre>${escapeHtml(JSON.stringify(value, null, 2))}</pre><p>${escapeHtml(t(copy, "settings_json_prompt"))}</p>`,
    nav(copy, back),
  );
}

export async function settingsMenuScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const snap = await settingsSnapshot();
  return screen(
    `<h3>${escapeHtml(t(copy, "settings_menu"))}</h3><pre>${escapeHtml(JSON.stringify(snap.menu, null, 2))}</pre><p>${escapeHtml(t(copy, "settings_json_prompt"))}</p><details><summary>Menu config</summary><p>This editor writes the existing menu_config setting used by hub navigation.</p></details>`,
    nav(copy, "op:set"),
  );
}

export async function settingsEmojiScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const pools = await settingsSnapshot().then((snap) => snap.emoji);
  const library = await (await import("@/owner-panel/settings")).listEmojiLibrary();
  const keyboard = new InlineKeyboard();
  const keys = [...new Set(pools.map((row) => row.key))].slice(0, 8);
  for (const key of keys) keyboard.text(key, `op:set:ek:${key}`).row();
  keyboard.text("Add pool row", "op:set:ea").row();
  keyboard.text(t(copy, "back"), "op:set").text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>${escapeHtml(t(copy, "settings_emoji"))}</h3>`,
    pools.length
      ? table(["Key", "Emoji", "Id", "Weight"], pools.slice(0, 12).map((row) => [row.key, row.emoji ?? "unavailable", row.custom_emoji_id, String(row.weight)]))
      : `<p>No emoji_map rows yet. Import a pack with /emojipack, then add a pool row.</p>`,
    `<details><summary>Library sample</summary><p>${library.map((row) => `${escapeHtml(row.emoji)} ${escapeHtml(row.custom_emoji_id)}`).join("<br>") || "Library is empty."}</p></details>`,
    `<p>Send <code>key custom_emoji_id weight</code> to add or update a pool row.</p>`,
  ].join("");
  return screen(html, keyboard);
}

export async function settingsCopyScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const situations = await (await import("@/owner-panel/settings")).listCopySituations();
  const variants = await (await import("@/owner-panel/settings")).listCopyVariants();
  const keyboard = new InlineKeyboard();
  for (const row of situations.slice(0, 8)) keyboard.text(`${row.situation} (${row.n})`, `op:set:cs:${row.situation}`).row();
  keyboard.text("Add variant", "op:set:ca").row();
  keyboard.text(t(copy, "back"), "op:set").text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>${escapeHtml(t(copy, "settings_copy"))}</h3>`,
    variants.length
      ? table(["Situation", "Variant", "On"], variants.slice(0, 12).map((row) => [row.situation, row.variant_id, row.enabled ? "yes" : "no"]))
      : `<p>No copy_variants rows yet. Add a situation and variant body.</p>`,
    `<details><summary>Rotation</summary><p>Enabled variants rotate per chat from the copy_variants table.</p></details>`,
  ].join("");
  return screen(html, keyboard);
}

export async function settingsCopySituationScreen(situation: string): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const variants = (await (await import("@/owner-panel/settings")).listCopyVariants()).filter((row) => row.situation === situation);
  const keyboard = new InlineKeyboard();
  for (const row of variants.slice(0, 8)) {
    keyboard.text(`${row.variant_id} · ${row.enabled ? "on" : "off"}`, `op:set:ct:${situation}:${row.variant_id}`).row();
  }
  keyboard.text("Edit body", `op:set:ce:${situation}`).row();
  keyboard.text(t(copy, "back"), "op:set:copy").text(t(copy, "home"), "nav:home");
  const html = variants.length
    ? `<h3>${escapeHtml(situation)}</h3>${variants.map((row) => `<details><summary>${escapeHtml(row.variant_id)}</summary><p>${escapeHtml(row.body)}</p></details>`).join("")}`
    : `<h3>${escapeHtml(situation)}</h3><p>No variants added for this situation yet.</p>`;
  return screen(html, keyboard);
}

export async function usersHubScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "users_search"), "op:usr:find").row()
    .text(t(copy, "settings_vip"), "op:usr:vip").row()
    .text(t(copy, "back"), "op:home")
    .text(t(copy, "home"), "nav:home");
  return screen(`<h3>${escapeHtml(t(copy, "users_title"))}</h3><p>Search by Telegram id or username, then grant, extend, revoke, ban, or unban. VIP channel shows rights, members, and a resync button.</p>`, keyboard);
}

export async function usersResultScreen(query: string): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const rows = await findUsers(query);
  const keyboard = new InlineKeyboard();
  for (const row of rows) {
    keyboard.text(`${row.telegram_user_id} @${row.username ?? "none"}`, `op:usr:v:${row.telegram_user_id}`).row();
  }
  keyboard.text(t(copy, "back"), "op:usr").text(t(copy, "home"), "nav:home");
  const html = rows.length
    ? `<h3>Results</h3>${table(["Id", "Username", "VIP"], rows.map((row) => [row.telegram_user_id, row.username ?? "unavailable", row.status ?? "none"]))}`
    : `<h3>Results</h3><p>${escapeHtml(t(copy, "users_empty"))}</p>`;
  return screen(html, keyboard);
}

export async function userViewScreen(telegramUserId: number): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const card = await loadUserCard(telegramUserId);
  if (!card) {
    return screen(`<h3>User</h3><p>${escapeHtml(t(copy, "users_missing"))}</p>`, nav(copy, "op:usr"));
  }
  const keyboard = new InlineKeyboard()
    .text(t(copy, "users_grant"), `op:usr:g:${telegramUserId}`)
    .text(t(copy, "users_extend"), `op:usr:e:${telegramUserId}`).row()
    .text(t(copy, "users_revoke"), `op:usr:r:${telegramUserId}`).danger().row()
    .add({
      text: card.is_blocked ? t(copy, "users_unban") : t(copy, "users_ban"),
      callback_data: card.is_blocked ? `op:usr:u:${telegramUserId}` : `op:usr:b:${telegramUserId}`,
      ...(card.is_blocked ? {} : { style: "danger" as const }),
    }).row()
    .text(t(copy, "back"), "op:usr")
    .text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>${escapeHtml(card.first_name ?? "Member")}</h3>`,
    table(["Field", "Value"], [
      ["Telegram id", card.telegram_user_id],
      ["Username", card.username ?? "unavailable"],
      ["VIP", card.status ?? "none"],
      ["Expiry", formatIst(card.expires_at)],
      ["Banned", card.is_blocked ? "yes" : "no"],
    ]),
  ].join("");
  return screen(html, keyboard);
}


export type ConfirmKind = "publish" | "close" | "ban" | "revoke" | "pub_on" | "auto";

export async function confirmScreen(kind: ConfirmKind, target: string): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const view = `op:sig:v:${target}`;
  const user = `op:usr:v:${target}`;
  const config: Record<ConfirmKind, { yes: string; yesData: string; back: string; body: string }> = {
    publish: {
      yes: t(copy, "confirm_publish"),
      yesData: `op:sig:pub:${target}`,
      back: view,
      body: `Approve <b>${escapeHtml(target)}</b> and publish it to the signal channel? If publication is off, it is approved and held.`,
    },
    close: {
      yes: t(copy, "confirm_close"),
      yesData: `op:sig:clyes:${target}`,
      back: view,
      body: `Close <b>${escapeHtml(target)}</b>? An open trade is closed at the live price and that result counts in your stats.`,
    },
    ban: {
      yes: t(copy, "confirm_ban"),
      yesData: `op:usr:byes:${target}`,
      back: user,
      body: `Ban user <b>${escapeHtml(target)}</b>? They lose access to the bot until you unban them.`,
    },
    revoke: {
      yes: t(copy, "confirm_revoke"),
      yesData: `op:usr:ryes:${target}`,
      back: user,
      body: `Revoke VIP for user <b>${escapeHtml(target)}</b>? Their VIP access ends now.`,
    },
    pub_on: {
      yes: t(copy, "confirm_pub_on"),
      yesData: "op:set:ponyes",
      back: "op:set:pub",
      body: "Turn publication <b>on</b>? Approved signals will be posted to the signal channel.",
    },
    auto: {
      yes: t(copy, "confirm_auto"),
      yesData: "op:set:autoyes",
      back: "op:set:pub",
      body: "Switch to <b>auto publish</b>? New signals that pass the quality gate can go out without manual approval.",
    },
  };
  const item = config[kind];
  const html = [
    `<h3>{e:warning} ${escapeHtml(t(copy, "confirm_title"))}</h3>`,
    `<blockquote>${item.body}</blockquote>`,
    `<details><summary>What happens next</summary><p>Nothing changes until you tap the red confirm button. Cancel returns to the previous screen.</p></details>`,
  ].join("");
  return screen(html, confirmKeyboard(copy, item.yes, item.yesData, item.back));
}

export async function logsHubScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const health = await loadPanelHealth();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "logs_health"), "op:log:health")
    .text(t(copy, "logs_audit"), "op:log:audit").row()
    .text(t(copy, "logs_jobs"), "op:log:jobs").row()
    .text(t(copy, "back"), "op:home")
    .text(t(copy, "home"), "nav:home");
  const html = [
    `<h3>{e:report} ${escapeHtml(t(copy, "logs_title"))}</h3>`,
    table(["Check", "Status"], [
      ["Database", health.database],
      ["Market feed", health.market],
      ["Last tick", health.lastTick ? `${health.lastTickStatus} · ${formatIst(health.lastTick)}` : health.lastTickStatus],
    ]),
    `<details><summary>Publication</summary>${table(["Setting", "Value"], [
      ["Publication", health.publication],
      ["Mode", health.publishMode],
      ["Kill switch", health.killSwitch],
    ])}</details>`,
  ].join("");
  return screen(html, keyboard);
}

export async function healthScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const health = await loadPanelHealth();
  const keyboard = withNav(new InlineKeyboard().text(t(copy, "refresh"), "op:log:health"), copy, "op:log");
  const html = [
    `<h3>{e:stats} ${escapeHtml(t(copy, "logs_health"))}</h3>`,
    table(["Check", "Status"], [
      ["Database", health.database],
      ["Market feed", health.market],
      ["Gold mid", health.gold],
      ["Last tick", health.lastTick ? `${health.lastTickStatus} · ${formatIst(health.lastTick)}` : health.lastTickStatus],
      ["Publication", health.publication],
      ["Publish mode", health.publishMode],
      ["Kill switch", health.killSwitch],
    ]),
    `<footer>{e:time} ${escapeHtml(formatIst(new Date()))}</footer>`,
  ].join("");
  return screen(html, keyboard);
}

export async function auditLogScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const rows = await recentAuditRows();
  const html = [
    `<h3>{e:report} ${escapeHtml(t(copy, "logs_audit"))}</h3>`,
    rows.length
      ? table(["Action", "Target", "When"], rows.map((row) => [row.action, [row.entity, row.entity_id].filter(Boolean).join(" ") || "desk", formatIst(row.created_at)]))
      : `<p>${escapeHtml(t(copy, "logs_empty"))}</p>`,
    rows.length
      ? `<details><summary>Actors</summary>${table(["Action", "Actor"], rows.map((row) => [row.action, row.actor ?? "system"]))}</details>`
      : "",
  ].join("");
  return screen(html, withNav(new InlineKeyboard().text(t(copy, "refresh"), "op:log:audit"), copy, "op:log"));
}

export async function jobsLogScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const rows = await recentJobRows();
  const html = [
    `<h3>{e:time} ${escapeHtml(t(copy, "logs_jobs"))}</h3>`,
    rows.length
      ? table(["Job", "Status", "Started"], rows.map((row) => [row.name, row.status, formatIst(row.started_at)]))
      : `<p>No background jobs have run yet.</p>`,
  ].join("");
  return screen(html, withNav(new InlineKeyboard().text(t(copy, "refresh"), "op:log:jobs"), copy, "op:log"));
}

export async function errorScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  return screen(`<h3>Owner panel</h3><p>${escapeHtml(t(copy, "error"))}</p>`, nav(copy, "op:home"));
}

export async function automationConfirmScreen(start: boolean): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const state = await loadAutomationState();
  if (state.running === start) return homeScreen();
  const channel = escapeHtml(state.channel || t(copy, "automation_no_channel"));
  const action = start ? "start" : "pause";
  const keyboard = new InlineKeyboard().text(t(copy, "automation_" + action + "_yes"), "op:auto:" + action + ":yes");
  if (start) keyboard.success(); else keyboard.danger();
  keyboard.row()
    .text(t(copy, "back"), "op:home").text(t(copy, "home"), "nav:home");
  const html = [
    "<h3>" + t(copy, "automation_" + action + "_title") + "</h3>",
    "<blockquote>" + fillAutomation(t(copy, "automation_" + action + "_confirm"), { channel }) + "</blockquote>",
    start && state.killSwitch ? "<p>" + t(copy, "automation_start_kill") + "</p>" : "",
    "<p>" + await statusText(state, copy, escapeHtml) + "</p>",
  ].join("");
  return screen(html, keyboard);
}

export async function renderPanelScreen(session: PanelSession): Promise<PanelScreen> {
  switch (session.screen) {
    case "home":
      return homeScreen();
    case "auto:start":
      return automationConfirmScreen(true);
    case "auto:pause":
      return automationConfirmScreen(false);
    case "stats":
      return statsHubScreen();
    case "stats:u":
      return statsUsersScreen();
    case "stats:r":
      return statsRevenueScreen();
    case "stats:s":
      return statsSignalsScreen();
    case "stats:f":
      return statsReferralsScreen();
    case "sig":
      return signalsHubScreen();
    case "sig:new":
      return signalSideScreen();
    case "sig:entry":
      return signalEntryScreen(session);
    case "sig:preview":
      return signalPreviewScreen(session);
    case "sig:pend":
      return signalListScreen("pend");
    case "sig:open":
      return signalListScreen("open");
    case "sig:hist":
      return signalListScreen("hist");
    case "bc":
      return broadcastHubScreen();
    case "bc:card":
      return broadcastCardScreen();
    case "bc:aud":
      return broadcastAudienceScreen();
    case "bc:prev":
      return broadcastPreviewScreen(session);
    case "bc:cfm":
      return broadcastConfirmScreen(session);
    case "set":
      return settingsHubScreen();
    case "set:price":
      return settingsPricesScreen();
    case "set:card":
      return settingsCardsScreen();
    case "set:pub":
      return settingsPublishScreen();
    case "set:ex":
      return settingsExtrasScreen();
    case "set:vip":
      return settingsVipScreen();
    case "set:copy":
      return settingsCopyScreen();
    case "set:emoji":
      return settingsEmojiScreen();
    case "set:menu":
      return settingsMenuScreen();
    case "usr":
      return usersHubScreen();
    case "log":
      return logsHubScreen();
    case "log:health":
      return healthScreen();
    case "log:audit":
      return auditLogScreen();
    case "log:jobs":
      return jobsLogScreen();
    case "set:ponc":
      return confirmScreen("pub_on", "");
    case "set:autoc":
      return confirmScreen("auto", "");
    default:
      if (session.screen.startsWith("sig:okc:")) return confirmScreen("publish", session.screen.slice(8));
      if (session.screen.startsWith("sig:clc:")) return confirmScreen("close", session.screen.slice(8));
      if (session.screen.startsWith("usr:bc:")) return confirmScreen("ban", session.screen.slice(7));
      if (session.screen.startsWith("usr:rc:")) return confirmScreen("revoke", session.screen.slice(7));
      if (session.screen.startsWith("sig:v:")) return signalViewScreen(session.screen.slice(6));
      if (session.screen.startsWith("usr:v:")) return userViewScreen(Number(session.screen.slice(6)));
      if (session.screen.startsWith("bc:st:")) return broadcastProgressScreen(session.screen.slice(6));
      if (session.screen.startsWith("set:cs:")) return settingsCopySituationScreen(session.screen.slice(7));
      if (session.screen === "usr:res") return usersResultScreen(session.userQuery ?? "");
      return homeScreen();
  }
}
