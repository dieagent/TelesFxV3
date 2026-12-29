import { createHash } from "node:crypto";
import { sql, sqlOne } from "@/lib/db";
import { storedChatId } from "@/lib/owner-ids";
import { fetchCalendarRange, fetchNews } from "@/lib/market/biquote";
import { safeNewsUrl } from "@/lib/market/news";
import type { CalendarEvent, NewsItem } from "@/lib/market/types";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { formatAbsoluteTime } from "@/lib/format/time";
import { escapeHtml } from "@/lib/bot/format";
import { readSetting } from "@/lib/signals/settings";

const NEWS_AGE_MS = 3 * 60 * 60 * 1000;
const EVENT_LEAD_MS = 35 * 60 * 1000;
const EVENT_MIN_LEAD_MS = 60 * 1000;
const POLL_INTERVAL_MS = 5 * 60 * 1000;
const OFFICIAL_SOURCES = new Set(["fed", "bea", "bls", "ecb"]);
const WIRES = /^(?:Reuters|Bloomberg(?: News|\.com)?|Associated Press|AP News|CNBC|Financial Times|The Wall Street Journal|Wall Street Journal|MarketWatch|Kitco(?: News)?|FXStreet|NBC News|Investopedia)$/i;
const goldMarket = /\b(?:gold|bullion|XAUUSD)\b/i;
const marketContext = /\b(?:prices?|markets?|futures|rall(?:y|ies)|rose|ris(?:e|es)|falls?|fell|drops?|records?|dollar|rates?|Fed|central banks?|trading|trade|investors?|surges?|slides?|selloff|gains?|loss(?:es)?|declines?|jumps?|slumps?)\b/i;
const macroMarket = /\b(?:FOMC|CPI|PPI|PCE|GDP|NFP|non[- ]?farm payrolls?|payrolls?|employment report|jobs report|interest rate(?:s| decision)?|rate (?:cuts?|hikes?|decision)|inflation (?:data|report|release)|monetary policy(?: decision)?|Federal Reserve|ECB policy|economic projections)\b/i;
const relevantCurrencies = new Set(["USD", "EUR", "GBP"]);
const relevantCountries = new Set(["US", "EU", "GB", "UK"]);

type Alert = {
  key: string;
  linkHash: string | null;
  kind: "news" | "calendar";
  html: string;
  time: number;
};

type PublishStats = { newsSent: number; eventSent: number; failed: number; reason?: string };
type Sources = {
  headlines: () => Promise<NewsItem[]>;
  events: (now: Date) => Promise<CalendarEvent[]>;
};

async function mayPublishNews(): Promise<boolean> {
  const settings = await sql<{ key: string; value: unknown }>("select key,value from system_settings where key in ('news_publication_enabled','kill_switch')");
  const enabled = settings.find((row) => row.key === "news_publication_enabled")?.value;
  const killSwitch = settings.find((row) => row.key === "kill_switch")?.value;
  return enabled === true && killSwitch !== true && killSwitch !== "true";
}

function normalized(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function linkHash(value: string): string {
  const url = new URL(value);
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return hash(url.toString());
}

function attr(value: string): string {
  return escapeHtml(value).replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function title(value: string): string {
  return escapeHtml(value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g," ").trim().slice(0,350));
}

/** Strict source + relevance filter for automatic channel posts, not for the general news list. */
export function selectImportantHeadlines(items: NewsItem[], now: Date): NewsItem[] {
  return items.filter((item) => {
    if (!item || typeof item.title !== "string" || !item.title.trim() || !item.publishedAt || !safeNewsUrl(item.url)) return false;
    const age = now.getTime() - Date.parse(item.publishedAt);
    if (!Number.isFinite(age) || age < 0 || age > NEWS_AGE_MS) return false;
    if (OFFICIAL_SOURCES.has(item.source)) return macroMarket.test(item.title);
    if (item.source !== "biquote" || !item.publisher || !WIRES.test(item.publisher.trim())) return false;
    return (goldMarket.test(item.title) && marketContext.test(item.title)) || /\bXAUUSD\b/i.test(item.title) || macroMarket.test(item.title);
  }).sort((a, b) => Date.parse(b.publishedAt!) - Date.parse(a.publishedAt!));
}

/** Only provider high-impact labels, explicitly dated future events, no guessed event timezone. */
export function selectUpcomingEvents(items: CalendarEvent[], now: Date): CalendarEvent[] {
  return items.filter((item) => {
    if (!item || typeof item.importance !== "string" || item.importance.toLowerCase() !== "high" ||
        typeof item.time !== "string" || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(item.time) ||
        typeof item.name !== "string" || !item.name.trim()) return false;
    if (!relevantCurrencies.has((item.currency ?? "").toUpperCase()) && !relevantCountries.has((item.countryCode ?? "").toUpperCase())) return false;
    // A released result is not an upcoming-event alert.
    if (typeof item.actual === "number" && Number.isFinite(item.actual)) return false;
    const until = Date.parse(item.time) - now.getTime();
    return until >= EVENT_MIN_LEAD_MS && until <= EVENT_LEAD_MS;
  }).sort((a,b) => Date.parse(a.time) - Date.parse(b.time));
}

function headlineAlert(item: NewsItem): Alert {
  const url = safeNewsUrl(item.url)!;
  const date = formatAbsoluteTime(item.publishedAt) ?? "Time unavailable";
  const source = item.source === "biquote" ? "Biquote coverage" : "Official macro release";
  return {
    key: hash("news:" + normalized(item.title)), linkHash: linkHash(url), kind: "news", time: Date.parse(item.publishedAt!),
    html: `<h3>{e:news} Market news watch</h3><p>${title(item.title)}</p><p>${title(item.publisher ?? item.source)} · ${escapeHtml(date)}<br>${source}</p><p><a href="${attr(url)}">Read source</a></p><footer>TELES FX V3 · Market context, not a trading signal.</footer>`,
  };
}

function eventAlert(item: CalendarEvent, now: Date): Alert {
  const currency = (item.currency ?? item.countryCode ?? "").toUpperCase();
  const time = new Date(item.time).toISOString();
  const remaining = Math.ceil((Date.parse(time) - now.getTime()) / 60_000);
  return {
    // Source-independent stable identity prevents duplicate notifications for the same
    // named release, even if upstream event IDs differ.
    key: hash("calendar:" + normalized(currency + " " + item.name) + ":" + time.slice(0,10)),
    linkHash: null, kind: "calendar", time: Date.parse(time),
    html: `<h3>{e:calendar} Upcoming high-impact event</h3><p><b>${title(currency)} · ${title(item.name)}</b></p><p>Scheduled: ${escapeHtml(formatAbsoluteTime(time) ?? time)}<br>About ${remaining} min ahead · High impact (calendar provider)</p><p>{e:warning} Volatility may increase; check current conditions before making a trade.</p><footer>TELES FX V3 · Calendar: ${title(item.source || "Biquote")} · Market context, not a trading signal.</footer>`,
  };
}

async function claimPoll(chatId: number, now: Date): Promise<boolean> {
  const row = await sqlOne<{ chat_id: string }>(
    `insert into market_news_poll_state (chat_id,last_polled_at) values ($1,$2)
      on conflict(chat_id) do update set last_polled_at = excluded.last_polled_at
      where market_news_poll_state.last_polled_at <= $3
      returning chat_id`,
    [chatId, now.toISOString(), new Date(now.getTime() - POLL_INTERVAL_MS).toISOString()],
  );
  return Boolean(row);
}

async function claimAlert(chatId: number, alert: Alert, now: Date): Promise<boolean> {
  // One poll per channel per five minutes; reserve before sending, so an ambiguous
  // send or process crash never triggers a second post for the same item.
  const hour = new Date(now.getTime() - 60*60*1000).toISOString();
  const day = new Date(now.getTime() - 24*60*60*1000).toISOString();
  const hourMax = alert.kind === "news" ? 2 : 4;
  const dayMax = alert.kind === "news" ? 6 : 12;
  const row = await sqlOne<{ dedupe_key: string }>(`
    insert into market_news_alerts (chat_id,dedupe_key,link_hash,kind,created_at)
    select $1,$2,$3,$4,$5 where
      (select count(*) from market_news_alerts where chat_id=$1 and kind=$4 and created_at >= $6) < $8
      and (select count(*) from market_news_alerts where chat_id=$1 and kind=$4 and created_at >= $7) < $9
    on conflict do nothing returning dedupe_key`,
  [chatId, alert.key, alert.linkHash, alert.kind, now.toISOString(), hour, day, hourMax, dayMax]);
  return Boolean(row);
}

async function stillAuthorized(chatId: number): Promise<boolean> {
  return await mayPublishNews() && (await storedChatId("signal_channel_id"))?.trim() === String(chatId);
}

const internalSources: Sources = {
  headlines: () => fetchNews(20),
  events: (now) => fetchCalendarRange({
    from: now.toISOString().slice(0,10),
    to: new Date(now.getTime() + 24*60*60*1000).toISOString().slice(0,10),
    countries: "US,EU,GB", importance: "high",
  }, { attempts: 1, timeoutMs: 8000 }),
};

/** Independent signal-channel news publisher (default-off), no user DMs or trade signals. */
export async function maybePublishMarketNews(
  transport: TelegramTransport | null, now = new Date(), sources: Sources = internalSources,
): Promise<PublishStats> {
  const stats: PublishStats = { newsSent:0, eventSent:0, failed:0 };
  if (!transport || !(await mayPublishNews())) return {...stats, reason:"disabled"};
  const raw = (await storedChatId("signal_channel_id"))?.trim() ?? "";
  const chatId = Number(raw);
  if (!/^-100\d{3,}$/.test(raw) || !Number.isSafeInteger(chatId)) return {...stats, reason:"signal_channel_unconfigured"};
  if (!(await claimPoll(chatId, now))) return {...stats, reason:"poll_throttled"};

  const [eventResult, newsResult] = await Promise.allSettled([sources.events(now), sources.headlines()]);
  const events = eventResult.status === "fulfilled" && Array.isArray(eventResult.value) ? eventResult.value : [];
  const news = newsResult.status === "fulfilled" && Array.isArray(newsResult.value) ? newsResult.value : [];
  const alerts = [
    ...(await readSetting<unknown>("event_alerts_enabled") === true ? [] : selectUpcomingEvents(events, now)).map((event) => eventAlert(event, now)),
    ...selectImportantHeadlines(news, now).map(headlineAlert),
  ];
  let newsAttempts = 0, eventAttempts = 0;
  for (const alert of alerts) {
    if (alert.kind === "news" && newsAttempts >= 1 || alert.kind === "calendar" && eventAttempts >= 2) continue;
    // Re-check the live flag and channel before each irreversible delivery.
    if (!(await stillAuthorized(chatId))) break;
    if (!(await claimAlert(chatId, alert, now))) continue;
    if (alert.kind === "news") newsAttempts++;
    else eventAttempts++;
    // A database setting change between claim and delivery must stop the send.
    if (!(await stillAuthorized(chatId))) {
      await sql("update market_news_alerts set status='failed' where chat_id=$1 and dedupe_key=$2",[chatId,alert.key]);
      break;
    }
    try {
      const sent = await transport.sendMessage(chatId, alert.html, {channelPost:alert.kind});
      await sql("update market_news_alerts set status='sent',sent_at=now(),message_id=$3 where chat_id=$1 and dedupe_key=$2", [chatId,alert.key,sent.messageId]);
      if (alert.kind === "news") stats.newsSent++;
      else stats.eventSent++;
    } catch {
      // An uncertain Telegram result is not auto-retried; avoids duplicate posts.
      await sql("update market_news_alerts set status='failed' where chat_id=$1 and dedupe_key=$2", [chatId,alert.key]).catch(() => undefined);
      stats.failed++;
    }
  }
  if (eventResult.status === "rejected" && newsResult.status === "rejected") stats.reason = "feeds_unavailable";
  return stats;
}
