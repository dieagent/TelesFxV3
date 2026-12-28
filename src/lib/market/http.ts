export type RetryOptions = {
  attempts?: number;
  timeoutMs?: number;
  backoffMs?: number;
  retryOn?: (error: unknown, attempt: number) => boolean;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isRetryableHttpError(error: unknown): boolean {
  if (!(error instanceof Error)) return true;
  if (error.name === "AbortError") return true;
  const match = error.message.match(/\b(\d{3})\b/);
  if (!match) return true;
  const status = Number(match[1]);
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

export async function withRetry<T>(fn: (attempt: number) => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const attempts = options.attempts ?? 3;
  const backoffMs = options.backoffMs ?? 250;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      const retry = options.retryOn ? options.retryOn(error, attempt) : isRetryableHttpError(error);
      if (!retry || attempt === attempts) break;
      await sleep(backoffMs * 2 ** (attempt - 1));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("request failed");
}

export async function fetchJson<T>(url: string, init: RequestInit = {}, options: RetryOptions = {}): Promise<T> {
  return withRetry(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000);
    try {
      const response = await fetch(url, {
        ...init,
        cache: "no-store",
        signal: controller.signal,
        headers: { accept: "application/json", ...(init.headers ?? {}) },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} for ${url}`);
      }
      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }, options);
}
