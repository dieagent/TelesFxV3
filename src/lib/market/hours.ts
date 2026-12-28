export type MarketClock = {
  closed: boolean;
  reason: "open" | "weekend" | "daily_break";
  nextOpenAt: string | null;
};

const DAILY_BREAK_START_MIN = 21 * 60 + 55;
const DAILY_BREAK_END_MIN = 23 * 60;

export function goldMarketClock(now = new Date()): MarketClock {
  const day = now.getUTCDay();
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();

  if (day === 6) {
    return { closed: true, reason: "weekend", nextOpenAt: nextSundayOpen(now).toISOString() };
  }
  if (day === 0 && minutes < DAILY_BREAK_END_MIN) {
    return { closed: true, reason: "weekend", nextOpenAt: atUtc(now, 23, 0).toISOString() };
  }
  if (day === 5 && minutes >= DAILY_BREAK_START_MIN) {
    return { closed: true, reason: "weekend", nextOpenAt: nextSundayOpen(now).toISOString() };
  }
  if (day >= 1 && day <= 4 && minutes >= DAILY_BREAK_START_MIN && minutes < DAILY_BREAK_END_MIN) {
    return { closed: true, reason: "daily_break", nextOpenAt: atUtc(now, 23, 0).toISOString() };
  }
  return { closed: false, reason: "open", nextOpenAt: null };
}

export function isGoldMarketOpen(now = new Date()): boolean {
  return !goldMarketClock(now).closed;
}

function atUtc(now: Date, hour: number, minute: number): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, minute, 0));
}

function nextSundayOpen(now: Date): Date {
  const day = now.getUTCDay();
  const add = day === 0 ? 0 : 7 - day;
  const open = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + add, 23, 0, 0));
  if (open.getTime() <= now.getTime()) open.setUTCDate(open.getUTCDate() + 7);
  return open;
}

function zonedOffsetMs(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((entry) => entry.type === type)?.value ?? "0");
  const asUtc = Date.UTC(read("year"), read("month") - 1, read("day"), read("hour"), read("minute"), read("second"));
  return asUtc - at.getTime();
}

function zonedLocalToUtc(timeZone: string, year: number, month: number, day: number, hour: number, minute = 0): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const first = new Date(utcGuess - zonedOffsetMs(timeZone, new Date(utcGuess)));
  return new Date(utcGuess - zonedOffsetMs(timeZone, first));
}

function newYorkDate(now: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value ?? "";
  return {
    year: Number(read("year")),
    month: Number(read("month")),
    day: Number(read("day")),
  };
}

function addUtcDays(year: number, month: number, day: number, delta: number): { year: number; month: number; day: number } {
  const next = new Date(Date.UTC(year, month - 1, day + delta));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}

const SESSION_OPEN_WEEKDAYS = new Set(["Sun", "Mon", "Tue", "Wed", "Thu"]);

export function goldSessionWindow(now = new Date()): { start: Date; end: Date } {
  const local = newYorkDate(now);
  for (let delta = 0; delta <= 4; delta += 1) {
    const day = addUtcDays(local.year, local.month, local.day, -delta);
    const probe = zonedLocalToUtc("America/New_York", day.year, day.month, day.day, 12, 0);
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(probe);
    if (!SESSION_OPEN_WEEKDAYS.has(weekday)) continue;
    const start = zonedLocalToUtc("America/New_York", day.year, day.month, day.day, 18, 0);
    if (start.getTime() <= now.getTime()) {
      const endDay = addUtcDays(day.year, day.month, day.day, 1);
      const end = zonedLocalToUtc("America/New_York", endDay.year, endDay.month, endDay.day, 17, 0);
      return { start, end };
    }
  }
  const fallbackStart = zonedLocalToUtc("America/New_York", local.year, local.month, local.day, 18, 0);
  const fallbackEndDay = addUtcDays(local.year, local.month, local.day, 1);
  return {
    start: fallbackStart,
    end: zonedLocalToUtc("America/New_York", fallbackEndDay.year, fallbackEndDay.month, fallbackEndDay.day, 17, 0),
  };
}

export function previousGoldSessionWindow(now = new Date()): { start: Date; end: Date } {
  const current = goldSessionWindow(now);
  return goldSessionWindow(new Date(current.start.getTime() - 60_000));
}
