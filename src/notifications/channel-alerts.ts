import { escapeHtml } from "@/lib/bot/format";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { sampleBuilt } from "@/lib/cards/v5-render";
import { renderGlass } from "@/lib/cards/v7-glass";
import { sql, sqlOne } from "@/lib/db";
import { eventCurrency } from "@/lib/jobs/markets";
import { fetchCalendarRange } from "@/lib/market/biquote";
import { DEFAULT_VIP, loadMarketLists, marketPrice, marketSpec } from "@/lib/market/instruments";
import { freshPrice, loadMarketStates, type MarketStates } from "@/lib/market/state";
import type { CalendarEvent } from "@/lib/market/types";
import { storedVipChannelId } from "@/lib/membership/channel";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { storedChatId } from "@/lib/owner-ids";
import { sessionJustOpened, type SessionOpening } from "@/lib/sessions";
import { extraEnabled } from "@/lib/signals/extras";
import { loadSignalSettings } from "@/lib/signals/settings";
import { safeErrorMessage } from "@/lib/telegram/redact";

const SESSION_WINDOW = 20 * 60_000;
const NEWS_FROM = 30 * 60_000;
const NEWS_UNTIL = 3 * 60_000;
const NEWS_POLL = 5 * 60_000;
const BRAND = { name: "TELES", suffix: "FX", domain: "telesads.org" };
const RISK = "<footer>{e:risk_guard} Market information, not a signal. Trading involves risk.</footer>";

export function istClock(at: Date): string {
  return `${new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(at).replace(/\s/g, " ")} IST`;
}
const cardSize = () => { const { width } = sampleBuilt("summary"); return { width, height: 760, variant: "A" }; };

type Channel = { id: number; markets: string[] };

/** Each channel hears only about the charts it gets signals for. */
async function alertChannels(): Promise<Channel[]> {
  const lists = await loadMarketLists();
  const id = (raw: unknown) => { const value = Number(raw); return Number.isSafeInteger(value) && value < 0 ? value : null; };
  const open = id(await storedChatId("signal_channel_id"));
  const vip = id(await storedVipChannelId());
  const channels: Channel[] = [];
  if (open !== null) channels.push({ id: open, markets: lists.public });
  if (vip !== null && vip !== open) channels.push({ id: vip, markets: lists.vip });
  return channels.filter((channel) => channel.markets.length);
}

/** Reserved before the send: an unclear answer from Telegram never leads to a second post. */
async function claim(key: string): Promise<boolean> {
  return Boolean(await sqlOne("insert into system_settings (key, value, updated_at) values ($1, 'true'::jsonb, now()) on conflict (key) do nothing returning key", [`channel_alert:${key}`]));
}

/** The Pause button in the panel stops these posts too. */
async function allowed(extra: "sessions" | "events"): Promise<boolean> {
  const settings = await loadSignalSettings();
  return settings.publicationEnabled && !settings.killSwitch && await extraEnabled(extra);
}

async function post(transport: TelegramTransport, extra: "sessions" | "events", chatId: number, html: string, card: Buffer | null, name: string): Promise<boolean> {
  if (!(await allowed(extra))) return false;
  try {
    const kind = { channelPost: extra === "sessions" ? "session" : "calendar" } as const;
    if (card && transport.sendPhoto) await transport.sendPhoto(chatId, card, html, name, kind);
    else await transport.sendMessage(chatId, html, kind);
    return true;
  } catch (error) {
    await enqueueOwnerLog("errors", `${extra === "sessions" ? "Session card" : "News alert"} did not reach channel ${chatId}: ${safeErrorMessage(error)}`);
    return false;
  }
}

export type WatchRow = { symbol: string; name: string; price: string };
export function watchRows(symbols: string[], states: MarketStates, now: Date): WatchRow[] {
  return symbols.map((symbol) => {
    const price = freshPrice(states, symbol, now.getTime());
    return { symbol, name: marketSpec(symbol).name, price: price === null ? "" : marketPrice(price, symbol) };
  });
}
const watchTable = (rows: WatchRow[]) =>
  `<table><tr><th>Chart</th><th>Price now</th></tr>${rows.map((row) => `<tr><td><b>${row.symbol}</b> ${escapeHtml(row.name)}</td><td>${row.price ? `<code>${row.price}</code>` : "closed now"}</td></tr>`).join("")}</table>`;

export function formatSessionPost(session: SessionOpening, openedAt: Date, rows: WatchRow[]): string {
  return [
    `<h3>{e:session} ${session.label} is open</h3><p><b>${session.name}</b> opened at <code>${istClock(openedAt)}</code>. Price often moves faster around a session open.</p>`,
    watchTable(rows),
    RISK,
  ].join("");
}
export function renderSessionCard(session: SessionOpening, openedAt: Date, rows: WatchRow[], sample = false): Promise<Buffer> {
  return renderGlass({ card: { id: "session", title: session.name, eyebrow: session.label, time: istClock(openedAt), rows }, brand: { ...BRAND, sample }, ...cardSize() });
}

export type NewsSlot = { at: Date; events: CalendarEvent[] };

/** Big scheduled releases that are still ahead, grouped by minute so one release time is one post. */
export function upcomingSlots(events: CalendarEvent[], now: Date): NewsSlot[] {
  const slots = new Map<number, CalendarEvent[]>();
  for (const event of events) {
    if (String(event.importance).toLowerCase() !== "high" || !event.name?.trim() || !eventCurrency(event)) continue;
    // Without a time zone the release minute would be a guess.
    if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(event.time)) continue;
    if (typeof event.actual === "number" && Number.isFinite(event.actual)) continue;
    const at = Date.parse(event.time);
    const ahead = at - now.getTime();
    if (!Number.isFinite(at) || ahead > NEWS_FROM || ahead < NEWS_UNTIL) continue;
    const list = slots.get(at) ?? [];
    if (!list.some((row) => row.name === event.name && eventCurrency(row) === eventCurrency(event))) list.push(event);
    slots.set(at, list);
  }
  return [...slots].sort((a, b) => a[0] - b[0]).map(([at, list]) => ({ at: new Date(at), events: list }));
}
export function chartsFor(slot: NewsSlot, markets: string[]): string[] {
  const currencies = new Set(slot.events.map(eventCurrency));
  return DEFAULT_VIP.filter((symbol) => markets.includes(symbol) && marketSpec(symbol).news.some((currency) => currencies.has(currency)));
}
const minutesTo = (slot: NewsSlot, now: Date) => Math.max(1, Math.round((slot.at.getTime() - now.getTime()) / 60_000));
const plain = (value: string) => value.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 90);
const figure = (value: number | null) => (value === null || !Number.isFinite(value) ? "not given" : String(value));

export function formatNewsPost(slot: NewsSlot, charts: string[], now: Date): string {
  const rows = slot.events.slice(0, 5).map((event) => `<tr><td><b>${eventCurrency(event)}</b> ${escapeHtml(plain(event.name))}</td><td><code>${figure(event.forecast)}</code></td><td><code>${figure(event.previous)}</code></td></tr>`).join("");
  return [
    `<h3>{e:news} Big news in ${minutesTo(slot, now)} minutes</h3><p>{e:time} Release time <code>${istClock(slot.at)}</code></p>`,
    `<table><tr><th>News</th><th>Forecast</th><th>Previous</th></tr>${rows}</table>`,
    `<blockquote>{e:warning} These charts may move fast: <b>${charts.join(", ")}</b></blockquote>`,
    `<p>Spreads can widen around the release, so check your open trades first.</p>`,
    RISK,
  ].join("");
}
export function renderNewsCard(slot: NewsSlot, charts: string[], now: Date, sample = false): Promise<Buffer> {
  return renderGlass({
    card: {
      id: "news_alert", minutes: minutesTo(slot, now), time: istClock(slot.at), charts,
      events: slot.events.slice(0, 3).map((event) => ({ currency: eventCurrency(event), name: plain(event.name) })),
      more: Math.max(0, slot.events.length - 3),
    },
    brand: { ...BRAND, sample }, ...cardSize(),
  });
}

async function calendarDue(now: Date): Promise<boolean> {
  return Boolean(await sqlOne(
    `insert into system_settings (key, value, updated_at) values ('channel_news_polled', to_jsonb($1::text), $1::timestamptz)
     on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at
     where system_settings.updated_at <= $2::timestamptz returning key`,
    [now.toISOString(), new Date(now.getTime() - NEWS_POLL).toISOString()],
  ));
}

const liveCalendar = (now: Date) => fetchCalendarRange({
  from: now.toISOString().slice(0, 10), to: new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10),
  countries: "US,EU,GB,JP,AU,CA,CH", importance: "high",
}, { attempts: 2, timeoutMs: 6000 });

export async function maybeSendChannelAlerts(
  transport: TelegramTransport | null,
  now = new Date(),
  calendar: (now: Date) => Promise<CalendarEvent[]> = liveCalendar,
): Promise<{ sessions: number; news: number }> {
  const sent = { sessions: 0, news: 0 };
  if (!transport) return sent;
  const [sessionsOn, eventsOn] = [await allowed("sessions"), await allowed("events")];
  if (!sessionsOn && !eventsOn) return sent;
  const channels = await alertChannels();
  if (!channels.length) return sent;

  if (sessionsOn) {
    for (const { session, openedAt } of sessionJustOpened(now, SESSION_WINDOW)) {
      const states = await loadMarketStates();
      // A holiday has no session: the forex or gold feed has to be moving first.
      if (!["EURUSD", "XAUUSD", "USDJPY"].some((symbol) => freshPrice(states, symbol, now.getTime()) !== null)) continue;
      for (const channel of channels) {
        const focus = session.focus.filter((symbol) => channel.markets.includes(symbol)).slice(0, 4);
        if (!focus.length || !(await claim(`session:${session.id}:${openedAt.toISOString().slice(0, 10)}:${channel.id}`))) continue;
        const rows = watchRows(focus, states, now);
        const card = await renderSessionCard(session, openedAt, rows).catch(() => null);
        if (await post(transport, "sessions", channel.id, formatSessionPost(session, openedAt, rows), card, `${session.id}.png`)) sent.sessions += 1;
      }
    }
  }

  if (eventsOn && await calendarDue(now)) {
    for (const slot of upcomingSlots(await calendar(now), now)) {
      for (const channel of channels) {
        const charts = chartsFor(slot, channel.markets);
        if (!charts.length) continue;
        if (!(await claim(`news:${slot.at.toISOString()}:${channel.id}`))) continue;
        const card = await renderNewsCard(slot, charts, now).catch(() => null);
        if (await post(transport, "events", channel.id, formatNewsPost(slot, charts, now), card, "news.png")) sent.news += 1;
      }
    }
  }
  await sql("delete from system_settings where key like 'channel_alert:%' and updated_at < now() - interval '14 days'");
  return sent;
}
