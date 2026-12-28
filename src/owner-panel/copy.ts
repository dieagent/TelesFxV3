import { sqlOne } from "@/lib/db";
import { OWNER_PANEL_COPY } from "@/owner-panel/defaults";

function asRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "string" && item.trim()) out[key] = item;
  }
  return out;
}

export async function loadOwnerPanelCopy(): Promise<Record<string, string>> {
  const merged = { ...OWNER_PANEL_COPY };
  try {
    const row = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'owner_panel_copy'");
    Object.assign(merged, asRecord(row?.value));
    const overrides = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'ui_labels'");
    const labels = asRecord(overrides?.value);
    if (labels.ownerPanelHome) merged.home_title = labels.ownerPanelHome;
  } catch {
    // Defaults remain available with AI off and with an empty override table.
  }
  return merged;
}

export function t(copy: Record<string, string>, key: string): string {
  return copy[key] ?? OWNER_PANEL_COPY[key] ?? key;
}

export async function loadJsonSetting<T>(key: string, fallback: T): Promise<T> {
  try {
    const row = await sqlOne<{ value: T }>("select value from system_settings where key = $1", [key]);
    return (row?.value ?? fallback) as T;
  } catch {
    return fallback;
  }
}
