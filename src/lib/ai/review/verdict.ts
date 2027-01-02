import { z } from "zod";

/**
 * What one model says about one signal. There is no price, level or size field on purpose:
 * the model can keep or skip a signal the rules made, never change its numbers.
 */
export const VerdictSchema = z.object({
  decision: z.enum(["take", "skip"]),
  confidence: z.number().min(0).max(100),
  regime: z.enum(["trend_up", "trend_down", "range", "volatile", "unclear"]),
  news_risk: z.enum(["low", "medium", "high", "unknown"]),
  reasons: z.array(z.string().max(200)).max(3),
  conflicts: z.array(z.string().max(200)).max(3),
});

export type Verdict = z.infer<typeof VerdictSchema>;

/** The same shape for providers that take a JSON schema. Every field is required. */
export const VERDICT_JSON_SCHEMA = {
  name: "signal_verdict",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["decision", "confidence", "regime", "news_risk", "reasons", "conflicts"],
    properties: {
      decision: { type: "string", enum: ["take", "skip"] },
      confidence: { type: "number" },
      regime: { type: "string", enum: ["trend_up", "trend_down", "range", "volatile", "unclear"] },
      news_risk: { type: "string", enum: ["low", "medium", "high", "unknown"] },
      reasons: { type: "array", items: { type: "string" } },
      conflicts: { type: "array", items: { type: "string" } },
    },
  },
} as const;

/** Models wrap JSON in code fences or add words around it: take the first object and check it. */
export function parseVerdict(raw: string): Verdict | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    if (typeof value.confidence === "string") value.confidence = Number(value.confidence);
    if (typeof value.decision === "string") value.decision = value.decision.toLowerCase().trim();
    const cut = (list: unknown) => (Array.isArray(list) ? list.filter((item) => typeof item === "string").slice(0, 3).map((item: string) => item.slice(0, 200)) : []);
    value.reasons = cut(value.reasons);
    value.conflicts = cut(value.conflicts);
    const parsed = VerdictSchema.safeParse(value);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export type ModelVote = {
  provider: string;
  model: string;
  verdict: Verdict | null;
  error?: string;
  latencyMs: number;
};

export type Combined = {
  decision: "take" | "skip" | "none";
  takes: number;
  skips: number;
  answered: number;
  asked: number;
  /** Average confidence of the models that agree with the decision. Logged, never trusted on its own. */
  confidence: number | null;
};

/**
 * Majority of the models that answered. A tie keeps the signal, because the rules made it
 * and the AI has not proven it knows better. No answer at all is "none".
 */
export function combineVotes(votes: ModelVote[]): Combined {
  const answered = votes.filter((vote) => vote.verdict);
  const takes = answered.filter((vote) => vote.verdict!.decision === "take").length;
  const skips = answered.length - takes;
  const decision = answered.length === 0 ? "none" : skips > takes ? "skip" : "take";
  const agreeing = answered.filter((vote) => vote.verdict!.decision === decision);
  const confidence = agreeing.length ? Math.round(agreeing.reduce((sum, vote) => sum + vote.verdict!.confidence, 0) / agreeing.length) : null;
  return { decision, takes, skips, answered: answered.length, asked: votes.length, confidence };
}

/**
 * In filter mode a signal is only held back when enough models answered and most said skip.
 * With one key, one answer is enough; with more keys, at least two must answer.
 */
export function filterBlocks(combined: Combined): boolean {
  const quorum = Math.min(2, combined.asked);
  return combined.decision === "skip" && combined.answered >= quorum;
}
