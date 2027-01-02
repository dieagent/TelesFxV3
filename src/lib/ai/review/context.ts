import { fetchNews } from "@/lib/market/biquote";
import type { NewsItem } from "@/lib/market/types";

const memo = globalThis as unknown as { telesAiNews?: { at: number; items: NewsItem[] }; telesAiFng?: { at: number; line: string | null } };

/** Headlines for the review, read at most once every 10 minutes. Empty when the feed is down. */
export async function reviewNews(): Promise<NewsItem[]> {
  const cached = memo.telesAiNews;
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.items;
  const items = await fetchNews(6).catch(() => [] as NewsItem[]);
  memo.telesAiNews = { at: Date.now(), items };
  return items;
}

/** The crypto Fear and Greed reading (alternative.me, no key). Only for coin signals; null when it can't be read. */
export async function cryptoMood(fetcher: typeof fetch = fetch): Promise<string | null> {
  const cached = memo.telesAiFng;
  if (cached && Date.now() - cached.at < 30 * 60_000) return cached.line;
  // Tests never reach the real site.
  if (process.env.VITEST && fetcher === fetch) return null;
  let line: string | null = null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const response = await fetcher("https://api.alternative.me/fng/?limit=2", { signal: controller.signal }).finally(() => clearTimeout(timer));
    const payload = (await response.json()) as { data?: Array<{ value?: string; value_classification?: string }> };
    const [now, before] = payload.data ?? [];
    if (now?.value) line = `Crypto Fear and Greed index ${now.value} (${now.value_classification ?? "?"}), yesterday ${before?.value ?? "?"}`;
  } catch {
    line = null;
  }
  memo.telesAiFng = { at: Date.now(), line };
  return line;
}

export function isCoin(symbol: string): boolean {
  return /^(BTC|ETH|SOL|XRP|BNB|DOGE|LTC|ADA)/.test(symbol);
}
