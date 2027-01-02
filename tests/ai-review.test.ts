import { afterEach, describe, expect, it } from "vitest";
import { activeProviders, keyPresence, REVIEW_PROVIDERS, type ActiveProvider } from "@/lib/ai/review/providers";
import { buildReviewPrompt, heldBackRecently, loadReviewMode, recordReview, reviewCandidate, saveReviewMode, type ReviewCandidate } from "@/lib/ai/review/review";
import { combineVotes, filterBlocks, parseVerdict, type ModelVote } from "@/lib/ai/review/verdict";

const KEY_NAMES = [...REVIEW_PROVIDERS.map((provider) => provider.keyEnv), "AI_CUSTOM_BASE_URL", "AI_CUSTOM_API_KEY", "AI_CUSTOM_MODEL", "AI_REVIEW_PROVIDERS", "AI_REVIEW_MAX_MODELS"];
const saved = Object.fromEntries(KEY_NAMES.map((name) => [name, process.env[name]]));
function clearKeys() {
  for (const name of KEY_NAMES) delete process.env[name];
}
afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const candidate: ReviewCandidate = {
  symbol: "XAUUSD",
  strategyCode: "trend_continuation",
  direction: "LONG",
  timeframe: "M15",
  entry: 2650.5,
  stopLoss: 2644.2,
  tp1: 2656.8,
  tp2: 2663.1,
  tp3: 2669.4,
  rewardRisk: 3,
  reasonCodes: ["H4_TREND_UP", "PULLBACK_HELD"],
  evidence: "D1 bullish ADX 28; H4 bullish; H1 ATR 4.1",
  madeAt: new Date("2027-01-04T14:20:00Z"),
  spread: 0.3,
  calendar: [{ id: "1", time: "2027-01-04T15:00:00Z", countryCode: "US", currency: "USD", name: "ISM Services", importance: "high", actual: null, forecast: null, previous: null, source: "test" }],
  news: [{ title: "Gold steady before US data", url: "https://example.test/a", publisher: null, publishedAt: null, source: "test" }],
};

const verdict = (decision: "take" | "skip", confidence = 60) => JSON.stringify({ decision, confidence, regime: "trend_up", news_risk: "medium", reasons: ["ok"], conflicts: [] });

function fakeProviders(n: number): ActiveProvider[] {
  return REVIEW_PROVIDERS.slice(0, n).map((provider) => ({ ...provider, key: `secret-${provider.code}`, model: provider.defaultModel }));
}

function fakeFetch(answers: Record<string, () => Response | Promise<Response>>) {
  const calls: Array<{ url: string; body: Record<string, unknown>; auth: string }> = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ url, body, auth: String((init?.headers as Record<string, string>)?.authorization ?? "") });
    const host = Object.keys(answers).find((part) => url.includes(part));
    if (!host) return new Response("{}", { status: 404 });
    return answers[host]();
  }) as typeof fetch;
  return { fetcher, calls };
}
const chat = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

describe("AI verdict parsing", () => {
  it("reads JSON inside fences and words", () => {
    expect(parseVerdict("Sure!\n```json\n" + verdict("skip", 70) + "\n```")).toMatchObject({ decision: "skip", confidence: 70 });
  });
  it("turns loose answers into a clean verdict or nothing", () => {
    expect(parseVerdict('{"decision":"TAKE","confidence":"55","regime":"range","news_risk":"low","reasons":["a","b","c","d"],"conflicts":[]}')?.reasons).toHaveLength(3);
    expect(parseVerdict("I think you should buy gold")).toBeNull();
    expect(parseVerdict('{"decision":"buy","confidence":50}')).toBeNull();
    expect(parseVerdict('{"decision":"take","confidence":500,"regime":"range","news_risk":"low","reasons":[],"conflicts":[]}')).toBeNull();
  });
  it("has no field for a price level", () => {
    const parsed = parseVerdict('{"decision":"take","confidence":50,"regime":"range","news_risk":"low","reasons":[],"conflicts":[],"entry":1,"stop":2}');
    expect(parsed).not.toBeNull();
    expect(Object.keys(parsed!)).not.toContain("entry");
    expect(Object.keys(parsed!)).not.toContain("stop");
  });
});

describe("combining models", () => {
  const vote = (decision: "take" | "skip" | null): ModelVote => ({ provider: "x", model: "m", latencyMs: 1, verdict: decision ? parseVerdict(verdict(decision)) : null });
  it("uses the majority and keeps the signal on a tie", () => {
    expect(combineVotes([vote("skip"), vote("skip"), vote("take")]).decision).toBe("skip");
    expect(combineVotes([vote("skip"), vote("take")]).decision).toBe("take");
    expect(combineVotes([vote(null), vote(null)]).decision).toBe("none");
  });
  it("needs two answers to hold a signal back when two or more models are asked", () => {
    expect(filterBlocks(combineVotes([vote("skip"), vote(null), vote(null)]))).toBe(false);
    expect(filterBlocks(combineVotes([vote("skip"), vote("skip"), vote(null)]))).toBe(true);
    expect(filterBlocks(combineVotes([vote("skip")]))).toBe(true);
    expect(filterBlocks(combineVotes([vote("take"), vote("take")]))).toBe(false);
  });
});

describe("prompt", () => {
  it("gives levels, calendar and headlines but no date", () => {
    const prompt = buildReviewPrompt(candidate);
    expect(prompt).toContain("Entry 2650.5, stop 2644.2");
    expect(prompt).toContain("Monday 14:00 UTC");
    expect(prompt).toContain("in 40 min: USD ISM Services");
    expect(prompt).toContain("Gold steady before US data");
    expect(prompt).not.toMatch(/2027|2026-|01-04/);
  });
});

describe("providers from Vercel keys", () => {
  it("uses only providers with a key, at most three, in a fixed order", () => {
    clearKeys();
    expect(activeProviders()).toEqual([]);
    process.env.OPENAI_API_KEY = "k1";
    process.env.GROQ_API_KEY = "k2";
    process.env.GEMINI_API_KEY = "k3";
    process.env.DEEPSEEK_API_KEY = "k4";
    expect(activeProviders().map((provider) => provider.code)).toEqual(["groq", "gemini", "deepseek"]);
    process.env.AI_REVIEW_PROVIDERS = "openai,groq";
    expect(activeProviders().map((provider) => provider.code)).toEqual(["openai", "groq"]);
  });
  it("takes a custom provider only with an https address, key and model", () => {
    clearKeys();
    process.env.AI_CUSTOM_BASE_URL = "http://insecure.test/v1";
    process.env.AI_CUSTOM_API_KEY = "k";
    process.env.AI_CUSTOM_MODEL = "m";
    expect(activeProviders()).toEqual([]);
    process.env.AI_CUSTOM_BASE_URL = "https://api.example.test/v1/";
    expect(activeProviders()[0]).toMatchObject({ code: "custom", baseUrl: "https://api.example.test/v1", model: "m" });
  });
  it("shows key names, never key values", () => {
    clearKeys();
    process.env.GROQ_API_KEY = "very-secret-value";
    const text = JSON.stringify(keyPresence());
    expect(text).toContain("GROQ_API_KEY");
    expect(text).not.toContain("very-secret-value");
  });
});

describe("review call", () => {
  it("asks every model at once and holds back only in filter mode", async () => {
    const { fetcher, calls } = fakeFetch({
      "groq.com": () => chat(verdict("skip")),
      "googleapis.com": () => chat(verdict("skip")),
      "cerebras.ai": () => chat(verdict("take")),
    });
    const shadow = await reviewCandidate(candidate, { mode: "shadow", fetcher, providers: fakeProviders(3) });
    expect(shadow?.combined).toMatchObject({ decision: "skip", skips: 2, takes: 1 });
    expect(shadow?.blocks).toBe(false);
    const filter = await reviewCandidate(candidate, { mode: "filter", fetcher, providers: fakeProviders(3) });
    expect(filter?.blocks).toBe(true);
    expect(calls).toHaveLength(6);
    expect(calls[0].auth).toBe("Bearer secret-groq");
    expect(JSON.stringify(shadow)).not.toContain("secret-");
  });
  it("asks again without the JSON setting when a provider refuses it", async () => {
    let first = true;
    const { fetcher, calls } = fakeFetch({
      "groq.com": () => {
        if (first) {
          first = false;
          return new Response(JSON.stringify({ error: { message: "response_format not supported" } }), { status: 400 });
        }
        return chat(verdict("take"));
      },
    });
    const result = await reviewCandidate(candidate, { mode: "shadow", fetcher, providers: fakeProviders(1) });
    expect(result?.combined.decision).toBe("take");
    expect(calls[0].body.response_format).toBeDefined();
    expect(calls[1].body.response_format).toBeUndefined();
  });
  it("turns errors and slow models into no answer, never a throw", async () => {
    const { fetcher } = fakeFetch({
      "groq.com": () => new Response("{}", { status: 500 }),
      "googleapis.com": () => new Promise<Response>((_, reject) => setTimeout(() => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), 20)),
    });
    const result = await reviewCandidate(candidate, { mode: "filter", fetcher, providers: fakeProviders(2), timeoutMs: 10 });
    expect(result?.combined.decision).toBe("none");
    expect(result?.blocks).toBe(false);
    expect(result?.votes.map((vote) => vote.error)).toEqual(["500", "timed out"]);
  });
  it("does nothing with no key or when switched off", async () => {
    expect(await reviewCandidate(candidate, { mode: "shadow", providers: [] })).toBeNull();
    expect(await reviewCandidate(candidate, { mode: "off", providers: fakeProviders(2) })).toBeNull();
  });
});

describe("mode and records", () => {
  it("starts in watch-only mode and keeps the owner's choice", async () => {
    expect(await loadReviewMode()).toBe("shadow");
    await saveReviewMode("filter", 1);
    expect(await loadReviewMode()).toBe("filter");
    await saveReviewMode("shadow", 1);
  });
  it("remembers a held-back setup so it is not asked again right away", async () => {
    const { fetcher } = fakeFetch({ "groq.com": () => chat(verdict("skip")) });
    const outcome = (await reviewCandidate(candidate, { mode: "filter", fetcher, providers: fakeProviders(1) }))!;
    expect(await heldBackRecently("XAUUSD", "trend_continuation", "LONG", 4)).toBe(false);
    await recordReview({ outcome, kind: "live", proposalId: "1", symbol: "XAUUSD", strategyCode: "trend_continuation", direction: "LONG" });
    expect(await heldBackRecently("XAUUSD", "trend_continuation", "LONG", 4)).toBe(true);
    expect(await heldBackRecently("XAUUSD", "trend_continuation", "SHORT", 4)).toBe(false);
  });
});
