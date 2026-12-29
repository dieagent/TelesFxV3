const DEFAULT_ZONE = "Asia/Kolkata";

export function deskTimeZone(override?: string | null): string {
  const zone = override?.trim() || DEFAULT_ZONE;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone }).format(new Date());
    return zone;
  } catch {
    return DEFAULT_ZONE;
  }
}

export function formatDeskTime(value: string | Date | null | undefined, timeZone = DEFAULT_ZONE): string {
  if (!value) return "time unavailable";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "time unavailable";
  const zone = deskTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(date);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const label = zone === "Asia/Kolkata" ? "IST" : zone;
  return `${pick("day")} ${pick("month")}, ${pick("hour")}:${pick("minute")} ${pick("dayPeriod").toUpperCase()} ${label}`;
}

export function formatDeskDay(value: string | Date, timeZone = DEFAULT_ZONE): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "date unavailable";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: deskTimeZone(timeZone),
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date);
}

export function relativeAge(value: string | Date | null | undefined, now = Date.now()): string {
  if (!value) return "update time unavailable";
  const then = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(then)) return "update time unavailable";
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 45) return "Updated just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `Updated ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `Updated ${hours} h ago`;
  const days = Math.round(hours / 24);
  return `Updated ${days} d ago`;
}

export function looksLikeIsoTimestamp(text: string): boolean {
  return /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text);
}

/** Beginning of the current IST calendar day, independent of the server timezone. */
export function startOfIstDay(now=new Date()): string {
  const shifted=new Date(now.getTime()+330*60_000);
  return new Date(Date.UTC(shifted.getUTCFullYear(),shifted.getUTCMonth(),shifted.getUTCDate())-330*60_000).toISOString();
}
