import { sqlOne } from "@/lib/db";
import type { CopyButton } from "@/lib/copy/types";

/**
 * Styled desk buttons: every button gets a premium emoji icon (icon_key resolved from the
 * DB emoji_map) and a Bot API style where it helps. Defaults live here and can be overridden
 * by the owner through system_settings.desk_button_style.
 */
export type ButtonStyleConfig = {
  selectedMarker: string;
  icons: Record<string, string>;
  styles: Record<string, NonNullable<CopyButton["style"]>>;
};

export const DEFAULT_BUTTON_STYLE: ButtonStyleConfig = {
  selectedMarker: "",
  icons: {
    "nav:back": "menu",
    "menu:back": "menu",
    "nav:home": "gold",
    "menu:home": "gold",
    "hub:sig": "new_signal",
    "hub:mkt": "chart_up",
    "hub:vip": "vip",
    "hub:me": "welcome",
    "hub:aca": "academy",
    "hub:sup": "support",
    "sig:today": "new_signal",
    "sig:results": "stats",
    "sig:perf": "report",
    "sig:alerts": "alert",
    "sig:sum": "stats",
    "sig:open:": "new_signal",
    "sig:refresh:": "time",
    "perf:": "report",
    "mkt:price": "gold",
    "mkt:live": "gold",
    "mkt:charts": "chart_up",
    "cht:menu": "chart_up",
    "cht:tf:": "chart_up",
    "chart:": "chart_up",
    "cht:ind": "stats",
    "cht:lvl": "analysis",
    "cht:why": "info",
    "mkt:mood": "analysis",
    "mkt:cal": "calendar",
    "mkt:news": "news",
    "vip:plans": "vip",
    "vip:status": "premium",
    "vip:renew": "vip",
    "vip:benefits": "gift",
    "mem:pay": "vip",
    "mem:pay:": "vip",
    "mem:invite": "gift",
    "mem:cancel": "warning",
    "mem:resume": "ok",
    "me:profile": "profile",
    "me:stats": "stats",
    "me:ref": "referral",
    "me:board": "leaderboard",
    "me:set": "settings",
    "ref:payout": "money",
    "set:lang": "language",
    "set:notify": "alert",
    "set:tz": "time",
    "lang:": "language",
    "tz:": "time",
    "notify:": "alert",
    "aca:home": "academy",
    "aca:lesson:": "academy",
    "academy:done": "ok",
    "sup:home": "support",
    "own:": "settings",
  },
  styles: {
    "nav:home": "primary",
    "menu:home": "primary",
    "mem:pay": "success",
    "mem:pay:": "success",
    "vip:plans": "success",
    "vip:renew": "success",
  },
};

export async function loadButtonStyleConfig(): Promise<ButtonStyleConfig> {
  try {
    const row = await sqlOne<{ value: Partial<ButtonStyleConfig> }>("select value from system_settings where key = 'desk_button_style'");
    if (!row?.value) return DEFAULT_BUTTON_STYLE;
    return {
      selectedMarker: row.value.selectedMarker ?? DEFAULT_BUTTON_STYLE.selectedMarker,
      icons: { ...DEFAULT_BUTTON_STYLE.icons, ...(row.value.icons ?? {}) },
      styles: { ...DEFAULT_BUTTON_STYLE.styles, ...(row.value.styles ?? {}) },
    };
  } catch {
    return DEFAULT_BUTTON_STYLE;
  }
}

function lookup<T>(map: Record<string, T>, data: string): T | undefined {
  if (map[data] !== undefined) return map[data];
  let best: { key: string; value: T } | null = null;
  for (const [key, value] of Object.entries(map)) {
    if (key.endsWith(":") && data.startsWith(key) && (!best || key.length > best.key.length)) best = { key, value };
  }
  return best?.value;
}

export function styleButtons(rows: CopyButton[][], config: ButtonStyleConfig): CopyButton[][] {
  return rows.map((row) => row.map((button) => {
    const data = button.callback_data ?? (button.url ? "url" : "");
    const next: CopyButton = { ...button };
    // Old "· H1" selected marker becomes the styled selected state.
    if (/^·\s+/.test(next.text)) {
      next.text = next.text.replace(/^·\s+/, "");
      next.style = next.style ?? "primary";
      next.icon_key = next.icon_key ?? "ok";
    }
    if (!next.icon_key && data) next.icon_key = lookup(config.icons, data);
    if (!next.style && data) next.style = lookup(config.styles, data);
    if (button.url && !next.icon_key) next.icon_key = "vip";
    if (button.copy_text && !next.icon_key) next.icon_key = "referral";
    return next;
  }));
}
