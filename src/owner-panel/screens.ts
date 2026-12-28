import { InlineKeyboard } from "grammy";
import { escapeHtml } from "@/lib/bot/format";
import { formatDeskTime } from "@/lib/time/display";

function formatIst(value: string | Date | null | undefined): string {
  if (!value) return "unavailable";
  const formatted = formatDeskTime(value, "Asia/Kolkata");
  return formatted === "time unavailable" ? "unavailable" : formatted;
}
import { loadOwnerPanelCopy, t } from "@/owner-panel/copy";
import { loadOwnerStats, recentReferralRows } from "@/owner-panel/stats";
import { historySignals, openSignals, pendingSignals, renderSignalPreview, signalDetail } from "@/owner-panel/signals";
import { audienceChatIds, broadcastProgress } from "@/owner-panel/broadcast";
import { settingsSnapshot } from "@/owner-panel/settings";
import { findUsers, loadUserCard } from "@/owner-panel/users";
import type { PanelScreen } from "@/owner-panel/present";
import type { PanelSession } from "@/owner-panel/session";
import { formatPrice } from "@/lib/bot/format";

function nav(copy: Record<string, string>, back: string): InlineKeyboard {
  return new InlineKeyboard().text(t(copy, "back"), back).text(t(copy, "home"), "nav:home");
}

function screen(html: string, keyboard: InlineKeyboard, extra: Partial<PanelScreen> = {}): PanelScreen {
  const buttons: string[] = [];
  for (const row of keyboard.inline_keyboard) {
    for (const button of row) buttons.push(button.text);
  }
  return { html, keyboard, buttons, ...extra };
}

function table(headers: string[], rows: string[][]): string {
  const head = `<tr>${headers.map((cell) => `<th>${escapeHtml(cell)}</th>`).join("")}</tr>`;
  const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("");
  return `<table bordered striped>${head}${body}</table>`;
}

export async function homeScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "stats"), "op:stats")
    .text(t(copy, "signals"), "op:sig").row()
    .text(t(copy, "broadcast"), "op:bc")
    .text(t(copy, "settings"), "op:set").row()
    .text(t(copy, "users"), "op:usr").row()
    .text("Back", "nav:back")
    .text(t(copy, "desk"), "nav:home");
  const html = [
    `<h2>${escapeHtml(t(copy, "home_title"))}</h2>`,
    `<p>${escapeHtml(t(copy, "home_intro"))}</p>`,
    `<details open><summary>Hubs</summary><p>Stats, signals, broadcast, settings, and users each have their own sub-menus.</p></details>`,
    `<hr/>`,
    `<p>${escapeHtml(formatIst(new Date()))}</p>`,
  ].join("");
  return screen(html, keyboard);
}

export async function deniedScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  return screen(
    `<h2>Owner panel</h2><p>${escapeHtml(t(copy, "denied"))}</p>`,
    new InlineKeyboard().text("Back", "nav:back").text(t(copy, "desk"), "nav:home"),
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
    `<h2>${escapeHtml(t(copy, "stats_title"))}</h2>`,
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

export async function statsUsersScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const stats = await loadOwnerStats();
  const html = [
    `<h2>${escapeHtml(t(copy, "stats_users"))}</h2>`,
    table(["Metric", "Value"], [
      ["Users", stats.users],
      ["Active VIPs", stats.activeVips],
      ["Expired or closed VIP", stats.expiredVips],
    ]),
    `<details><summary>Notes</summary><p>VIP counts use stored membership rows only.</p></details>`,
  ].join("");
  return screen(html, nav(copy, "op:stats"));
}

export async function statsRevenueScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const stats = await loadOwnerStats();
  const html = [
    `<h2>${escapeHtml(t(copy, "stats_revenue"))}</h2>`,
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
    `<h2>${escapeHtml(t(copy, "stats_signals"))}</h2>`,
    table(["Metric", "Value"], [
      ["Stored signals", stats.signals],
      ["Published", stats.published],
      ["Decided", stats.decided],
      ["Wins", stats.wins],
      ["Losses", stats.losses],
      ["Win rate", stats.winRate],
    ]),
    `<details><summary>Definition</summary><p>${escapeHtml(stats.winRateDefinition)}</p></details>`,
  ].join("");
  return screen(html, nav(copy, "op:stats"));
}

export async function statsReferralsScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const stats = await loadOwnerStats();
  const rows = await recentReferralRows();
  const html = [
    `<h2>${escapeHtml(t(copy, "stats_referrals"))}</h2>`,
    table(["Metric", "Value"], [
      ["Partners", stats.partners],
      ["Attributed joins", stats.attributed],
    ]),
    rows.length
      ? table(["Code", "Joins"], rows.map((row) => [row.code, row.joins]))
      : `<p>${escapeHtml(t(copy, "stats_empty"))}</p>`,
    `<details><summary>Attribution</summary><p>Joins are first-touch start payloads stored in the database.</p></details>`,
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
    `<h2>${escapeHtml(t(copy, "signals_title"))}</h2>`,
    `<p>Create a setup, preview the card, then approve it for the channel.</p>`,
    `<details><summary>Publication</summary><p>Approve publishes only when publication is enabled and a channel id is stored.</p></details>`,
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
  return screen(`<h2>${escapeHtml(t(copy, "signal_side"))}</h2><p>XAUUSD only. Pick long or short.</p>`, keyboard);
}

export async function signalEntryScreen(session: PanelSession): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "signal_entry_live"), "op:sig:live").row()
    .text(t(copy, "signal_entry_type"), "op:sig:etype").row()
    .text(t(copy, "back"), "op:sig:new")
    .text(t(copy, "home"), "nav:home");
  return screen(
    `<h2>${escapeHtml(t(copy, "signal_entry"))}</h2><p>Side: <b>${escapeHtml(session.signal?.direction ?? "unavailable")}</b></p><p>Use the live mid or type a price.</p>`,
    keyboard,
  );
}

export async function signalWaitScreen(title: string, hint: string, back: string): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  return screen(`<h2>${escapeHtml(title)}</h2><p>${escapeHtml(hint)}</p>`, nav(copy, back));
}

export async function signalPreviewScreen(session: PanelSession): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const preview = await renderSignalPreview(session.signal ?? {});
  const keyboard = new InlineKeyboard()
    .text(t(copy, "signal_save"), "op:sig:save").success().row()
    .text(t(copy, "back"), "op:sig:new")
    .text(t(copy, "home"), "nav:home");
  const html = [
    `<h2>${escapeHtml(t(copy, "signal_preview"))}</h2>`,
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
        `<h2>${escapeHtml(title)}</h2>`,
        table(
          ["Id", "Side", "Status", "Created"],
          rows.map((row) => [row.public_id, row.direction, row.status, formatIst(row.data_timestamp)]),
        ),
      ].join("")
    : `<h2>${escapeHtml(title)}</h2><p>${escapeHtml(t(copy, "signals_empty"))}</p>`;
  return screen(html, keyboard);
}

export async function signalViewScreen(publicId: string): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const detail = await signalDetail(publicId);
  if (!detail) {
    return screen(`<h2>Signal</h2><p>${escapeHtml(t(copy, "signals_empty"))}</p>`, nav(copy, "op:sig"));
  }
  const preview = await renderSignalPreview({
    publicId,
    direction: detail.signal.direction,
    entry: Number(detail.signal.entry),
    stopLoss: Number(detail.signal.stop_loss),
    tp1: detail.targets.find((item) => item.index === 1)?.price ?? null,
    tp2: detail.targets.find((item) => item.index === 2)?.price ?? null,
    tp3: detail.targets.find((item) => item.index === 3)?.price ?? null,
  });
  const keyboard = new InlineKeyboard();
  if (detail.signal.status === "PENDING_APPROVAL") {
    keyboard.text(t(copy, "signal_approve"), `op:sig:ok:${publicId}`).success();
    keyboard.text(t(copy, "signal_reject"), `op:sig:no:${publicId}`).danger().row();
    keyboard.text(t(copy, "signal_edit"), `op:sig:ed:${publicId}`).row();
  }
  keyboard.text(t(copy, "signal_close"), `op:sig:cl:${publicId}`).row();
  keyboard.text(t(copy, "back"), "op:sig").text(t(copy, "home"), "nav:home");
  const html = [
    `<h2>${escapeHtml(publicId)}</h2>`,
    table(["Field", "Value"], [
      ["Status", detail.signal.status],
      ["Side", detail.signal.direction],
      ["Entry", formatPrice(Number(detail.signal.entry))],
      ["Stop", formatPrice(Number(detail.signal.stop_loss))],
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
    `<h2>${escapeHtml(t(copy, "broadcast_title"))}</h2><p>Compose text, optionally attach a card, preview, then confirm.</p><details><summary>Rate limit</summary><p>Sends go through the stored queue with spacing between recipients.</p></details>`,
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
  return screen(`<h2>Card</h2><p>Attach the announcement card in the same message as the text?</p>`, keyboard);
}

export async function broadcastAudienceScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "broadcast_all"), "op:bc:all")
    .text(t(copy, "broadcast_vip"), "op:bc:vip").row()
    .text(t(copy, "broadcast_free"), "op:bc:free").row()
    .text(t(copy, "back"), "op:bc")
    .text(t(copy, "home"), "nav:home");
  return screen(`<h2>${escapeHtml(t(copy, "broadcast_audience"))}</h2>`, keyboard);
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
    `<h2>${escapeHtml(t(copy, "broadcast_preview"))}</h2>`,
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
    .text(t(copy, "broadcast_send"), "op:bc:go").success().row()
    .text(t(copy, "back"), "op:bc:prev")
    .text(t(copy, "home"), "nav:home");
  return screen(
    `<h2>${escapeHtml(t(copy, "broadcast_confirm"))}</h2><p>Send to <b>${recipients.length}</b> chats in <b>${escapeHtml(audience)}</b>?</p>`,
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
    `<h2>Broadcast ${escapeHtml(jobId)}</h2>`,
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
    .text(t(copy, "settings_publish"), "op:set:pub").row()
    .text(t(copy, "back"), "op:home")
    .text(t(copy, "home"), "nav:home");
  const html = [
    `<h2>${escapeHtml(t(copy, "settings_title"))}</h2>`,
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
    `<h2>${escapeHtml(t(copy, "settings_prices"))}</h2>`,
    snap.plans.length
      ? table(["Plan", "Stars", "Days"], snap.plans.map((plan) => [plan.code, String(plan.stars_price ?? "unset"), String(plan.duration_days ?? "open")]))
      : `<p>No plans stored.</p>`,
  ].join("");
  return screen(html, keyboard);
}

export async function settingsCardsScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const snap = await settingsSnapshot();
  const html = [
    `<h2>${escapeHtml(t(copy, "settings_cards"))}</h2>`,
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
    `<h2>${escapeHtml(t(copy, "settings_publish"))}</h2>${table(["Setting", "Value"], [
      ["Mode", snap.signals.publishMode],
      ["Publication", snap.signals.publicationEnabled ? "on" : "off"],
    ])}`,
    keyboard,
  );
}

export async function settingsJsonScreen(title: string, value: unknown, back = "op:set"): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  return screen(
    `<h2>${escapeHtml(title)}</h2><pre>${escapeHtml(JSON.stringify(value, null, 2))}</pre><p>${escapeHtml(t(copy, "settings_json_prompt"))}</p>`,
    nav(copy, back),
  );
}

export async function settingsMenuScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const snap = await settingsSnapshot();
  return screen(
    `<h2>${escapeHtml(t(copy, "settings_menu"))}</h2><pre>${escapeHtml(JSON.stringify(snap.menu, null, 2))}</pre><p>${escapeHtml(t(copy, "settings_json_prompt"))}</p><details><summary>Stored menu</summary><p>This editor writes the existing menu_config setting used by hub navigation.</p></details>`,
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
    `<h2>${escapeHtml(t(copy, "settings_emoji"))}</h2>`,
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
    `<h2>${escapeHtml(t(copy, "settings_copy"))}</h2>`,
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
    ? `<h2>${escapeHtml(situation)}</h2>${variants.map((row) => `<details><summary>${escapeHtml(row.variant_id)}</summary><p>${escapeHtml(row.body)}</p></details>`).join("")}`
    : `<h2>${escapeHtml(situation)}</h2><p>No variants stored for this situation.</p>`;
  return screen(html, keyboard);
}

export async function usersHubScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const keyboard = new InlineKeyboard()
    .text(t(copy, "users_search"), "op:usr:find").row()
    .text(t(copy, "back"), "op:home")
    .text(t(copy, "home"), "nav:home");
  return screen(`<h2>${escapeHtml(t(copy, "users_title"))}</h2><p>Search by Telegram id or username, then grant, extend, revoke, ban, or unban.</p>`, keyboard);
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
    ? `<h2>Results</h2>${table(["Id", "Username", "VIP"], rows.map((row) => [row.telegram_user_id, row.username ?? "unavailable", row.status ?? "none"]))}`
    : `<h2>Results</h2><p>${escapeHtml(t(copy, "users_empty"))}</p>`;
  return screen(html, keyboard);
}

export async function userViewScreen(telegramUserId: number): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const card = await loadUserCard(telegramUserId);
  if (!card) {
    return screen(`<h2>User</h2><p>${escapeHtml(t(copy, "users_missing"))}</p>`, nav(copy, "op:usr"));
  }
  const keyboard = new InlineKeyboard()
    .text(t(copy, "users_grant"), `op:usr:g:${telegramUserId}`)
    .text(t(copy, "users_extend"), `op:usr:e:${telegramUserId}`).row()
    .text(t(copy, "users_revoke"), `op:usr:r:${telegramUserId}`).row()
    .text(card.is_blocked ? t(copy, "users_unban") : t(copy, "users_ban"), card.is_blocked ? `op:usr:u:${telegramUserId}` : `op:usr:b:${telegramUserId}`).row()
    .text(t(copy, "back"), "op:usr")
    .text(t(copy, "home"), "nav:home");
  const html = [
    `<h2>${escapeHtml(card.first_name ?? "Member")}</h2>`,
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

export async function errorScreen(): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  return screen(`<h2>Owner panel</h2><p>${escapeHtml(t(copy, "error"))}</p>`, nav(copy, "op:home"));
}

export async function renderPanelScreen(session: PanelSession): Promise<PanelScreen> {
  switch (session.screen) {
    case "home":
      return homeScreen();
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
    case "set:copy":
      return settingsCopyScreen();
    case "set:emoji":
      return settingsEmojiScreen();
    case "set:menu":
      return settingsMenuScreen();
    case "usr":
      return usersHubScreen();
    default:
      if (session.screen.startsWith("sig:v:")) return signalViewScreen(session.screen.slice(6));
      if (session.screen.startsWith("usr:v:")) return userViewScreen(Number(session.screen.slice(6)));
      if (session.screen.startsWith("bc:st:")) return broadcastProgressScreen(session.screen.slice(6));
      if (session.screen.startsWith("set:cs:")) return settingsCopySituationScreen(session.screen.slice(7));
      if (session.screen === "usr:res") return usersResultScreen(session.userQuery ?? "");
      return homeScreen();
  }
}
