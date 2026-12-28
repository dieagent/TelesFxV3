export function parseStartPayload(text: string | undefined): { kind: "referral"; code: string } | { kind: "plain" } {
  const payload = text?.split(" ")[1]?.trim() ?? "";
  if (!payload) return { kind: "plain" };
  const match = payload.match(/^(?:ref_)?([A-Za-z0-9_-]{3,32})$/);
  if (!match) return { kind: "plain" };
  return { kind: "referral", code: match[1] };
}

export function referralCodeFor(telegramUserId: number): string {
  return `u${telegramUserId.toString(36)}`;
}
