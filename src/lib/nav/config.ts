import { sqlOne } from "@/lib/db";
import type { MenuConfig, NavButton } from "@/lib/nav/types";

export const DEFAULT_MENU: MenuConfig = {
  chartTimeframes: ["M5", "M15", "M30", "H1", "H4", "D1"],
  home: {
    hubs: [
      { id: "signals", label: "Signals", emoji: "new_signal", callback: "hub:sig", enabled: true },
      { id: "market", label: "Market", emoji: "chart_up", callback: "hub:mkt", enabled: true },
      { id: "vip", label: "VIP", emoji: "vip", callback: "hub:vip", enabled: true },
      { id: "me", label: "Me", emoji: "welcome", callback: "hub:me", enabled: true },
    ],
    footer: [
      { id: "academy", label: "Academy", emoji: "analysis", callback: "hub:aca", enabled: true },
      { id: "support", label: "Support", emoji: "support", callback: "hub:sup", enabled: true },
    ],
    cta: {
      new: { label: "See today's setup", callback: "sig:today" },
      free: { label: "Unlock VIP", callback: "vip:plans" },
      vip: { label: "Today's signals", callback: "sig:today" },
      expiring: { label: "Renew VIP", callback: "vip:renew" },
      closed: { label: "Market mood", callback: "mkt:mood" },
      active: { label: "Open active signal", callback: "sig:today" },
    },
  },
};

export async function loadMenuConfig(): Promise<MenuConfig> {
  try {
    const row = await sqlOne<{ value: MenuConfig }>("select value from system_settings where key = 'menu_config'");
    if (!row?.value?.home) return DEFAULT_MENU;
    return {
      chartTimeframes: row.value.chartTimeframes?.length ? row.value.chartTimeframes : DEFAULT_MENU.chartTimeframes,
      home: {
        hubs: row.value.home.hubs ?? DEFAULT_MENU.home.hubs,
        footer: row.value.home.footer ?? DEFAULT_MENU.home.footer,
        cta: { ...DEFAULT_MENU.home.cta, ...(row.value.home.cta ?? {}) },
      },
    };
  } catch {
    return DEFAULT_MENU;
  }
}

export function enabledButtons(buttons: NavButton[]): NavButton[] {
  return buttons.filter((button) => button.enabled !== false);
}

export async function saveMenuConfig(config: MenuConfig): Promise<void> {
  const { sql } = await import("@/lib/db");
  await sql(
    `insert into system_settings (key, value, updated_at) values ('menu_config', $1::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [JSON.stringify(config)],
  );
}
