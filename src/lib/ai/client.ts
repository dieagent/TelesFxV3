import { createHash } from "node:crypto";
import { sql, sqlOne } from "@/lib/db";
import { modelFor, providerEndpoint, providerOrder } from "@/lib/ai/config";
import { isAiEnabled } from "@/lib/ai/flag";
import { AI_SYSTEM_RULES } from "@/lib/ai/guard";
import type { AiProviderName, AiResult, AiTask, AiTool, ChatMessage } from "@/lib/ai/types";

type CompletionResponse = {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
    };
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cacheKey(task: AiTask, messages: ChatMessage[]): string {
  return createHash("sha256").update(JSON.stringify({ task, messages })).digest("hex");
}

async function readCache(key: string): Promise<string | null> {
  try {
    const row = await sqlOne<{ response: string }>(
      "select response from ai_response_cache where cache_key = $1 and expires_at > now()",
      [key],
    );
    return row?.response ?? null;
  } catch {
    return null;
  }
}

async function writeCache(key: string, task: AiTask, provider: string, model: string, response: string, ttlSeconds: number) {
  try {
    await sql(
      `insert into ai_response_cache (cache_key, task, provider, model, response, expires_at)
       values ($1,$2,$3,$4,$5, now() + ($6 || ' seconds')::interval)
       on conflict (cache_key) do update set response = excluded.response, expires_at = excluded.expires_at`,
      [key, task, provider, model, response, String(ttlSeconds)],
    );
  } catch {
    // Cache is optional.
  }
}

async function logUsage(input: {
  task: AiTask;
  provider: string;
  model: string;
  status: string;
  latencyMs: number;
  promptTokens?: number;
  completionTokens?: number;
  cacheHit?: boolean;
  error?: string;
}) {
  try {
    await sql(
      `insert into ai_usage_logs
        (task, provider, model, status, latency_ms, prompt_tokens, completion_tokens, cache_hit, error)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        input.task,
        input.provider,
        input.model,
        input.status,
        input.latencyMs,
        input.promptTokens ?? null,
        input.completionTokens ?? null,
        input.cacheHit ?? false,
        input.error ?? null,
      ],
    );
  } catch {
    // Usage logging must not break the desk.
  }
}

async function callProvider(
  provider: AiProviderName,
  model: string,
  messages: ChatMessage[],
  tools: AiTool[] | undefined,
  timeoutMs: number,
): Promise<CompletionResponse> {
  const endpoint = providerEndpoint(provider);
  let lastError = "provider failed";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(endpoint.url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${endpoint.key}`,
          "content-type": "application/json",
          ...(provider === "openrouter" ? { "HTTP-Referer": "https://telesfx.local", "X-Title": "Teles Fx V3" } : {}),
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.2,
          max_tokens: 700,
          ...(tools?.length ? { tools, tool_choice: "auto" } : {}),
        }),
        signal: controller.signal,
      });
      const payload = (await response.json()) as CompletionResponse;
      if (response.status === 429 || response.status >= 500) {
        lastError = `${provider} ${response.status}`;
        await sleep(400 * 2 ** attempt);
        continue;
      }
      if (!response.ok) throw new Error(payload.error?.message || `${provider} ${response.status}`);
      return payload;
    } catch (error) {
      lastError = error instanceof Error ? error.message : "provider error";
      if (attempt < 2) await sleep(400 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(lastError);
}

export async function completeTask(input: {
  task: AiTask;
  user: string;
  evidence?: string;
  cacheTtlSeconds?: number;
  tools?: AiTool[];
  runTool?: (name: string, args: Record<string, unknown>) => Promise<unknown>;
}): Promise<AiResult> {
  const messages: ChatMessage[] = [
    { role: "system", content: AI_SYSTEM_RULES },
    { role: "user", content: input.evidence ? `${input.user}\n\nFACTS:\n${input.evidence}` : input.user },
  ];
  const key = cacheKey(input.task, messages);
  if (input.cacheTtlSeconds) {
    const cached = await readCache(key);
    if (cached) {
      await logUsage({ task: input.task, provider: "cache", model: "cache", status: "ok", latencyMs: 0, cacheHit: true });
      return { text: cached, provider: "none", model: "cache", cached: true };
    }
  }

  if (!(await isAiEnabled())) {
    return {
      text: "AI is disabled. Core desk flows continue without it.",
      provider: "none",
      model: "none",
      cached: false,
      unavailable: true,
    };
  }

  const providers = providerOrder(input.task);
  if (!providers.length) {
    return {
      text: "AI is not configured. Add GROQ_API_KEY or OPENROUTER_API_KEY.",
      provider: "none",
      model: "none",
      cached: false,
      unavailable: true,
    };
  }

  let lastError = "no provider succeeded";
  for (const provider of providers) {
    const model = modelFor(provider, input.task);
    const started = Date.now();
    try {
      let payload = await callProvider(provider, model, messages, input.tools, input.task === "analysis" || input.task === "owner_report" ? 25000 : 15000);
      const toolCalls = payload.choices?.[0]?.message?.tool_calls ?? [];
      if (toolCalls.length && input.runTool) {
        const toolMessages: ChatMessage[] = [...messages, { role: "assistant", content: payload.choices?.[0]?.message?.content ?? "" }];
        for (const call of toolCalls) {
          const args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
          const result = await input.runTool(call.function.name, args);
          toolMessages.push({
            role: "tool",
            tool_call_id: call.id,
            name: call.function.name,
            content: JSON.stringify(result),
          });
        }
        payload = await callProvider(provider, model, toolMessages, undefined, 20000);
      }
      const text = payload.choices?.[0]?.message?.content?.trim() || "The model returned no text.";
      await logUsage({
        task: input.task,
        provider,
        model,
        status: "ok",
        latencyMs: Date.now() - started,
        promptTokens: payload.usage?.prompt_tokens,
        completionTokens: payload.usage?.completion_tokens,
      });
      if (input.cacheTtlSeconds) await writeCache(key, input.task, provider, model, text, input.cacheTtlSeconds);
      return { text, provider, model, cached: false };
    } catch (error) {
      lastError = error instanceof Error ? error.message : "error";
      await logUsage({
        task: input.task,
        provider,
        model,
        status: "error",
        latencyMs: Date.now() - started,
        error: lastError,
      });
    }
  }
  return {
    text: `AI is temporarily unavailable (${lastError}). Deterministic desk data is unchanged.`,
    provider: "none",
    model: "none",
    cached: false,
    unavailable: true,
  };
}
