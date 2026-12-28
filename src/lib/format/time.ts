export const DEFAULT_DISPLAY_TIMEZONE = "Asia/Kolkata";

const ZONE_ABBREVIATIONS: Record<string, string> = {
  "Asia/Kolkata": "IST",
  "Asia/Calcutta": "IST",
  UTC: "UTC",
  "Etc/UTC": "UTC",
};

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function resolveTimeZone(timeZone: string | null | undefined): string {
  if (timeZone && isValidTimeZone(timeZone)) return timeZone;
  return DEFAULT_DISPLAY_TIMEZONE;
}

function part(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((entry) => entry.type === type)?.value ?? "";
}

export function timeZoneAbbreviation(timeZone: string, at = new Date()): string {
  const resolved = resolveTimeZone(timeZone);
  if (ZONE_ABBREVIATIONS[resolved]) return ZONE_ABBREVIATIONS[resolved];
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: resolved,
    timeZoneName: "short",
  }).formatToParts(at);
  return part(parts, "timeZoneName") || resolved;
}

export function formatAbsoluteTime(
  iso: string | Date | null | undefined,
  timeZone: string = DEFAULT_DISPLAY_TIMEZONE,
): string | null {
  if (iso === null || iso === undefined || iso === "") return null;
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const resolved = resolveTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: resolved,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(date);
  const day = part(parts, "day");
  const month = part(parts, "month");
  const hour = part(parts, "hour");
  const minute = part(parts, "minute");
  const dayPeriod = part(parts, "dayPeriod").toUpperCase();
  return `${day} ${month}, ${hour}:${minute} ${dayPeriod} ${timeZoneAbbreviation(resolved, date)}`;
}

export function formatRelativeTime(
  iso: string | Date | null | undefined,
  now: Date = new Date(),
): string | null {
  if (iso === null || iso === undefined || iso === "") return null;
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const deltaMs = now.getTime() - date.getTime();
  const future = deltaMs < 0;
  const absSeconds = Math.round(Math.abs(deltaMs) / 1000);
  const suffix = (label: string) => (future ? `in ${label}` : `${label} ago`);
  if (absSeconds < 45) return future ? "in a moment" : "just now";
  const minutes = Math.round(absSeconds / 60);
  if (minutes < 60) return suffix(`${minutes} min`);
  const hours = Math.round(minutes / 60);
  if (hours < 24) return suffix(hours === 1 ? "1 hour" : `${hours} hours`);
  const days = Math.round(hours / 24);
  if (days === 1) return future ? "tomorrow" : "yesterday";
  return suffix(`${days} days`);
}

export function formatDeskTimestamp(
  iso: string | Date | null | undefined,
  timeZone: string = DEFAULT_DISPLAY_TIMEZONE,
  now: Date = new Date(),
): { absolute: string; relative: string; combined: string } | null {
  const absolute = formatAbsoluteTime(iso, timeZone);
  const relative = formatRelativeTime(iso, now);
  if (!absolute || !relative) return null;
  return { absolute, relative, combined: `${absolute} · ${relative}` };
}

export function formatClockTime(
  iso: string | Date | null | undefined,
  timeZone: string = DEFAULT_DISPLAY_TIMEZONE,
): string | null {
  if (iso === null || iso === undefined || iso === "") return null;
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const resolved = resolveTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: resolved,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(date);
  return `${part(parts, "hour")}:${part(parts, "minute")} ${part(parts, "dayPeriod").toUpperCase()} ${timeZoneAbbreviation(resolved, date)}`;
}

export function zonedDateKey(iso: string | Date, timeZone: string = DEFAULT_DISPLAY_TIMEZONE): string {
  const date = iso instanceof Date ? iso : new Date(iso);
  const resolved = resolveTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: resolved,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  return `${part(parts, "year")}-${part(parts, "month")}-${part(parts, "day")}`;
}

export function formatDayLabel(dateKey: string, timeZone: string = DEFAULT_DISPLAY_TIMEZONE): string {
  const resolved = resolveTimeZone(timeZone);
  const noonUtcGuess = new Date(`${dateKey}T12:00:00Z`);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: resolved,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).formatToParts(noonUtcGuess);
  return `${part(parts, "weekday")} ${part(parts, "day")} ${part(parts, "month")}`;
}
