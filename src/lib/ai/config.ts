import { env } from "@/lib/config";
import type { AiProviderName, AiTask } from "@/lib/ai/types";

const FAST_TASKS = new Set<AiTask>(["qa", "commentary", "news", "support", "moderation"]);

export function aiConfigured(): boolean {
  return Boolean(env("GROQ_API_KEY") || env("OPENROUTER_API_KEY"));
}

export function providerOrder(task: AiTask): AiProviderName[] {
  const preferred = FAST_TASKS.has(task) ? (["groq", "openrouter"] as const) : (["openrouter", "groq"] as const);
  return preferred.filter((provider) =>
    provider === "groq" ? Boolean(env("GROQ_API_KEY")) : Boolean(env("OPENROUTER_API_KEY")),
  );
}

export function modelFor(provider: AiProviderName, task: AiTask): string {
  const override = env(`AI_MODEL_${task.toUpperCase()}`);
  if (override) return override;
  if (provider === "groq") {
    if (task === "moderation") return env("GROQ_MODERATION_MODEL") || "openai/gpt-oss-safeguard-20b";
    if (FAST_TASKS.has(task)) return env("GROQ_FAST_MODEL") || "openai/gpt-oss-20b";
    return env("GROQ_HEAVY_MODEL") || "openai/gpt-oss-120b";
  }
  return env("OPENROUTER_MODEL") || "openrouter/free";
}

export function providerEndpoint(provider: AiProviderName): { url: string; key: string } {
  if (provider === "groq") {
    return { url: "https://api.groq.com/openai/v1/chat/completions", key: env("GROQ_API_KEY") };
  }
  return { url: "https://openrouter.ai/api/v1/chat/completions", key: env("OPENROUTER_API_KEY") };
}
