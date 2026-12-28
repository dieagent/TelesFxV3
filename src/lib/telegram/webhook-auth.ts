export function webhookSecretConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_WEBHOOK_SECRET?.trim());
}

export function webhookSecretMatches(header: string | null): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret) return false;
  return header === secret;
}
