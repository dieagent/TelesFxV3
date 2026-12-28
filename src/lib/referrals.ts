export function parseStartPayload(
  text: string | undefined,
): { kind: "referral"; code: string } | { kind: "screen"; screen: string } | { kind: "plain" } {
  const payload = text?.split(" ")[1]?.trim() ?? "";
  if (!payload) return { kind: "plain" };
  const match = payload.match(/^ref_([A-Za-z0-9_-]{3,32})$/);
  if (match) return { kind: "referral", code: match[1] };
  return { kind: "screen", screen: payload };
}

export function referralCodeFor(telegramUserId: number): string {
  return `u${telegramUserId.toString(36)}`;
}

export function referralDeepLink(botUsername: string | undefined, code: string): string {
  return botUsername ? `https://t.me/${botUsername}?start=ref_${code}` : `start payload ref_${code}`;
}
