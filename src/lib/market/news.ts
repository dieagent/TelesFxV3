import type { NewsItem } from "./types";

/** Public, publisher-provided news feeds. Read metadata only, never article bodies. */
type NewsFeed = {
  url: string;
  source: string;
  publisher: string;
  /** General-purpose releases are filtered to market-moving macro context. */
  relevant?: RegExp;
};

const macroTerms = /monetary policy|interest rate|economic outlook|inflation|exchange rate|growth|gross domestic product|\bGDP\b|personal income|personal consumption|consumer spending|(?:consumer|producer) price|payroll|employment|labou?r market|unemployment|economic projections|policy decision|discount rate|\bgold\b|\bFOMC\b/i;

export const OFFICIAL_NEWS_FEEDS: readonly NewsFeed[] = [
  { url: "https://www.federalreserve.gov/feeds/press_monetary.xml", source: "fed", publisher: "Federal Reserve" },
  { url: "https://www.federalreserve.gov/feeds/speeches.xml", source: "fed", publisher: "Federal Reserve", relevant: macroTerms },
  { url: "https://www.bea.gov/rss/rss.xml", source: "bea", publisher: "U.S. BEA", relevant: macroTerms },
  { url: "https://www.bls.gov/feed/cpi.rss", source: "bls", publisher: "U.S. BLS" },
  { url: "https://www.bls.gov/feed/empsit.rss", source: "bls", publisher: "U.S. BLS" },
  { url: "https://www.ecb.europa.eu/rss/press.html", source: "ecb", publisher: "ECB", relevant: macroTerms },
];

const MAX_FEED_BYTES = 768 * 1024;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const CACHE_TTL_MS = 60 * 1000;
const EMPTY_CACHE_TTL_MS = 15 * 1000;
const FEED_TIMEOUT_MS = 8000;

function decodeXml(text: string): string {
  const named: Record<string, string> = {amp:"&",quot:'"',apos:"'",lt:"<",gt:">"};
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt);/gi, (token, value: string) => {
    if (!value.startsWith("#")) return named[value.toLowerCase()] ?? token;
    const n = value[1]?.toLowerCase() === "x" ? Number.parseInt(value.slice(2), 16) : Number(value.slice(1));
    return Number.isInteger(n) && n >= 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
  });
}

function plainText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, maxLength) : null;
}

export function safeNewsUrl(value: unknown, sourceHost?: string): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") ||
        !host.includes(".") || host.endsWith(".local") || host.endsWith(".localhost") || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return null;
    if (sourceHost && host !== sourceHost) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function validDate(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

/** Drop unsafe/malformed rows before links can enter the desk UI or AI context. */
export function normalizeBiquoteNews(value: unknown, now = Date.now()): NewsItem[] {
  if (!Array.isArray(value)) throw new Error("Unexpected Biquote news response");
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const row = entry as Record<string, unknown>;
    const title = plainText(row.title, 350);
    const url = safeNewsUrl(row.url);
    const publishedAt = validDate(row.publishedDate);
    if (!title || !url || !publishedAt || !isRecent(publishedAt, now)) return [];
    return [{ title, url, publisher: plainText(row.publisher, 100) ?? new URL(url).hostname, publishedAt, source: "biquote" }];
  });
}

function isRecent(date: string, now: number): boolean {
  const age = now - Date.parse(date);
  // A five-minute tolerance handles source/host clock skew, not future news.
  return Number.isFinite(age) && age >= -5 * 60 * 1000 && age <= MAX_AGE_MS;
}

function xmlElement(body: string, name: string): string | null {
  const match = body.match(new RegExp("<(?:[\\w.-]+:)?" + name + "\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?" + name + "\\s*>", "i"));
  return match ? decodeXml(match[1]).trim() : null;
}

function attribute(tag: string, name: string): string | null {
  const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*([\\\"'])" + "([\\s\\S]*?)\\1", "i"));
  return match ? decodeXml(match[2]) : null;
}

/**
 * Extract only RSS/Atom metadata from fixed, known official sources.
 * No XML entity expansion, DTD loading, third-party URLs or article downloads.
 */
export function parseOfficialNewsFeed(xml: string, feed: NewsFeed, now = Date.now()): NewsItem[] {
  if (!/<(?:[\w.-]+:)?(?:rss|feed)\b/i.test(xml) || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Invalid news feed");
  const host = new URL(feed.url).hostname;
  const items: NewsItem[] = [];
  for (const match of xml.matchAll(/<(?:[\w.-]+:)?(item|entry)\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?\1\s*>/gi)) {
    const [, kind, body] = match;
    const title = plainText(xmlElement(body, "title"), 350);
    const date = validDate(xmlElement(body, kind.toLowerCase() === "entry" ? "published" : "pubDate") || xmlElement(body, "updated"));
    let rawLink = xmlElement(body, "link");
    if (kind.toLowerCase() === "entry") {
      const links = [...body.matchAll(/<(?:[\w.-]+:)?link\b[^>]*>/gi)].map((entry) => entry[0]);
      const alternate = links.find((tag) => (!attribute(tag, "rel") || attribute(tag, "rel") === "alternate") && attribute(tag, "href"));
      rawLink = alternate ? attribute(alternate, "href") : rawLink;
    }
    const url = safeNewsUrl(rawLink, host);
    if (!title || !url || !date || !isRecent(date, now) || (feed.relevant && !feed.relevant.test(title))) continue;
    items.push({ title, url, publisher: feed.publisher, publishedAt: date, source: feed.source });
    if (items.length >= 25) break;
  }
  return items;
}

async function fetchFeed(feed: NewsFeed): Promise<NewsItem[]> {
  const response = await fetch(feed.url, {
    signal: AbortSignal.timeout(FEED_TIMEOUT_MS), redirect: "error", cache: "no-store",
    headers: { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml", "user-agent": "TelesFX-RSS-Reader/1.0" },
  });
  if (!response.ok || !response.body) throw new Error("Official news feed unavailable");
  const advertised = Number(response.headers.get("content-length"));
  if (advertised > MAX_FEED_BYTES) {
    await response.body.cancel();
    throw new Error("Official news feed too large");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let content = "", size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_FEED_BYTES) throw new Error("Official news feed too large");
      content += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  content += decoder.decode();
  return parseOfficialNewsFeed(content, feed);
}

function titleKey(title: string): string {
  return title.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function urlKey(value: string): string {
  const url = new URL(value);
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.toString();
}

/** Prefer primary gold coverage; fill only missing slots with newest macro context. */
export function mergeNews(primary: NewsItem[], fallback: NewsItem[], limit: number): NewsItem[] {
  if (limit <= 0) return [];
  const out: NewsItem[] = [], seenTitles = new Set<string>(), seenUrls = new Set<string>();
  const latest = (a: NewsItem, b: NewsItem) => Date.parse(b.publishedAt ?? "") - Date.parse(a.publishedAt ?? "");
  for (const item of [...primary].sort(latest).concat([...fallback].sort(latest))) {
    const title = titleKey(item.title);
    const url = urlKey(item.url);
    if (seenTitles.has(title) || seenUrls.has(url)) continue;
    seenTitles.add(title); seenUrls.add(url);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

let fallbackCache: { expiresAt: number; items: NewsItem[] } | undefined;
let inFlight: Promise<NewsItem[]> | undefined;

/** Small per-instance cache and in-flight deduplication protect public endpoints. */
export async function officialMacroNews(): Promise<NewsItem[]> {
  if (fallbackCache && fallbackCache.expiresAt > Date.now()) return fallbackCache.items;
  if (!inFlight) {
    inFlight = Promise.allSettled(OFFICIAL_NEWS_FEEDS.map(fetchFeed)).then((results) => {
      const items = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
      if (results.every((result) => result.status === "rejected")) throw new Error("All official news feeds unavailable");
      fallbackCache = { expiresAt: Date.now() + (items.length ? CACHE_TTL_MS : EMPTY_CACHE_TTL_MS), items: mergeNews([], items, 50) };
      return fallbackCache.items;
    }).finally(() => { inFlight = undefined; });
  }
  return inFlight;
}
