import { sqlOne } from "@/lib/db";
import { NOTIFICATION_COPY_DEFAULTS } from "@/notifications/defaults";

function asRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "string" && item.trim()) out[key] = item;
  }
  return out;
}

export async function loadNotificationCopy(): Promise<Record<string, string>> {
  const merged = { ...NOTIFICATION_COPY_DEFAULTS };
  try {
    const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'notification_copy'");
    Object.assign(merged, asRecord(row?.value));
    const override = await sqlOne<{ body: string | null }>(
      "select body from copy_overrides where locale = 'en' and key = 'settings.notifications'",
    );
    if (override?.body?.trim()) merged.intro = override.body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  } catch {
    // Defaults still apply when the database is unavailable.
  }
  return merged;
}

export function notificationLabel(copy: Record<string, string>, key: string): string {
  return copy[key] ?? NOTIFICATION_COPY_DEFAULTS[key] ?? key;
}
