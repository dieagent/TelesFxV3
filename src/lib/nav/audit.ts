import { DEFAULT_MENU } from "@/lib/nav/config";
import { PARENT, screenForCallback } from "@/lib/nav/callbacks";

export type MenuWalkItem = {
  screen: string;
  callback: string;
};

export function walkMenuTree(): MenuWalkItem[] {
  const items: MenuWalkItem[] = [
    { screen: "home", callback: "nav:home" },
    ...DEFAULT_MENU.home.hubs.map((hub) => ({ screen: "home", callback: hub.callback })),
    ...DEFAULT_MENU.home.footer.map((hub) => ({ screen: "home", callback: hub.callback })),
    { screen: "home", callback: DEFAULT_MENU.home.cta.free.callback },
    { screen: "hub.signals", callback: "sig:today" },
    { screen: "hub.signals", callback: "sig:results" },
    { screen: "hub.signals", callback: "sig:perf" },
    { screen: "hub.signals", callback: "sig:alerts" },
    { screen: "hub.signals", callback: "sig:sum" },
    { screen: "signals.alerts", callback: "alp:new" },
    { screen: "hub.market", callback: "mkt:price" },
    { screen: "hub.market", callback: "mkt:charts" },
    { screen: "hub.market", callback: "mkt:mood" },
    { screen: "hub.market", callback: "mkt:cal" },
    { screen: "hub.market", callback: "mkt:news" },
    { screen: "hub.vip", callback: "vip:plans" },
    { screen: "hub.vip", callback: "vip:status" },
    { screen: "hub.vip", callback: "vip:renew" },
    { screen: "hub.vip", callback: "vip:benefits" },
    { screen: "hub.me", callback: "me:profile" },
    { screen: "hub.me", callback: "me:stats" },
    { screen: "hub.me", callback: "me:ref" },
    { screen: "hub.me", callback: "me:board" },
    { screen: "hub.me", callback: "me:set" },
    { screen: "me.settings", callback: "set:lang" },
    { screen: "me.settings", callback: "set:notify" },
    { screen: "me.settings", callback: "set:tz" },
    { screen: "market.chart", callback: "cht:ind" },
    { screen: "market.chart", callback: "cht:lvl" },
    { screen: "market.chart", callback: "cht:why" },
    { screen: "signals.performance", callback: "perf:7D" },
    { screen: "academy", callback: "aca:lesson:1" },
    { screen: "home", callback: "own:home" },
  ];
  for (const frame of DEFAULT_MENU.chartTimeframes) {
    items.push({ screen: "market.chart", callback: `cht:tf:${frame}` });
  }
  return items;
}

export function auditMenuTree(): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  for (const item of walkMenuTree()) {
    const key = `${item.screen}:${item.callback}`;
    if (seen.has(key)) issues.push(`duplicate callback ${item.callback}`);
    seen.add(key);
    if (!screenForCallback(item.callback) && !item.callback.startsWith("cht:") && !item.callback.startsWith("perf:") && !item.callback.startsWith("aca:lesson:")) {
      issues.push(`dead callback ${item.callback}`);
    }
  }
  for (const [screen, parent] of Object.entries(PARENT)) {
    if (screen !== "home" && parent === undefined) issues.push(`missing parent ${screen}`);
  }
  return issues;
}
