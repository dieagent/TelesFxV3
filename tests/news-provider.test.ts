import { describe, expect, it, vi } from "vitest";
import { OFFICIAL_NEWS_FEEDS, mergeNews, normalizeBiquoteNews, parseOfficialNewsFeed, safeNewsUrl } from "@/lib/market/news";

const now = Date.parse("2026-12-30T00:00:00Z");
const fed = OFFICIAL_NEWS_FEEDS[0];
const bls = OFFICIAL_NEWS_FEEDS.find((feed) => feed.source === "bls")!;
const bea = OFFICIAL_NEWS_FEEDS.find((feed) => feed.source === "bea")!;
const fresh = "2026-12-29T12:00:00Z";

describe("headline metadata fallbacks", () => {
  it("sanitizes source links and excludes stale, future, malformed data", () => {
    expect(safeNewsUrl("javascript:alert(1)")).toBeNull();
    expect(safeNewsUrl("http://publisher.example/a")).toBeNull();
    expect(safeNewsUrl("https://user:pass@publisher.example/a")).toBeNull();
    expect(safeNewsUrl("https://127.0.0.1/secret")).toBeNull();
    expect(safeNewsUrl("https://other.example/test", "www.federalreserve.gov")).toBeNull();
    const rows = normalizeBiquoteNews([
      { title: "Gold <b>rises</b>", url: "https://publisher.example/a", publisher: "Wire", publishedDate: fresh },
      { title: "Bad future", url: "https://publisher.example/b", publishedDate: "2027-01-01T00:00:00Z" },
      { title: "Stale", url: "https://publisher.example/old", publishedDate: "2025-01-01T00:00:00Z" },
      { title: "No date", url: "https://publisher.example/c" },
      { title: "Unsafe", url: "javascript:alert(1)", publishedDate: fresh },
    ], now);
    expect(rows).toEqual([{ title: "Gold rises", url: "https://publisher.example/a", publisher: "Wire", publishedAt: "2026-12-29T12:00:00.000Z", source: "biquote" }]);
  });

  it("reads RSS titles, links and published dates only, never article contents", () => {
    const items = parseOfficialNewsFeed(`<rss><channel>
      <item><title>Fed &amp; rates &#x2022;</title><link>https://www.federalreserve.gov/a?x=1&amp;y=2</link><pubDate>Tue, 29 Dec 2026 12:00:00 GMT</pubDate><description>Do not include this article body</description></item>
      <item><title>Wrong host</title><link>https://publisher.example/a</link><pubDate>${fresh}</pubDate></item>
      <item><title>Old</title><link>https://www.federalreserve.gov/old</link><pubDate>2025-01-01</pubDate></item>
      </channel></rss>`, fed, now);
    expect(items).toEqual([{ title:"Fed & rates •", url:"https://www.federalreserve.gov/a?x=1&y=2", publisher:"Federal Reserve", publishedAt:"2026-12-29T12:00:00.000Z",source:"fed" }]);
    expect(JSON.stringify(items)).not.toContain("article body");
    expect(() => parseOfficialNewsFeed('<!DOCTYPE rss [<!ENTITY foo SYSTEM "file:///etc/passwd">]><rss/>', fed, now)).toThrow();
  });

  it("handles Atom link attributes and excludes unrelated general releases", () => {
    const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Consumer price index</title><link rel="self" href="https://www.bls.gov/feed/cpi.rss"/><link href="https://www.bls.gov/news.release/cpi.htm"/><published>${fresh}</published></entry></feed>`;
    expect(parseOfficialNewsFeed(xml, bls, now)[0]?.url).toBe("https://www.bls.gov/news.release/cpi.htm");
    const items = parseOfficialNewsFeed(`<rss><channel><item><title>GDP third estimate</title><link>https://www.bea.gov/news/gdp</link><pubDate>${fresh}</pubDate></item><item><title>Employment by county archive</title><link>https://www.bea.gov/old</link><pubDate>2025-01-01</pubDate></item><item><title>Awards announcement</title><link>https://www.bea.gov/news/award</link><pubDate>${fresh}</pubDate></item></channel></rss>`, bea, now);
    expect(items.map((item) => item.title)).toEqual(["GDP third estimate"]);
  });

  it("preserves direct gold coverage, removes duplicate titles and tracking URLs, fills only missing slots", () => {
    const primary = normalizeBiquoteNews([{title:"Gold gains",url:"https://publisher.example/gold?utm_source=feed",publishedDate:fresh}], now);
    const fallback = [
      {...primary[0], url:"https://publisher.example/gold?utm_source=other"},
      {...primary[0], title:"Gold gains!", url:"https://publisher.example/duplicate"},
      {...primary[0], title:"Fed rates", url:"https://publisher.example/rates", source:"fed"},
      {...primary[0], title:"GDP", url:"https://publisher.example/gdp", source:"bea"},
    ];
    expect(mergeNews(primary,fallback,2).map((item) => item.title)).toEqual(["Gold gains","Fed rates"]);
  });

  it("fetches six independent sources only when primary headlines are missing", async () => {
    vi.resetModules();
    const date = new Date().toISOString();
    const mock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.hostname === "biquote.io") return Response.json([{ title:"Gold gains", url:"https://publisher.example/gold", publishedDate:date }]);
      if (url.hostname === "www.bea.gov") return new Response(`<rss><channel><item><title>GDP release</title><link>https://www.bea.gov/news/gdp</link><pubDate>${date}</pubDate></item></channel></rss>`);
      return new Response("", {status:503});
    });
    vi.stubGlobal("fetch", mock);
    try {
      const { fetchNews } = await import("@/lib/market/biquote");
      const full = await fetchNews(1);
      expect(full.map((item) => item.source)).toEqual(["biquote"]);
      expect(mock).toHaveBeenCalledTimes(1);
      const filled = await fetchNews(5);
      expect(filled.map((item) => item.source)).toEqual(["biquote","bea"]);
      expect(mock).toHaveBeenCalledTimes(8);
      await fetchNews(5);
      expect(mock).toHaveBeenCalledTimes(9); // official-source cache; fresh primary remains independent
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
