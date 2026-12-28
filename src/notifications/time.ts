import { formatDeskTime, looksLikeIsoTimestamp } from "@/lib/time/display";

export function formatIst(value: string | Date | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const formatted = formatDeskTime(value, "Asia/Kolkata");
  return formatted === "time unavailable" ? "—" : formatted;
}

export function looksLikeIso(value: string): boolean {
  return looksLikeIsoTimestamp(value);
}
