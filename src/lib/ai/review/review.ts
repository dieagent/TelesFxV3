import { sql, sqlOne } from "@/lib/db";
import { activeProviders, type ActiveProvider } from "@/lib/ai/review/providers";
import { combineVotes, filterBlocks, parseVerdict, VERDICT_JSON_SCHEMA, type Combined, type ModelVote } from "@/lib/ai/review/verdict";
import type { CalendarEvent, NewsItem } from "@/lib/market/types";

export type ReviewMode = "off" | "shadow" | "filter";
const MODE_KEY = "ai_signal_review_mode";

/** Shadow is the default once a key is there: the AI's answer is kept, the signal goes out as the rules say. */
export async function loadReviewMode(): Promise<ReviewMode> {
  try {
    const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = $1", [MODE_KEY]);
    if (row?.value === "off" || row?.value === "shadow" || row?.value === "filter") return row.value;
  } catch {
    // Settings table missing in a bare test database: fall through.
  }
  return "shadow";
}

export async function saveReviewMode(mode: ReviewMode, actorTelegramId: number): Promise<void> {
  await sql(
    `insert into system_settings (key, value, updated_at) values ($1, $2::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [MODE_KEY, JSON.stringify(mode)],
  );
  await sql("insert into audit_logs (actor_telegram_id, action, detail) values ($1,$2,$3::jsonb)", [
    actorTelegramId,
    MODE_KEY,
    JSON.stringify({ mode }),
  ]);
}

export type ReviewCandidate = {
  symbol: string;
  strategyCode: string;
  direction: "LONG" | "SHORT";
  timeframe: string;
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number | null;
  rewardRisk: number;
  reasonCodes: string[];
  /** The rule engine's own readings (trend, ADX, ATR and so on), as text. */
  evidence: string;
  /** When the signal was made. Only weekday and hour go to the model, never the date. */
  madeAt: Date;
  spread?: number | null;
  news?: NewsItem[];
  calendar?: CalendarEvent[];
  extra?: string[];
};

const SYSTEM = [
  "You review one trading signal that a rule-based engine already made. You do not make signals.",
  "Decide only whether the signal should be taken or skipped, from the facts given.",
  "Skip when the facts show clear trouble: the trade points against the higher timeframe, high-impact news is close,",
  "the market looks like a range for a breakout or a breakout for a range trade, or the readings disagree strongly.",
  "Take when nothing in the facts speaks clearly against it. Do not skip only because the future is uncertain.",
  "Never write new prices, entries, stops, targets, lot sizes or win rates. Never promise profit.",
  "Reply with one JSON object only, with exactly these fields:",
  '{"decision":"take"|"skip","confidence":0-100,"regime":"trend_up"|"trend_down"|"range"|"volatile"|"unclear",',
  '"news_risk":"low"|"medium"|"high"|"unknown","reasons":[up to 3 short strings],"conflicts":[up to 3 short strings]}',
].join(" ");

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The facts one model sees. No date, no result, no future price. */
export function buildReviewPrompt(candidate: ReviewCandidate): string {
  const when = `${DAYS[candidate.madeAt.getUTCDay()]} ${String(candidate.madeAt.getUTCHours()).padStart(2, "0")}:00 UTC`;
  const risk = Math.abs(candidate.entry - candidate.stopLoss);
  const lines = [
    `Market: ${candidate.symbol}`,
    `Strategy: ${candidate.strategyCode} on ${candidate.timeframe}`,
    `Direction: ${candidate.direction === "LONG" ? "buy" : "sell"}`,
    `Entry ${candidate.entry}, stop ${candidate.stopLoss}, targets ${candidate.tp1} / ${candidate.tp2}${candidate.tp3 === null ? "" : ` / ${candidate.tp3}`}`,
    `Reward to risk on the last target: ${candidate.rewardRisk}`,
    candidate.spread ? `Spread is ${Math.round((candidate.spread / (risk || 1)) * 100)}% of the stop distance` : "",
    `Made on: ${when}`,
    `Why the rules fired: ${candidate.reasonCodes.join(", ") || "not given"}`,
    "",
    "Engine readings:",
    candidate.evidence.slice(0, 2500),
  ];
  const calendar = (candidate.calendar ?? [])
    .filter((event) => {
      const at = Date.parse(event.time);
      return Number.isFinite(at) && at >= candidate.madeAt.getTime() - 3600_000 && at <= candidate.madeAt.getTime() + 24 * 3600_000;
    })
    .slice(0, 8)
    .map((event) => `- in ${Math.round((Date.parse(event.time) - candidate.madeAt.getTime()) / 60_000)} min: ${event.currency ?? event.countryCode} ${event.name} (${event.importance})`);
  lines.push("", "High-impact calendar, next 24 hours:", ...(calendar.length ? calendar : ["- none listed or not available"]));
  const news = (candidate.news ?? []).slice(0, 6).map((item) => `- ${item.title.slice(0, 160)}`);
  lines.push("", "Latest market headlines:", ...(news.length ? news : ["- not available"]));
  if (candidate.extra?.length) lines.push("", "Other context:", ...candidate.extra.map((line) => `- ${line}`));
  return lines.filter((line, index, all) => line !== "" || all[index - 1] !== "").join("\n");
}

type Fetcher = typeof fetch;

async function askOne(provider: ActiveProvider, prompt: string, fetcher: Fetcher, timeoutMs: number): Promise<ModelVote> {
  const started = Date.now();
  const send = async (jsonMode: ActiveProvider["jsonMode"], extras: boolean) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const body: Record<string, unknown> = {
        model: provider.model,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: prompt },
        ],
      };
      // OpenAI's newer models only take max_completion_tokens. Room is left for a short thought before the answer.
      body[provider.code === "openai" ? "max_completion_tokens" : "max_tokens"] = 1500;
      if (provider.temperature) body.temperature = 0;
      if (provider.reasoning && extras) body.reasoning_effort = "low";
      if (jsonMode === "json_object") body.response_format = { type: "json_object" };
      if (jsonMode === "json_schema") body.response_format = { type: "json_schema", json_schema: VERDICT_JSON_SCHEMA };
      const response = await fetcher(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${provider.key}`,
          "content-type": "application/json",
          ...(provider.code === "openrouter" ? { "X-Title": "Teles Fx V3" } : {}),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const payload = (await response.json().catch(() => ({}))) as {
        choices?: Array<{ message?: { content?: string | null } }>;
        error?: { message?: string } | string;
      };
      if (!response.ok) {
        const message = typeof payload.error === "string" ? payload.error : payload.error?.message;
        return { ok: false as const, status: response.status, error: `${response.status} ${(message ?? "").slice(0, 120)}`.trim() };
      }
      return { ok: true as const, text: payload.choices?.[0]?.message?.content ?? "" };
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    let answer = await send(provider.jsonMode, true);
    // A provider that refuses the JSON or thinking setting is asked once more without both; our parser checks the answer.
    if (!answer.ok && answer.status === 400 && (provider.jsonMode !== "none" || provider.reasoning)) answer = await send("none", false);
    if (!answer.ok) return { provider: provider.code, model: provider.model, verdict: null, error: answer.error, latencyMs: Date.now() - started };
    const verdict = parseVerdict(answer.text);
    return { provider: provider.code, model: provider.model, verdict, error: verdict ? undefined : "answer was not a valid verdict", latencyMs: Date.now() - started };
  } catch (error) {
    const message = error instanceof Error ? (error.name === "AbortError" ? "timed out" : error.message) : "error";
    return { provider: provider.code, model: provider.model, verdict: null, error: message.slice(0, 120), latencyMs: Date.now() - started };
  }
}

async function logVote(vote: ModelVote): Promise<void> {
  try {
    await sql(
      `insert into ai_usage_logs (task, provider, model, status, latency_ms, error) values ('signal_review', $1, $2, $3, $4, $5)`,
      [vote.provider, vote.model, vote.verdict ? "ok" : "error", vote.latencyMs, vote.error ?? null],
    );
  } catch {
    // Logging must never stop a signal.
  }
}

export type ReviewOutcome = { mode: ReviewMode; combined: Combined; votes: ModelVote[]; blocks: boolean; prompt: string };

/** Ask every model with a key at the same time. Never throws: a failure is an answer of "none". */
export async function reviewCandidate(
  candidate: ReviewCandidate,
  options?: { mode?: ReviewMode; fetcher?: Fetcher; timeoutMs?: number; providers?: ActiveProvider[] },
): Promise<ReviewOutcome | null> {
  const mode = options?.mode ?? (await loadReviewMode());
  const providers = options?.providers ?? activeProviders();
  if (mode === "off" || !providers.length) return null;
  const prompt = buildReviewPrompt(candidate);
  const votes = await Promise.all(providers.map((provider) => askOne(provider, prompt, options?.fetcher ?? fetch, options?.timeoutMs ?? 12_000)));
  await Promise.all(votes.map(logVote));
  const combined = combineVotes(votes);
  return { mode, combined, votes, blocks: mode === "filter" && filterBlocks(combined), prompt };
}

/** One row per review, in the AI drafts table that already exists, so no database change is needed. */
export async function recordReview(input: {
  outcome: ReviewOutcome;
  kind: "live" | "replay";
  proposalId?: string | null;
  signalPublicId?: string | null;
  symbol: string;
  strategyCode: string;
  direction: string;
}): Promise<void> {
  const { outcome } = input;
  const summary = `${input.symbol} ${input.strategyCode} ${input.direction}: ${outcome.combined.decision} (${outcome.combined.takes} take, ${outcome.combined.skips} skip, ${outcome.combined.asked - outcome.combined.answered} no answer)`;
  try {
    await sql("insert into ai_drafts (kind, status, body, evidence) values ('signal_review', $1, $2, $3::jsonb)", [
      outcome.combined.decision,
      summary,
      JSON.stringify({
        kind: input.kind,
        mode: outcome.mode,
        heldBack: outcome.blocks,
        proposalId: input.proposalId ?? null,
        signal: input.signalPublicId ?? null,
        symbol: input.symbol,
        strategy: input.strategyCode,
        direction: input.direction,
        combined: outcome.combined,
        votes: outcome.votes.map((vote) => ({ provider: vote.provider, model: vote.model, error: vote.error ?? null, latencyMs: vote.latencyMs, verdict: vote.verdict })),
      }),
    ]);
  } catch {
    // A lost record must never stop a signal.
  }
}

/**
 * A setup the AI held back comes again on the next tick. It is not asked again for a while,
 * so it is not asked until one model happens to say yes, and the keys are not used up.
 */
export async function heldBackRecently(symbol: string, strategyCode: string, direction: string, hours: number): Promise<boolean> {
  try {
    const row = await sqlOne<{ n: string }>(
      `select count(*)::text as n from ai_drafts
       where kind = 'signal_review' and evidence->>'kind' = 'live' and (evidence->>'heldBack')::boolean
         and evidence->>'symbol' = $1 and evidence->>'strategy' = $2 and evidence->>'direction' = $3
         and created_at > now() - ($4 || ' hours')::interval`,
      [symbol, strategyCode, direction, String(hours)],
    );
    return Number(row?.n ?? 0) > 0;
  } catch {
    return false;
  }
}
