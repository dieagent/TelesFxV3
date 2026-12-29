export type SessionName = "Asia" | "London" | "New York" | "Off hours";

/** Offset of a zone at a given moment, so every session follows its own daylight-saving rules. */
function zoneOffsetMs(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return Date.UTC(read("year"), read("month") - 1, read("day"), read("hour"), read("minute"), read("second")) - Math.floor(at.getTime() / 1000) * 1000;
}
function localClock(timeZone: string, at: Date): Date {
  return new Date(at.getTime() + zoneOffsetMs(timeZone, at));
}

/** Local business hours: Tokyo 9 to 18, London and New York 8 to 17. */
export function currentSessions(now = new Date()): SessionName[] {
  const within = (zone: string, from: number, to: number) => {
    const hour = localClock(zone, now).getUTCHours();
    return hour >= from && hour < to;
  };
  const open: SessionName[] = [];
  if (within("Asia/Tokyo", 9, 18)) open.push("Asia");
  if (within("Europe/London", 8, 17)) open.push("London");
  if (within("America/New_York", 8, 17)) open.push("New York");
  return open.length ? open : ["Off hours"];
}

export function sessionLabel(now = new Date()): string {
  return currentSessions(now).join(" + ");
}

export type SessionId = "sydney" | "tokyo" | "london" | "newyork";
export type SessionOpening = { id: SessionId; name: string; label: string; zone: string; hour: number; days: number[]; focus: string[] };

/**
 * The forex day starts at 5 PM in New York, which is when the Sydney session opens, so the first
 * card of the week never comes before the market itself. `days` are local weekdays (0 = Sunday).
 */
export const SESSION_OPENINGS: SessionOpening[] = [
  { id: "sydney", name: "Sydney", label: "Sydney session", zone: "America/New_York", hour: 17, days: [0, 1, 2, 3, 4], focus: ["AUDUSD", "XAUUSD", "USDJPY", "BTCUSD"] },
  { id: "tokyo", name: "Tokyo", label: "Asian session", zone: "Asia/Tokyo", hour: 9, days: [1, 2, 3, 4, 5], focus: ["USDJPY", "GBPJPY", "XAUUSD", "AUDUSD", "BTCUSD"] },
  { id: "london", name: "London", label: "London session", zone: "Europe/London", hour: 8, days: [1, 2, 3, 4, 5], focus: ["XAUUSD", "GBPUSD", "EURUSD", "GBPJPY", "BTCUSD"] },
  { id: "newyork", name: "New York", label: "New York session", zone: "America/New_York", hour: 8, days: [1, 2, 3, 4, 5], focus: ["XAUUSD", "NAS100", "US30", "BTCUSD", "EURUSD"] },
];

/** The session that opened in the last `windowMs`, with its exact opening time. */
export function sessionJustOpened(now: Date, windowMs: number): Array<{ session: SessionOpening; openedAt: Date }> {
  return SESSION_OPENINGS.flatMap((session) => {
    const local = localClock(session.zone, now);
    if (!session.days.includes(local.getUTCDay())) return [];
    const minutes = local.getUTCHours() * 60 + local.getUTCMinutes() - session.hour * 60;
    const since = minutes * 60_000 + local.getUTCSeconds() * 1000;
    if (since < 0 || since >= windowMs) return [];
    return [{ session, openedAt: new Date(Math.floor((now.getTime() - since) / 60_000) * 60_000) }];
  });
}
