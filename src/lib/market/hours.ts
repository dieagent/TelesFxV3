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
