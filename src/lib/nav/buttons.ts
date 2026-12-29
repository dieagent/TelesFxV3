import { plainButtonLabel } from "@/lib/nav/button-label";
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
    "nav:back": "back",
    "menu:back": "back",
    "nav:home": "home",
    "menu:home": "home",
    "hub:sig": "new_signal",
    "hub:mkt": "chart_up",
    "hub:vip": "vip",
    "hub:me": "profile",
    "hub:aca": "academy",
    "hub:sup": "support",
    "sig:today": "new_signal",
    "sig:results": "stats",
    "sig:perf": "report",
    "sig:alerts": "alert",
    "alp:new": "alert",
    "sig:sum": "stats",
    "sig:open:": "new_signal",
    "sig:refresh:": "loading",
    "perf:": "report",
    "mkt:price": "gold",
    "mkt:live": "gold",
    "mkt:refresh": "loading",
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
    "op:home": "gold",
    "op:auto:start": "play",
    "op:auto:start:yes": "play",
    "op:auto:pause": "pause",
    "op:auto:pause:yes": "pause",
    "op:stats": "stats",
    "op:stats:": "stats",
    "op:sig": "new_signal",
    "op:sig:new": "new_signal",
    "op:sig:pend": "alert",
    "op:sig:open": "new_signal",
    "op:sig:hist": "report",
    "op:sig:v:": "new_signal",
    "op:sig:L": "chart_up",
    "op:sig:S": "chart_down",
    "op:sig:live": "gold",
    "op:sig:etype": "analysis",
    "op:sig:save": "ok",
    "op:sig:ok:": "ok",
    "op:sig:pub:": "ok",
    "op:sig:no:": "warning",
    "op:sig:ed:": "settings",
    "op:sig:cl:": "warning",
    "op:sig:clyes:": "warning",
    "op:bc": "news",
    "op:bc:": "news",
    "op:bc:go": "alert",
    "op:set": "settings",
    "op:set:": "settings",
    "op:usr": "profile",
    "op:usr:": "profile",
    "op:usr:b:": "warning",
    "op:usr:byes:": "warning",
    "op:log": "report",
    "op:log:": "report",
    "op:log:health": "stats",
  },
  styles: {
    "nav:home": "primary",
    "menu:home": "primary",
    "mem:pay": "success",
    "mem:pay:": "success",
    "vip:plans": "success",
    "vip:renew": "success",
    "op:home": "primary",
    "op:auto:start": "success",
    "op:auto:start:yes": "success",
    "op:auto:pause": "danger",
    "op:auto:pause:yes": "danger",
    "op:sig:save": "success",
    "op:sig:ok:": "success",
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
    const plain = plainButtonLabel(next.text).toLowerCase();
    const navKey = plain === "back" ? "nav:back" : plain === "home" ? "nav:home" : undefined;
    const refresh = /^(refresh|reload|update)( now)?$/.test(plain);
    const configured = refresh ? "loading" : plain === "today" && data === "sig:today" ? "calendar" : lookup(config.icons, navKey ?? data);
    // Selection uses its explicit check icon; known actions otherwise use the semantic map.
    if (navKey || refresh || next.icon_key !== "ok") next.icon_key = configured ?? next.icon_key;
    if (navKey) next.style = lookup(config.styles, navKey);
    if (!next.style && data) next.style = lookup(config.styles, data);
    if (button.url && !next.icon_key) next.icon_key = "website";
    if (button.copy_text && !next.icon_key) next.icon_key = "referral";
    if (!next.icon_key) next.icon_key = "info";
    return next;
  }));
}
