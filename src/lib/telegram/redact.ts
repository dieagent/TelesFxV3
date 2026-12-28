const TOKEN_PATTERN = /\d{6,}:[A-Za-z0-9_-]{20,}/g;
const BOT_URL_PATTERN = /bot\d{6,}:[A-Za-z0-9_-]+/gi;

export function redactSecrets(value: string): string {
  return value.replace(BOT_URL_PATTERN, "bot[redacted]").replace(TOKEN_PATTERN, "[redacted-token]");
}

export function safeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : "error";
  return redactSecrets(raw).slice(0, 180);
}
