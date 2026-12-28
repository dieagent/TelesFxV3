const ALIASES: Record<string, string> = {
  "nav:home": "menu:home",
  "mkt:live": "menu:market",
  "mkt:refresh": "menu:market",
  "mkt:levels": "menu:market",
  "cht:menu": "menu:chart",
  "sig:list": "menu:signals",
  "perf:home": "menu:performance",
  "cal:today": "menu:calendar",
  "news:latest": "menu:news",
  "vip:home": "menu:membership",
  "ref:home": "menu:referrals",
  "ref:link": "menu:referrals",
  "pro:home": "menu:profile",
  "lb:home": "menu:board",
  "alr:home": "menu:alerts",
  "alr:list": "menu:alerts",
  "aca:home": "menu:academy",
  "set:home": "menu:language",
  "set:lang": "menu:language",
  "set:lang:en": "lang:en",
  "sup:home": "menu:support",
  "legal:risk": "legal:risk",
  "ob:start": "ob:start",
  "ob:accept": "onboard:accept",
  "ob:risk:accept": "onboard:accept",
  "ob:risk:decline": "ob:risk:decline",
  "adm:home": "menu:owner",
  "adm:stats:health": "owner:health",
  "adm:mem:home": "owner:members",
  "adm:card:home": "owner:cards",
  "adm:set:home": "owner:business",
  "adm:ai:home": "owner:ai-status",
};

export function canonicalCallback(data: string): string {
  if (ALIASES[data]) return ALIASES[data];
  if (data.startsWith("cht:tf:")) return `chart:${data.slice(7).toUpperCase()}`;
  if (data.startsWith("cht:")) return `chart:${data.slice(4).toUpperCase()}`;
  return data;
}
