import { fetchCalendarRange } from "@/lib/market/biquote";
import type { CalendarEvent } from "@/lib/market/types";
import { formatClockTime, formatDayLabel, resolveTimeZone, zonedDateKey } from "@/lib/format/time";
import { loadDisplayTimeZone } from "@/lib/settings/display";

export type CalendarImpact = "high" | "medium" | "low" | "none";

export type CalendarEventView = {
  id: string;
  timeIso: string;
  timeLabel: string;
  impact: CalendarImpact;
  impactLabel: string;
  currency: string;
  name: string;
  forecast: number | null;
  previous: number | null;
  actual: number | null;
};

export type CalendarDayView = {
  date: string;
  label: string;
  events: CalendarEventView[];
};

export type CalendarWeekView = {
  title: string;
  weekRange: string;
  timezone: string;
  highImpactOnly: boolean;
  source: string | null;
  days: CalendarDayView[];
  eventCount: number;
};

function normalizeImpact(value: string): CalendarImpact {
  const lowered = value.toLowerCase();
  if (lowered === "high" || lowered === "medium" || lowered === "low") return lowered;
  return "none";
}

function impactLabel(impact: CalendarImpact): string {
  if (impact === "high") return "High";
  if (impact === "medium") return "Medium";
  if (impact === "low") return "Low";
  return "None";
}

function emptyToNull(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return value;
}

export function weekBounds(now: Date, timeZone: string): { startKey: string; endKey: string; startIso: string; endIso: string } {
  const resolved = resolveTimeZone(timeZone);
  const todayKey = zonedDateKey(now, resolved);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: resolved, weekday: "short" }).format(now);
  const offsetFromMonday = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[weekday] ?? 0;
  const start = new Date(`${todayKey}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - offsetFromMonday);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  const startKey = start.toISOString().slice(0, 10);
  const endKey = end.toISOString().slice(0, 10);
  return {
    startKey,
    endKey,
    startIso: `${startKey}T00:00:00.000Z`,
    endIso: `${endKey}T23:59:59.999Z`,
  };
}

export function buildCalendarWeekView(input: {
  events: CalendarEvent[];
  now?: Date;
  timeZone?: string;
  highImpactOnly?: boolean;
}): CalendarWeekView {
  const now = input.now ?? new Date();
  const timeZone = resolveTimeZone(input.timeZone);
  const highImpactOnly = Boolean(input.highImpactOnly);
  const bounds = weekBounds(now, timeZone);
  const filtered = input.events
    .filter((event) => {
      const key = zonedDateKey(event.time, timeZone);
      if (key < bounds.startKey || key > bounds.endKey) return false;
      if (highImpactOnly && normalizeImpact(event.importance) !== "high") return false;
      return true;
    })
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));

  const daysMap = new Map<string, CalendarEventView[]>();
  for (const event of filtered) {
    const date = zonedDateKey(event.time, timeZone);
    const row: CalendarEventView = {
      id: event.id,
      timeIso: event.time,
      timeLabel: formatClockTime(event.time, timeZone) ?? event.time,
      impact: normalizeImpact(event.importance),
      impactLabel: impactLabel(normalizeImpact(event.importance)),
      currency: event.currency ?? event.countryCode,
      name: event.name,
      forecast: emptyToNull(event.forecast),
      previous: emptyToNull(event.previous),
      actual: emptyToNull(event.actual),
    };
    const list = daysMap.get(date) ?? [];
    list.push(row);
    daysMap.set(date, list);
  }

  const days: CalendarDayView[] = [];
  const cursor = new Date(`${bounds.startKey}T12:00:00Z`);
  for (let i = 0; i < 7; i += 1) {
    const date = cursor.toISOString().slice(0, 10);
    const events = daysMap.get(date) ?? [];
    if (events.length) {
      days.push({ date, label: formatDayLabel(date, timeZone), events });
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return {
    title: highImpactOnly ? "This week · high impact" : "This week",
    weekRange: `${formatDayLabel(bounds.startKey, timeZone)} – ${formatDayLabel(bounds.endKey, timeZone)}`,
    timezone: timeZone,
    highImpactOnly,
    source: filtered[0]?.source ?? input.events[0]?.source ?? null,
    days,
    eventCount: filtered.length,
  };
}

export async function loadCalendarWeekView(options: {
  highImpactOnly?: boolean;
  now?: Date;
  timeZone?: string;
} = {}): Promise<CalendarWeekView> {
  const now = options.now ?? new Date();
  const timeZone = options.timeZone ?? (await loadDisplayTimeZone());
  const bounds = weekBounds(now, timeZone);
  const fromPad = new Date(`${bounds.startKey}T00:00:00Z`);
  fromPad.setUTCDate(fromPad.getUTCDate() - 1);
  const toPad = new Date(`${bounds.endKey}T00:00:00Z`);
  toPad.setUTCDate(toPad.getUTCDate() + 1);
  const events = await fetchCalendarRange({
    from: fromPad.toISOString().slice(0, 10),
    to: toPad.toISOString().slice(0, 10),
    countries: "US,EU,GB,JP,CN,AU,CA,CH",
  });
  return buildCalendarWeekView({
    events,
    now,
    timeZone,
    highImpactOnly: options.highImpactOnly,
  });
}

export function nextHighImpactEvents(events: CalendarEvent[], now = new Date(), limit = 3): CalendarEvent[] {
  return events
    .filter((event) => normalizeImpact(event.importance) === "high" && Date.parse(event.time) >= now.getTime() - 60_000)
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    .slice(0, limit);
}
