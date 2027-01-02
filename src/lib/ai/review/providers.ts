import { env } from "@/lib/config";

/**
 * Chat providers the signal review can use. Every one speaks the OpenAI chat format,
 * so one key in Vercel is all a provider needs. Model names can be changed in Vercel too,
 * because providers rename models often.
 */
export type ReviewProvider = {
  code: string;
  label: string;
  keyEnv: string;
  baseUrl: string;
  defaultModel: string;
  /** How the provider is asked for JSON. Every answer is checked by our own parser anyway. */
  jsonMode: "json_object" | "json_schema" | "none";
  /** Some providers refuse a temperature with structured output. */
  temperature: boolean;
  /** Thinking models: asked to think briefly, so the answer fits and stays cheap. */
  reasoning: boolean;
};

export const REVIEW_PROVIDERS: ReviewProvider[] = [
  { code: "groq", label: "Groq", keyEnv: "GROQ_API_KEY", baseUrl: "https://api.groq.com/openai/v1", defaultModel: "openai/gpt-oss-120b", jsonMode: "json_object", temperature: true, reasoning: true },
  { code: "gemini", label: "Google Gemini", keyEnv: "GEMINI_API_KEY", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", defaultModel: "gemini-flash-latest", jsonMode: "json_schema", temperature: true, reasoning: true },
  { code: "cerebras", label: "Cerebras", keyEnv: "CEREBRAS_API_KEY", baseUrl: "https://api.cerebras.ai/v1", defaultModel: "gpt-oss-120b", jsonMode: "json_object", temperature: true, reasoning: true },
  { code: "openrouter", label: "OpenRouter", keyEnv: "OPENROUTER_API_KEY", baseUrl: "https://openrouter.ai/api/v1", defaultModel: "openrouter/free", jsonMode: "json_object", temperature: true, reasoning: false },
  { code: "deepseek", label: "DeepSeek", keyEnv: "DEEPSEEK_API_KEY", baseUrl: "https://api.deepseek.com", defaultModel: "deepseek-chat", jsonMode: "json_object", temperature: true, reasoning: false },
  { code: "openai", label: "OpenAI", keyEnv: "OPENAI_API_KEY", baseUrl: "https://api.openai.com/v1", defaultModel: "gpt-5-mini", jsonMode: "json_schema", temperature: false, reasoning: true },
  { code: "anthropic", label: "Anthropic Claude", keyEnv: "ANTHROPIC_API_KEY", baseUrl: "https://api.anthropic.com/v1", defaultModel: "claude-haiku-5-5", jsonMode: "json_schema", temperature: false, reasoning: false },
  { code: "mistral", label: "Mistral", keyEnv: "MISTRAL_API_KEY", baseUrl: "https://api.mistral.ai/v1", defaultModel: "mistral-small-latest", jsonMode: "json_object", temperature: true, reasoning: false },
];

/** Any other OpenAI-style provider: base URL, key and model, all three in Vercel. */
export const CUSTOM_PROVIDER_ENV = { baseUrl: "AI_CUSTOM_BASE_URL", key: "AI_CUSTOM_API_KEY", model: "AI_CUSTOM_MODEL" } as const;

export type ActiveProvider = ReviewProvider & { model: string; key: string };

export function modelEnvName(code: string): string {
  return `AI_REVIEW_MODEL_${code.toUpperCase()}`;
}

function customProvider(): ActiveProvider | null {
  const baseUrl = env(CUSTOM_PROVIDER_ENV.baseUrl).replace(/\/+$/, "");
  const key = env(CUSTOM_PROVIDER_ENV.key);
  const model = env(CUSTOM_PROVIDER_ENV.model);
  if (!baseUrl.startsWith("https://") || !key || !model) return null;
  return { code: "custom", label: "Custom", keyEnv: CUSTOM_PROVIDER_ENV.key, baseUrl, defaultModel: model, jsonMode: "json_object", temperature: true, reasoning: false, model, key };
}

/** Which providers have a key, in the order the review uses them. Never returns more than the limit. */
export function activeProviders(): ActiveProvider[] {
  const all: ActiveProvider[] = [];
  for (const provider of REVIEW_PROVIDERS) {
    const key = env(provider.keyEnv);
    if (key) all.push({ ...provider, key, model: env(modelEnvName(provider.code)) || provider.defaultModel });
  }
  const custom = customProvider();
  if (custom) all.push(custom);
  const wanted = env("AI_REVIEW_PROVIDERS").toLowerCase().split(",").map((code) => code.trim()).filter(Boolean);
  const ordered = wanted.length ? wanted.map((code) => all.find((provider) => provider.code === code)).filter((p): p is ActiveProvider => Boolean(p)) : all;
  const limit = Math.max(1, Math.min(5, Math.trunc(Number(env("AI_REVIEW_MAX_MODELS")) || 3)));
  return ordered.slice(0, limit);
}

/** Names only, for the owner panel. A key's value is never read out. */
export function keyPresence(): Array<{ label: string; keyEnv: string; set: boolean; model: string }> {
  const rows = REVIEW_PROVIDERS.map((provider) => ({
    label: provider.label,
    keyEnv: provider.keyEnv,
    set: Boolean(env(provider.keyEnv)),
    model: env(modelEnvName(provider.code)) || provider.defaultModel,
  }));
  const custom = customProvider();
  rows.push({ label: "Custom", keyEnv: CUSTOM_PROVIDER_ENV.key, set: Boolean(custom), model: custom?.model ?? "-" });
  return rows;
}
