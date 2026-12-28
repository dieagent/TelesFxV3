export function env(name: string): string {
  return process.env[name]?.trim() ?? "";
}

export function requiredEnv(name: string): string {
  const value = env(name);
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

export function ownerIds(): Set<number> {
  return new Set(
    env("OWNER_TELEGRAM_IDS")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => Number(part))
      .filter((id) => Number.isFinite(id)),
  );
}

export function isOwner(telegramUserId: number | undefined): boolean {
  if (!telegramUserId) return false;
  return ownerIds().has(telegramUserId);
}

export async function isOwnerAsync(telegramUserId: number | undefined): Promise<boolean> {
  const { isOwnerId } = await import("@/lib/owner-ids");
  return isOwnerId(telegramUserId);
}

export const TIMEFRAMES = ["M1", "M5", "M15", "M30", "H1", "H4", "D1"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

export const TIMEFRAME_TO_BIQUOTE: Record<Timeframe, string> = {
  M1: "1m",
  M5: "5m",
  M15: "15m",
  M30: "30m",
  H1: "1h",
  H4: "4h",
  D1: "1d",
};
