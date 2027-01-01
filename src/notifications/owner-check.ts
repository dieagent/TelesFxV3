import { waitingForRule } from "@/lib/analysis/swing";
import { escapeHtml } from "@/lib/bot/format";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { sql, sqlOne } from "@/lib/db";
import { loadMarketLists, marketPrice } from "@/lib/market/instruments";
import { loadMarketStates, type MarketState } from "@/lib/market/state";
import { refreshOwnerIds } from "@/lib/owner-ids";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { loadSignalSettings, readSetting } from "@/lib/signals/settings";
import { isOpenSignalStatus } from "@/lib/risk/gate";
import { safeErrorMessage } from "@/lib/telegram/redact";
import { formatIst } from "@/notifications/time";
import { STRATEGY_NAMES } from "@/owner-panel/markets";

/** Charts that trade all week, so silence there is never explained by a closed market. */
export const WATCHED = ["BTCUSD", "ETHUSD"];
const MIN = 60_000;
/** A short hiccup of the feed is normal and not worth a message. */
const BAD_FOR = 30 * MIN;
const GOOD_FOR = 15 * MIN;
const SILENT_AFTER = 10 * MIN;
const TRIES = 3;
const KEY = "owner_feed_watch";
const REPORT_KEY = "owner_check_report";

/** Keys in the order the database gives them back, so an unchanged watch is not written every minute. */
type Watch = { alerted: boolean; badSince: string | null; goodSince: string | null };
type Watches = Record<string, Watch>;

/** Why this chart can't get a signal right now because of its prices. Empty when the feed is fine. */
export function feedProblem(state: MarketState | undefined, now: Date): string {
  if (!state) return "No price check yet";
  if (now.getTime() - Date.parse(state.checkedAt) > SILENT_AFTER) return "The price check is not running";
  if (!state.live) return state.note || "Price is delayed";
  return state.note === "Feed is good" || state.note === "Checking" ? "" : state.note;
}

/** One step of the watch: a message after 30 bad minutes, one more when it is fine again for 15. */
export function nextWatch(before: Watch | undefined, problem: string, now: Date): { watch: Watch; send: "down" | "up" | null } {
  const last = before ?? { alerted: false, badSince: null, goodSince: null };
  const at = now.toISOString();
  if (problem) {
    const badSince = last.badSince ?? at;
    const send = !last.alerted && now.getTime() - Date.parse(badSince) >= BAD_FOR ? "down" : null;
    return { watch: { alerted: last.alerted || send === "down", badSince, goodSince: null }, send };
  }
  if (!last.alerted) return { watch: { alerted: false, badSince: null, goodSince: null }, send: null };
  const goodSince = last.goodSince ?? at;
  if (now.getTime() - Date.parse(goodSince) < GOOD_FOR) return { watch: { alerted: true, badSince: last.badSince, goodSince }, send: null };
  return { watch: { alerted: false, badSince: null, goodSince: null }, send: "up" };
}

/** Private chats of the owner only. A channel or group id has a minus sign and is never used. */
async function tellOwner(transport: TelegramTransport, html: string): Promise<boolean> {
  let reached = false;
  for (const id of await refreshOwnerIds()) {
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    try {
      await transport.sendMessage(id, html);
      reached = true;
    } catch (error) {
      await enqueueOwnerLog("errors", `The private check message did not reach an owner: ${safeErrorMessage(error)}`);
    }
  }
  return reached;
}

export async function formatReport(now: Date): Promise<string> {
  const [lists, states, settings] = [await loadMarketLists(), await loadMarketStates(), await loadSignalSettings()];
  const sending = settings.publicationEnabled && !settings.killSwitch;
  // A slot that has no tested rule yet (gold daily with its placeholder) can't send anything, so it is not counted.
  const counted = Object.entries(STRATEGY_NAMES).filter(([code]) => !waitingForRule(code));
  const off = counted.filter(([code]) => settings.strategiesOff.includes(code)).map(([, name]) => name);
  const total = counted.length;
  const rows: string[] = [];
  const fixes: string[] = [];
  for (const symbol of WATCHED) {
    const listed = lists.public.includes(symbol) ? "Public + VIP" : lists.vip.includes(symbol) ? "VIP" : "";
    const state = states[symbol];
    const problem = feedProblem(state, now);
    const signals = await sql<{ status: string; published_at: string | Date | null }>(
      `select s.status, s.published_at from signals s join instruments i on i.id = s.instrument_id
       where i.symbol = $1 and s.published_at is not null order by s.published_at desc limit 20`, [symbol]);
    const held = await sqlOne<{ reason: string }>(
      `select reason from signal_proposals p join instruments i on i.id = p.instrument_id
         cross join lateral jsonb_array_elements_text(p.validation_reasons) as r(reason)
       where i.symbol = $1 and p.validation_status <> 'APPROVED' and p.created_at > $2::timestamptz - interval '24 hours'
       group by reason order by count(*) desc, reason limit 1`, [symbol, now.toISOString()]);
    const open = signals.filter((signal) => isOpenSignalStatus(signal.status)).length;
    const last = signals[0]?.published_at;
    rows.push(`<tr><td><b>${symbol}</b></td><td>${[
      listed ? `{e:success} On: ${listed}` : "{e:warning} Off in the market lists",
      problem ? `{e:warning} ${escapeHtml(problem)}` : `{e:success} Feed is good${state?.price ? `, <code>${marketPrice(state.price, symbol)}</code>` : ""}`,
      last ? `Last signal: ${escapeHtml(formatIst(new Date(last)))}` : "No signal posted yet",
      open ? "A signal is still open, so the next one may have to wait" : "No open signal",
      held ? `Setups held back in 24 hours, mostly: ${escapeHtml(held.reason)}` : "No setup was held back in 24 hours",
    ].join("<br>")}</td></tr>`);
    if (!listed) fixes.push(`${symbol}: /panel, Markets, Market lists`);
  }
  if (!sending) fixes.push("Signals: /panel, start signals");
  if (off.length) fixes.push("Strategies: /panel, Markets, Signal rule");
  return [
    "<h3>{e:chart_up} BTC and ETH check</h3>",
    `<p>${sending ? "{e:success} Signals are on" : `{e:warning} Signals are ${settings.killSwitch ? "stopped by the kill switch" : "paused"}`}${sending && settings.publishMode === "manual" ? ", and each one waits for your approval" : ""}</p>`,
    `<p>${off.length ? `{e:warning} ${total - off.length} of ${total} strategies are on. Off: ${escapeHtml(off.join(", "))}` : `{e:success} All ${total} strategies are on`}</p>`,
    `<table>${rows.join("")}</table>`,
    fixes.length ? `<blockquote><b>Turn on here</b><br>${fixes.join("<br>")}</blockquote>` : "",
    `<footer>{e:time} ${escapeHtml(formatIst(now))}. Only you get this. I will write again if a feed stops for 30 minutes.</footer>`,
  ].join("");
}

async function firstReport(transport: TelegramTransport, now: Date): Promise<boolean> {
  const seen = await readSetting<{ tries?: number; sent?: boolean }>(REPORT_KEY);
  const tries = seen?.tries ?? 0;
  if (seen?.sent || tries >= TRIES) return false;
  const save = (sent: boolean) => sql(
    `insert into system_settings (key, value, updated_at) values ($1, $2::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`, [REPORT_KEY, JSON.stringify({ tries: tries + 1, sent })]);
  const html = await formatReport(now);
  await save(false);
  const reached = await tellOwner(transport, html);
  if (reached) await save(true);
  return reached;
}

/** Runs at the end of every tick, also after a failed one. Sends one status report, then only speaks when a feed stops. */
export async function maybeTellOwner(transport: TelegramTransport | null, now = new Date()): Promise<{ report: boolean; alerts: string[] }> {
  const result = { report: false, alerts: [] as string[] };
  const lists = await loadMarketLists();
  if (!transport || !lists.started) return result;
  result.report = await firstReport(transport, now);
  const states = await loadMarketStates();
  const before = (await readSetting<Watches>(KEY)) ?? {};
  const after: Watches = {};
  const messages: string[] = [];
  for (const symbol of WATCHED) {
    if (!lists.public.includes(symbol) && !lists.vip.includes(symbol)) continue;
    const problem = feedProblem(states[symbol], now);
    const { watch, send } = nextWatch(before[symbol], problem, now);
    after[symbol] = watch;
    if (!send) continue;
    result.alerts.push(`${symbol}:${send}`);
    messages.push(send === "down"
      ? `<h3>{e:warning} ${symbol} feed has stopped</h3><p>${escapeHtml(problem)}, since ${escapeHtml(formatIst(new Date(watch.badSince!)))}. ${symbol} gets no new signal until it is back. I will tell you when it is.</p>`
      : `<h3>{e:success} ${symbol} feed is back</h3><p>New ${symbol} signals are possible again.</p>`);
  }
  if (JSON.stringify(after) === JSON.stringify(before)) return result;
  // Saved before the send, so a message is never repeated every minute.
  await sql(
    `insert into system_settings (key, value, updated_at) values ($1, $2::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`, [KEY, JSON.stringify(after)]);
  for (const html of messages) await tellOwner(transport, html);
  return result;
}
