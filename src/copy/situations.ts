export const HIGHLIGHT_SITUATIONS = new Set([
  "home",
  "menu.main",
  "onboarding.welcome",
  "vip.welcome",
  "payment.success",
  "milestone",
  "streak",
  "signal.tp3_hit",
  "summary.daily",
]);

export const SCREEN_SITUATION: Record<string, string> = {
  home: "home",
  "hub.signals": "hub.signals",
  "hub.market": "hub.market",
  "hub.vip": "hub.vip",
  "hub.me": "hub.me",
  academy: "academy",
  "academy.lesson": "academy.lesson",
  support: "support",
  "signals.today": "signals.today",
  "signals.results": "signals.results",
  "signals.performance": "summary.performance",
  "signals.alerts": "signals.alerts",
  "signals.summary": "summary.daily",
  "signals.detail": "signal.detail",
  "market.price": "market.price",
  "market.charts": "market.charts",
  "market.chart": "market.chart",
  "market.mood": "market.mood",
  "market.calendar": "market.calendar",
  "market.news": "market.news",
  "vip.plans": "vip.plans",
  "vip.renew": "vip.plans",
  "vip.status": "vip.status",
  "vip.benefits": "vip.benefits",
  "me.profile": "me.profile",
  "me.stats": "me.stats",
  "me.referrals": "referral.hub",
  "me.board": "leaderboard.post",
  "me.settings": "me.settings",
  "settings.language": "settings.language",
  "settings.notify": "settings.notify",
  "settings.timezone": "settings.timezone",
  owner: "owner.home",
};

export function situationForScreen(screenId: string): string {
  return SCREEN_SITUATION[screenId] ?? screenId;
}

export function headingSizeFor(situation: string, highlight = false): number {
  if (highlight || HIGHLIGHT_SITUATIONS.has(situation)) return 1;
  return 3;
}

export function isHighlightSituation(situation: string): boolean {
  return HIGHLIGHT_SITUATIONS.has(situation);
}
