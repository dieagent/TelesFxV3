import { InlineKeyboard } from "grammy";

export function mainMenu(isOwner: boolean): InlineKeyboard {
  const keyboard = new InlineKeyboard()
    .text("Market", "menu:market").primary()
    .text("Chart", "menu:chart").row()
    .text("Signals", "menu:signals")
    .text("Calendar", "menu:calendar").row()
    .text("News", "menu:news")
    .text("Performance", "menu:performance").row()
    .text("Profile", "menu:profile")
    .text("Board", "menu:board").row()
    .text("Alerts", "menu:alerts")
    .text("Academy", "menu:academy").row()
    .text("Referrals", "menu:referrals")
    .text("Membership", "menu:membership").row()
    .text("Support", "menu:support")
    .text("Language", "menu:language");
  if (isOwner) keyboard.row().text("Owner desk", "menu:owner").danger();
  return keyboard;
}

export function performanceMenu(): InlineKeyboard {
  return new InlineKeyboard()
    .text("24H", "perf:24H")
    .text("7D", "perf:7D")
    .text("30D", "perf:30D")
    .row()
    .text("Back", "nav:back")
    .text("Home", "nav:home");
}

export function backMenu(): InlineKeyboard {
  return new InlineKeyboard().text("Back", "nav:back").text("Home", "nav:home");
}

export function chartMenu(): InlineKeyboard {
  return new InlineKeyboard()
    .text("M5", "cht:tf:M5")
    .text("M15", "cht:tf:M15")
    .text("M30", "cht:tf:M30")
    .row()
    .text("H1", "cht:tf:H1")
    .text("H4", "cht:tf:H4")
    .text("D1", "cht:tf:D1")
    .row()
    .text("Back", "nav:back")
    .text("Home", "nav:home");
}

export function languageMenu(): InlineKeyboard {
  return new InlineKeyboard()
    .text("English", "lang:en")
    .text("العربية", "lang:ar").row()
    .text("हिन्दी", "lang:hi")
    .text("اردو", "lang:ur").row()
    .text("Back", "nav:back")
    .text("Home", "nav:home");
}

export function onboardingKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("I understand the risk", "onboard:accept").success();
}

export function ownerMenu(): InlineKeyboard {
  return new InlineKeyboard()
    .text("Health", "owner:health")
    .text("Refresh data", "owner:refresh").row()
    .text("Kill switch", "owner:kill")
    .text("Members", "owner:members")
    .text("Revenue", "own:revenue").row()
    .text("Pending signals", "owner:pending")
    .text("Publish mode", "owner:mode").row()
    .text("Publication", "owner:publication")
    .text("Signal stats", "owner:stats").row()
    .text("AI toggle", "owner:ai")
    .text("Owner card", "owner:card").row()
    .text("Brief", "owner:brief")
    .text("Cards", "owner:cards").row()
    .text("Business", "owner:business")
    .text("Log group", "owner:log").row()
    .text("Back", "nav:back")
    .text("Home", "nav:home");
}

export function approvalKeyboard(publicId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("Approve", `sig:approve:${publicId}`)
    .text("Reject", `sig:reject:${publicId}`)
    .row()
    .text("Back", "nav:back")
    .text("Home", "nav:home");
}
