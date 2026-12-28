import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

type Situation = {
  key: string;
  highlight?: boolean;
  emoji: string;
  titles: string[];
  lines: string[];
  placeholders: string[];
};

const LAYOUTS = ["table", "list", "details", "quote", "pull", "mixed"] as const;

const SITUATIONS: Situation[] = [
  sit("home", true, "gold",
    ["TELES FX V3", "Gold desk, open", "Your XAUUSD desk", "Welcome back to the desk", "Gold, one screen", "The desk is ready", "Home, clean levels", "XAUUSD at a glance", "Desk home", "Start from the levels", "Gold desk home", "One chat, the full desk"],
    ["Hey {first_name}. {session} session.", "XAUUSD {price} · {market_status}", "Membership: {membership_status}"],
    ["first_name", "price", "market_status", "membership_status", "session"]),
  sit("menu.main", true, "gold",
    ["TELES FX V3", "Main desk", "Gold desk", "Your desk", "Home levels", "Desk snapshot", "XAUUSD home", "The quiet desk", "Open desk", "Levels first", "Gold home", "Desk is live"],
    ["Hey {first_name}.", "XAUUSD {price} · {market_status}", "Membership: {membership_status}"],
    ["first_name", "price", "market_status", "membership_status"]),
  sit("onboarding.welcome", true, "welcome",
    ["Gold signals, built to be read", "Clean levels. Zero noise.", "The desk is open", "Structure first", "Welcome in", "A quieter Gold desk", "Your XAUUSD desk is ready", "Signals with a stop and a target", "Come in. The chart is live.", "Less chatter. Clearer levels.", "The Gold desk, in one chat", "Start with the risk note"],
    ["Welcome, {first_name}.", "Entry, stop, and target stay on the card.", "Live Gold, signals, VIP and referrals."],
    ["first_name"]),
  sit("onboarding.risk_ack", false, "risk",
    ["Risk note", "Read this once", "Before the desk", "Gold can move against you", "Informational only", "Please read", "Risk first", "No profit promise", "Know the risk", "Desk rules", "Trade only what you can lose", "Signals are research"],
    ["Gold trading can lose money.", "Signals are informational, not advice.", "Tap I understand to continue."],
    []),
  sit("hub.signals", false, "new_signal",
    ["Signals", "Signal hub", "Today and results", "Open the signal desk", "Levels and outcomes", "Signal rooms", "Today, results, performance", "The signal board", "Stored signals only", "Signal hub, one row at a time", "Read a stored signal", "Signals, clean list"],
    ["Today, results, performance and alerts.", "Open a row. Back returns here.", "The desk does not invent a setup."],
    []),
  sit("hub.market", false, "chart_up",
    ["Market", "Gold market", "Price and charts", "Market hub", "Live Gold context", "Session and levels", "Price, mood, calendar", "Market rooms", "XAUUSD market", "Read the session", "Market, one screen", "Quote, chart, news"],
    ["Price, charts, mood, calendar and news.", "Closed markets keep the last real price.", "No invented quotes."],
    []),
  sit("hub.vip", false, "vip",
    ["VIP", "VIP hub", "Plans and status", "Membership", "VIP rooms", "Stars membership", "Plans, renew, benefits", "VIP desk", "Membership in Stars", "VIP, clearly", "Your VIP status", "Plans without invented prices"],
    ["Plans, membership, renew and benefits.", "Prices stay unset until the owner configures them.", "Trading P/L is separate from subscription revenue."],
    []),
  sit("hub.me", false, "welcome",
    ["Me", "Your desk", "Profile hub", "Account", "Me rooms", "Profile and stats", "Referrals and settings", "Your rows", "Member desk", "Me, one screen", "Your stored stats", "Profile, board, settings"],
    ["Profile, stats, referrals, board and settings.", "Numbers come from stored rows only.", "Open a row. Back returns here."],
    []),
  sit("academy", false, "academy",
    ["Academy", "Short lessons", "How a signal is read", "Desk school", "Learn the levels", "Academy hub", "Read before you size", "Lesson list", "How this desk thinks", "Academy, quietly", "Signal literacy", "Start with lesson one"],
    ["Short lessons on how this desk treats a signal.", "A signal is a research record, not an order.", "Win rate uses only decided closed signals."],
    []),
  sit("academy.lesson", false, "academy",
    ["Lesson", "How a signal is read", "Entry, stop, target", "Read the card", "Lesson notes", "Signal literacy", "One lesson", "Desk lesson", "Levels explained", "Ambiguous candles", "Win rate rules", "Mark the lesson done"],
    ["A signal is a research record, not an order.", "If one candle touches both stop and target, the outcome stays ambiguous.", "Win rate uses only decided closed signals."],
    ["lesson_number"]),
  sit("support", false, "support",
    ["Support", "Ticket open", "Tell the desk", "Support desk", "Send the detail", "We read stored tickets", "Support, one chat", "Open ticket", "Payment help lives here", "Describe the issue", "Support note", "Ticket received path"],
    ["Ticket {ticket_id} is open. Send the detail in this chat.", "Stars purchases are handled in Telegram.", "The desk does not invent a refund."],
    ["ticket_id"]),
  sit("signals.today", false, "new_signal",
    ["Signals today", "Active signals", "Open setups", "Today on the desk", "Stored active signals", "Live signal list", "Today, clean table", "What is open", "Active XAUUSD signals", "Today board", "Open signal rows", "No invented setups"],
    ["{signal_count} stored active signals.", "Open a row for entry, stop and targets.", "Empty means nothing passed the gate."],
    ["signal_count"]),
  sit("signals.results", false, "stats",
    ["Results", "Closed signals", "Stored outcomes", "Result board", "Decided closes", "Recent results", "Outcome list", "Closed XAUUSD signals", "Results, stored only", "Win and loss rows", "Result desk", "No invented pips"],
    ["Closed signals use stored candles.", "Ambiguous prints stay under review.", "Pips appear only when stored."],
    []),
  sit("signals.alerts", false, "alert",
    ["Alerts", "Price alerts", "Your levels", "Alert list", "Stored alerts", "Watch levels", "Alert desk", "Above or below", "Your stored alerts", "Alert board", "No guessed prices", "Alerts, compact"],
    ["The desk stores the level you type.", "Send /alert above 3600 to add one.", "Triggered alerts stay in history."],
    []),
  sit("signals.empty", false, "eyes",
    ["No active signal", "Quiet signal desk", "Nothing open", "No stored setup", "Signals empty", "The board is clear", "No active row", "Waiting on the gate", "Empty today", "No signal invented", "Desk is quiet", "Nothing to open"],
    ["No active signal is stored right now.", "The desk does not invent a setup.", "When a setup passes the gate, it appears here."],
    []),
  sit("signal.detail", false, "new_signal",
    ["Signal detail", "Stored signal", "Levels on this card", "Signal {signal_id}", "Read this setup", "Entry, stop, targets", "Signal card", "Detail, compact", "Open signal", "Setup notes", "Risk plan", "Invalidation"],
    ["XAUUSD · {direction}", "Entry {entry} · stop {sl} · TP1 {tp1}", "Status: {signal_status}"],
    ["signal_id", "direction", "entry", "sl", "tp1", "signal_status"]),
  sit("signal.new", false, "new_signal",
    ["New XAUUSD signal", "Setup is live", "Levels posted", "New signal card", "Entry zone is set", "Signal opened", "Fresh setup", "XAUUSD signal", "Read the levels", "New desk signal", "Setup stored", "Signal published"],
    ["XAUUSD · {direction}", "Entry {entry_low} – {entry_high}", "SL {sl} · TP1 {tp1} · TP2 {tp2} · TP3 {tp3}"],
    ["direction", "entry_low", "entry_high", "sl", "tp1", "tp2", "tp3", "signal_id"]),
  sit("signal.update", false, "new_signal",
    ["Signal update", "Setup moved", "Status changed", "Signal note", "Update stored", "Levels update", "Signal #{signal_id}", "Desk update", "Status: {status}", "Signal refresh", "Update, compact", "Stored status"],
    ["Signal #{signal_id} · {status}", "Entry {entry}", "Updated {updated_at}"],
    ["signal_id", "status", "entry", "updated_at"]),
  sit("signal.tp1_hit", false, "tp",
    ["TP1 is in", "Target tagged", "That level paid", "TP1 landed", "The first target printed", "Booked. TP1 hit.", "Level reached", "TP1, clean", "The move got there", "First target, done", "TP1 confirmed", "That target is closed"],
    ["Signal #{signal_id} · {direction}", "TP1 {tp1} · move {pips_moved} pips", "Next: TP2 {tp2} · TP3 {tp3}"],
    ["signal_id", "direction", "tp1", "tp2", "tp3", "pips_moved", "hit_at"]),
  sit("signal.tp2_hit", false, "tp",
    ["TP2 is in", "Second target tagged", "TP2 landed", "The second level paid", "TP2 confirmed", "Booked. TP2 hit.", "Second target, done", "TP2, clean", "The move reached TP2", "Level two closed", "TP2 printed", "That second target is in"],
    ["Signal #{signal_id} · {direction}", "TP2 {tp2} · move {pips_moved} pips", "Next: TP3 {tp3}"],
    ["signal_id", "direction", "tp2", "tp3", "pips_moved", "hit_at"]),
  sit("signal.tp3_hit", true, "tp_big",
    ["TP3 is in", "Full target run", "TP3 landed", "The last target paid", "TP3 confirmed", "Booked. TP3 hit.", "All targets done", "TP3, clean", "The move completed", "Final target closed", "TP3 printed", "That last target is in"],
    ["Signal #{signal_id} · {direction}", "TP3 {tp3} · move {pips_moved} pips", "Closed from stored candles."],
    ["signal_id", "direction", "tp3", "pips_moved", "hit_at"]),
  sit("signal.sl_hit", false, "sl",
    ["Stop hit", "SL printed", "Stop reached", "The stop closed it", "SL recorded", "Stopped out", "Stop level tagged", "SL, stored", "The idea invalidated", "Stop confirmed", "SL hit", "Closed at the stop"],
    ["Signal #{signal_id} · {direction}", "Stop {sl} · move {pips_moved} pips", "Outcome recorded from stored candles."],
    ["signal_id", "direction", "sl", "pips_moved", "hit_at"]),
  sit("signal.breakeven", false, "breakeven",
    ["Breakeven", "Stop moved to entry", "Risk off the table", "Breakeven set", "Stop is at entry", "BE recorded", "Protected at entry", "Breakeven, stored", "Stop parked at entry", "BE confirmed", "Entry is the stop", "Breakeven update"],
    ["Signal #{signal_id}", "Stop moved to entry {entry}", "Updated {updated_at}"],
    ["signal_id", "entry", "updated_at"]),
  sit("signal.closed", false, "ok",
    ["Signal closed", "Setup closed", "Closed from candles", "Signal complete", "Closed, stored", "The signal is done", "Close recorded", "Closed XAUUSD signal", "Outcome stored", "Signal finished", "Closed cleanly", "Desk close"],
    ["Signal #{signal_id} · {status}", "Entry {entry} · close {close_price}", "Pips {pips_moved}"],
    ["signal_id", "status", "entry", "close_price", "pips_moved"]),
  sit("summary.daily", true, "stats",
    ["Daily signal summary", "Today on Gold", "Daily desk recap", "Signals today, stored", "Daily summary", "The day's closes", "Today's signal sheet", "Daily XAUUSD recap", "Summary, today", "Desk day close", "Today's results", "Daily signal sheet"],
    ["Signals {signal_count} · wins {wins} · losses {losses}", "Win rate {win_rate}", "Times shown in IST"],
    ["signal_count", "wins", "losses", "win_rate", "summary_date"]),
  sit("summary.weekly", false, "report",
    ["Weekly signal summary", "This week on Gold", "Weekly desk recap", "Week of stored closes", "Weekly summary", "The week's results", "Weekly signal sheet", "XAUUSD week", "Summary, this week", "Desk week close", "Week results", "Weekly recap"],
    ["Signals {signal_count} · wins {wins} · losses {losses}", "Win rate {win_rate}", "Week {week_label}"],
    ["signal_count", "wins", "losses", "win_rate", "week_label"]),
  sit("summary.performance", false, "stats",
    ["Performance", "Verified stats", "Closed-signal stats", "Performance sheet", "Win rate, stored", "Desk performance", "Results summary", "Performance, compact", "Decided closes", "Stats from storage", "Performance board", "How the desk counts"],
    ["Decided {decided} · wins {wins} · losses {losses}", "Win rate {win_rate}", "Only decided closed signals count."],
    ["decided", "wins", "losses", "win_rate", "period_label"]),
  sit("summary.intro", false, "stats",
    ["Summary", "Desk summary", "Stored recap", "Summary note", "Results intro", "Summary, compact", "The recap", "Desk numbers", "Summary first", "Read the recap", "Summary sheet", "Stored summary"],
    ["Summary uses stored desk rows only.", "Win rate waits for decided closes.", "No invented profit."],
    []),
  sit("milestone", true, "milestone",
    ["Milestone", "Desk milestone", "A stored milestone", "Milestone recorded", "The desk marked this", "Milestone, clean", "A counted milestone", "Milestone hit", "Recorded milestone", "Milestone note", "Desk mark", "Milestone stored"],
    ["{milestone_label}", "Counted from stored results only.", "Past results do not predict the next signal."],
    ["milestone_label"]),
  sit("streak", true, "streak",
    ["Streak", "Win streak", "Stored streak", "Streak recorded", "The run so far", "Streak, decided only", "Current streak", "Streak note", "A stored run", "Streak board", "Desk streak", "Streak from closes"],
    ["Streak {streak_count}", "Uses decided signals only.", "A loss resets the count."],
    ["streak_count"]),
  sit("market.price", false, "gold",
    ["Live price", "XAUUSD quote", "Gold price", "Market price", "The latest quote", "Price card", "Mid, bid, ask", "Quote, stored", "Live Gold", "Price desk", "XAUUSD mid", "Quote now"],
    ["Mid {price}", "Session {session}", "Updated {updated_at}"],
    ["price", "bid", "ask", "session", "updated_at", "market_status"]),
  sit("market.close", false, "time",
    ["Market closed", "Gold is shut", "Session closed", "Weekend or break", "Market close", "Last price kept", "Closed session", "Gold pause", "Market is closed", "Session rest", "Closed, last quote", "Desk closed note"],
    ["The session is closed.", "Last real price {price}", "The desk keeps the last stored quote."],
    ["price"]),
  sit("market.closed", false, "time",
    ["Market closed", "Gold is shut", "No live session", "Closed market", "Last price only", "Session closed", "Weekend Gold", "Daily break", "Market rest", "Closed, compact", "Quote paused", "Closed desk"],
    ["Market closed. Last price {price}.", "No new candle is invented.", "Screens reopen with the next real quote."],
    ["price"]),
  sit("market.open", false, "session_open",
    ["Market open", "Session is open", "Gold is live", "Session open", "Market open note", "The session started", "Gold open", "Live session", "Open, compact", "Session running", "Market is open", "Open desk"],
    ["The session is open.", "XAUUSD {price}", "Session {session}"],
    ["price", "session"]),
  sit("market.charts", false, "chart_up",
    ["Charts", "Pick a timeframe", "Chart menu", "Candle charts", "Timeframes", "Chart desk", "Open a chart", "M5 to D1", "Chart rooms", "Charts, compact", "Choose a frame", "Chart list"],
    ["Pick a timeframe. The chart opens with its own tools.", "Charts use stored candles.", "No invented bars."],
    []),
  sit("market.chart", false, "chart_up",
    ["Chart", "Timeframe view", "Candle view", "Chart notes", "Structure on this frame", "Chart desk", "This chart", "Levels on the chart", "Chart, compact", "Read the swings", "Chart context", "Stored candles"],
    ["Timeframe {timeframe}", "Bias {bias}", "Support {support} · resistance {resistance}"],
    ["timeframe", "bias", "support", "resistance"]),
  sit("market.mood", false, "analysis",
    ["Market mood", "Session mood", "Bias and volatility", "Mood card", "Gold mood", "Structure bias", "Mood, compact", "Desk mood", "Bias board", "Volatility note", "Mood from candles", "Market tone"],
    ["Session {session} · {market_status}", "Bias {bias} · volatility {volatility}", "Support {support} · resistance {resistance}"],
    ["session", "market_status", "bias", "volatility", "support", "resistance"]),
  sit("market.calendar", false, "calendar",
    ["Calendar", "This week", "High-impact events", "Calendar desk", "Event list", "Week calendar", "Calendar, compact", "Stored events", "This week's events", "Calendar board", "Event times in IST", "No invented events"],
    ["Range {range_label}", "Times shown in IST.", "Empty means the feed listed nothing."],
    ["range_label"]),
  sit("market.news", false, "news",
    ["News", "Market news", "Headlines", "News desk", "Latest headlines", "Gold news", "News, compact", "Headline list", "Stored headlines", "News board", "Context only", "News note"],
    ["Headlines are context.", "A signal still needs stored candles.", "Sources: {news_sources}"],
    ["news_sources"]),
  sit("vip.plans", false, "vip",
    ["VIP plans", "Membership plans", "Plans in Stars", "VIP rate card", "Choose a plan", "Plans, compact", "VIP desk", "Stored plans", "Membership prices", "Plan list", "VIP plans, clear", "Stars plans"],
    ["Status: {membership_status}", "{plan_rows}", "Prices stay unset until the owner configures them."],
    ["membership_status", "plan_rows", "plan_name", "stars_price", "plan_days"]),
  sit("vip.status", false, "premium",
    ["VIP status", "Your membership", "Status card", "VIP now", "Membership status", "VIP, compact", "Access status", "Your VIP", "Status desk", "Membership now", "VIP state", "Access note"],
    ["Status: {membership_status}", "Expiry {expires_at}", "Auto-renew {auto_renew}"],
    ["membership_status", "expires_at", "auto_renew"]),
  sit("vip.benefits", false, "gift",
    ["VIP benefits", "What VIP includes", "Benefits", "VIP perks", "Membership benefits", "VIP, clearly", "Included with VIP", "Benefit list", "VIP notes", "What VIP does", "Benefits, compact", "VIP access"],
    ["Signal channel access while membership is active.", "The same desk screens, with VIP status on Home.", "VIP does not change a signal outcome."],
    []),
  sit("vip.welcome", true, "vip",
    ["VIP is active", "Welcome to VIP", "VIP unlocked", "Membership is live", "VIP welcome", "You are in VIP", "VIP, confirmed", "Access granted", "VIP desk open", "Welcome, VIP", "VIP started", "Membership confirmed"],
    ["VIP is active.", "Expiry {expires_at}", "Open the VIP channel invite from the VIP hub."],
    ["expires_at"]),
  sit("vip.checkout", false, "money",
    ["Checkout", "Stars invoice", "Pay with Stars", "VIP checkout", "Invoice ready", "Complete payment", "Checkout, compact", "Stars payment", "Invoice sent", "Pay in Telegram", "Checkout note", "Confirm Stars"],
    ["Plan {plan_name}", "{stars_price} Stars", "Complete payment in Telegram Stars."],
    ["plan_name", "stars_price"]),
  sit("vip.expiring", false, "time",
    ["VIP ending soon", "Membership ending", "VIP expiry near", "Renew soon", "VIP ends soon", "Expiry note", "Membership window", "VIP reminder", "Ends {expires_at}", "Renew VIP", "Expiry, compact", "VIP ending"],
    ["VIP ends on {expires_at}.", "Renew from the VIP hub.", "Access follows the stored expiry."],
    ["expires_at"]),
  sit("vip.expired", false, "lock",
    ["VIP ended", "Membership ended", "VIP expired", "Access closed", "VIP is off", "Expiry reached", "Membership closed", "VIP ended note", "Access ended", "VIP expired, compact", "Renew to return", "VIP closed"],
    ["VIP access has ended.", "Renew from the VIP hub.", "Free desk screens stay open."],
    []),
  sit("payment.success", true, "success",
    ["Payment verified", "Stars received", "Payment recorded", "VIP payment in", "Payment success", "Membership paid", "Payment confirmed", "Stars payment ok", "Paid, stored", "Payment complete", "VIP paid", "Success, compact"],
    ["Membership is active.", "Payment id {payment_id}", "VIP invite {invite_link}"],
    ["payment_id", "invite_link"]),
  sit("payment.fail", false, "fail",
    ["Payment failed", "Checkout did not finish", "Stars payment failed", "Payment not recorded", "Try checkout again", "Payment fail", "Invoice failed", "Payment incomplete", "Checkout error", "Payment did not land", "Fail, compact", "Payment retry"],
    ["The payment was not recorded.", "No membership change was made.", "Open VIP plans and try again."],
    []),
  sit("payment.refund", false, "money",
    ["Refund recorded", "Payment refunded", "Refund done", "VIP closed after refund", "Refund note", "Refund, stored", "Refund complete", "Payment reversed", "Refund desk", "Refund confirmed", "Refund, compact", "Access closed"],
    ["Refund recorded.", "VIP access from that payment is closed.", "Commission rows reverse with the stored refund."],
    []),
  sit("referral.hub", false, "referral",
    ["Referrals", "Invite and earn", "Referral hub", "Your invite link", "Referral desk", "Joins and rewards", "Referrals, compact", "Share the desk", "Referral stats", "Your code", "Referral board", "Rewards, stored"],
    ["Invited {referral_count} · qualified {qualified_count}", "Link {referral_link}", "Available {commission_available} Stars"],
    ["referral_count", "qualified_count", "commission_available", "referral_link", "commission_rule"]),
  sit("referral.earned", false, "reward",
    ["Commission recorded", "Referral earned", "Reward stored", "Commission in", "Referral reward", "Earned, stored", "Commission note", "Reward recorded", "Referral commission", "Earned Stars", "Reward, compact", "Commission added"],
    ["A referral commission was recorded.", "Amount {commission_amount} Stars", "Hold rules follow the stored commission rule."],
    ["commission_amount"]),
  sit("referral.payout", false, "profit",
    ["Payout update", "Payout status", "Payout recorded", "Payout desk", "Payout note", "Payout, stored", "Payout changed", "Payout confirmed", "Payout board", "Payout compact", "Payout request", "Payout result"],
    ["Payout status updated.", "Amount {payout_amount} Stars", "Status {payout_status}"],
    ["payout_amount", "payout_status"]),
  sit("leaderboard.post", false, "leaderboard",
    ["Leaderboard", "Referral board", "Ranks", "Board, stored", "Leaderboard desk", "Top invites", "Board, compact", "Rank list", "Stored ranks", "Leaderboard note", "Empty boards stay empty", "Board"],
    ["Ranks use stored results only.", "Decided closes {decided}", "Empty boards stay empty."],
    ["decided"]),
  sit("me.profile", false, "profile",
    ["Profile", "Your profile", "Member card", "Profile desk", "Account card", "Profile, compact", "Your name", "Profile note", "Member profile", "Profile board", "Stored profile", "You on the desk"],
    ["{first_name}", "Referrals and lessons come from stored rows only.", "Open My stats for decided closes."],
    ["first_name"]),
  sit("me.stats", false, "stats",
    ["My stats", "Your stats", "Viewed signals", "Stats card", "Personal stats", "Stats, compact", "Your win rate", "Stats desk", "Stored stats", "Your streak", "Stats note", "Member stats"],
    ["Signals viewed {viewed_count}", "Win rate {win_rate}", "Streak {streak_count}"],
    ["viewed_count", "win_rate", "streak_count", "referral_earnings"]),
  sit("me.settings", false, "settings",
    ["Settings", "Desk settings", "Language and time", "Settings hub", "Your settings", "Settings, compact", "Notify and timezone", "Settings desk", "Preferences", "Settings note", "Tune the desk", "Settings list"],
    ["Language, notifications and timezone.", "Times default to IST.", "Open a row to change one setting."],
    []),
  sit("settings.language", false, "language",
    ["Language", "Choose language", "Desk language", "Language setting", "Language, compact", "Pick a language", "Language desk", "Current language", "Language note", "Language list", "Change language", "Language board"],
    ["Current: {language_name}", "Choose your language.", "Missing translations fall back to English."],
    ["language_name"]),
  sit("settings.notify", false, "alert",
    ["Notifications", "Notify settings", "Alert switches", "Notifications, compact", "What the desk sends", "Notify desk", "Signal alerts", "Notify note", "Notification list", "Quiet or on", "Notify board", "Desk notices"],
    ["New signal, TP or SL, market open, and VIP expiry can each be switched.", "Choices stay on your stored profile.", "The desk does not send invented alerts."],
    []),
  sit("settings.timezone", false, "time",
    ["Timezone", "Desk timezone", "Clock setting", "Timezone, compact", "IST default", "Timezone desk", "Your clock", "Timezone note", "Pick a zone", "Timezone board", "Times on the desk", "Clock"],
    ["Current: {timezone}", "Signal and quote times follow this zone.", "Default is IST."],
    ["timezone"]),
  sit("owner.home", false, "settings",
    ["Owner panel", "Owner desk", "Owner home", "Desk controls", "Owner, compact", "Owner tools", "Owner note", "Owner board", "Panel", "Owner hub", "Controls", "Owner"],
    ["Send /panel for stats, signals, broadcast, cards, menu, emoji, copy and prices.", "Publication stays off until you enable it.", "Owner actions write to the log."],
    []),
  sit("owner.log", false, "report",
    ["Owner log", "Desk log", "Log event", "Owner event", "Log, compact", "Stored event", "Log note", "Owner notice", "Log line", "Desk event", "Log board", "Owner record"],
    ["{log_category}", "{log_body}", "Times shown in IST."],
    ["log_category", "log_body", "logged_at"]),
  sit("error.generic", false, "error",
    ["Could not finish", "Desk error", "Try again", "Temporary problem", "Error, compact", "Action failed", "Desk pause", "Error note", "Could not load", "Try Home", "Error board", "Nothing invented"],
    ["The desk could not finish that action.", "Nothing was invented.", "Try Home and open it again."],
    []),
  sit("error.empty", false, "eyes",
    ["Nothing stored", "Empty screen", "No rows", "Empty, compact", "Nothing to show", "Empty desk", "No stored rows", "Empty note", "Blank board", "Empty list", "Nothing yet", "Empty"],
    ["No stored rows for this screen.", "The desk does not invent data.", "Open Home and try another room."],
    []),
  sit("menu.unknown_command", false, "warning",
    ["Unknown command", "Not on the desk", "Try the menu", "Unknown, compact", "Command missing", "Use the hubs", "Unknown note", "Open Home", "Command board", "Not a desk command", "Try /menu", "Unknown"],
    ["That command is not on the desk.", "Open Home or send /menu.", "Buttons stay the main path."],
    []),
  sit("cooldown", false, "time",
    ["Slow down", "One moment", "Cooldown", "Wait a beat", "Cooldown, compact", "Too fast", "Pause", "Cooldown note", "Try again shortly", "Desk cooldown", "Wait", "Slow tap"],
    ["Try again in a moment.", "The desk ignores button spam.", "Your last screen stays as it was."],
    []),
  sit("news.alert", false, "news",
    ["News alert", "Headline", "News note", "Alert headline", "News, compact", "Market headline", "News ping", "Headline desk", "News board", "Context headline", "News flash", "Headline note"],
    ["{news_title}", "Headlines are context, not a signal.", "Source {news_source}"],
    ["news_title", "news_source"]),
  sit("reengage", false, "welcome",
    ["The desk is here", "Come back to the levels", "Gold desk, still open", "Reengage", "Still here", "Desk reminder", "Levels waiting", "Reengage, compact", "Open Home", "The chart is ready", "Desk ping", "Return"],
    ["The desk is still here when you want the levels.", "Open Home for price, signals and VIP.", "No invented setup while you were away."],
    []),
];

function sit(key: string, highlight: boolean, emoji: string, titles: string[], lines: string[], placeholders: string[]): Situation {
  return { key, highlight, emoji, titles, lines, placeholders };
}

const SCREEN_HEADING: Record<string, string> = {
  home: "",
  "menu.main": "",
  "onboarding.welcome": "",
  "onboarding.risk_ack": "Risk note",
  "hub.signals": "Signals",
  "hub.market": "Market",
  "hub.vip": "VIP",
  "hub.me": "Me",
  academy: "Academy",
  "academy.lesson": "Lesson",
  support: "Support",
  "signals.today": "Signals today",
  "signals.results": "Results",
  "signals.alerts": "Price alerts",
  "signals.empty": "No active signal",
  "signal.detail": "Signal detail",
  "signal.new": "New XAUUSD signal",
  "signal.update": "Signal update",
  "signal.tp1_hit": "TP1 hit",
  "signal.tp2_hit": "TP2 hit",
  "signal.tp3_hit": "TP3 hit",
  "signal.sl_hit": "Stop hit",
  "signal.breakeven": "Breakeven",
  "signal.closed": "Signal closed",
  "summary.daily": "Daily signal summary",
  "summary.weekly": "Weekly signal summary",
  "summary.performance": "Performance",
  "summary.intro": "Summary",
  milestone: "Milestone",
  streak: "Streak",
  "market.price": "Live price",
  "market.close": "Market closed",
  "market.closed": "Market closed",
  "market.open": "Market open",
  "market.charts": "Charts",
  "market.chart": "Chart",
  "market.mood": "Market mood",
  "market.calendar": "Calendar",
  "market.news": "News",
  "vip.plans": "VIP plans",
  "vip.status": "VIP status",
  "vip.benefits": "VIP benefits",
  "vip.welcome": "VIP welcome",
  "vip.checkout": "VIP checkout",
  "vip.expiring": "VIP ending soon",
  "vip.expired": "VIP ended",
  "payment.success": "Payment verified",
  "payment.fail": "Payment failed",
  "payment.refund": "Refund recorded",
  "referral.hub": "Referrals",
  "referral.earned": "Commission recorded",
  "referral.payout": "Payout update",
  "leaderboard.post": "Leaderboard",
  "me.profile": "Profile",
  "me.stats": "My stats",
  "me.settings": "Settings",
  "settings.language": "Language",
  "settings.notify": "Notifications",
  "settings.timezone": "Timezone",
  "owner.home": "Owner panel",
  "owner.log": "Owner log",
  "error.generic": "Desk error",
  "error.empty": "Nothing stored",
  "menu.unknown_command": "Unknown command",
  cooldown: "Cooldown",
  "news.alert": "News alert",
  reengage: "Desk reminder",
};

const HOME_WELCOME = [
  "Welcome, {first_name}.",
  "Good to see you, {first_name}.",
  "{first_name}, the Gold desk is open.",
  "Hello {first_name}. Here is your desk.",
  "Welcome back, {first_name}.",
  "{first_name}, live Gold is on this screen.",
  "Hi {first_name}. Price, signal, and VIP are below.",
  "Welcome in, {first_name}.",
  "{first_name}, this is your XAUUSD desk.",
  "Hello {first_name}. The latest stored quote is below.",
  "Welcome, {first_name}. Signals stay on the card.",
  "{first_name}, open a hub when you are ready.",
];

function deskHomeBody(index: number): string {
  const welcome = HOME_WELCOME[index % HOME_WELCOME.length];
  const footer = `<footer>TELES FX V3 · trading intelligence · times in IST</footer>`;
  const details = `<details><summary>How signals work</summary><p>A signal is a research record with entry, stop, and targets. It is not an order. Win rate uses only decided closed signals.</p></details><details><summary>Risk note</summary><p>Signals are informational, not financial advice. Gold can move against you.</p></details>`;
  const gets = `<p><b>What you get</b></p><ul><li>{e:gold} Live XAUUSD price, session, and bias</li><li>{e:new_signal} Signals with entry, stop, and targets</li><li>{e:vip} VIP membership in Telegram Stars</li><li>{e:referral} Referrals and stored rewards</li></ul>`;
  const snapshotTable = `<table bordered compact><tr><th>Live Gold</th><th>Now</th></tr><tr><td>XAUUSD</td><td>{price}</td></tr><tr><td>Updated</td><td>{price_time}</td></tr><tr><td>Session</td><td>{session}</td></tr><tr><td>Bias</td><td>{bias}</td></tr><tr><td>Market</td><td>{market_status}</td></tr></table>`;
  const snapshotList = `<ul><li>{e:gold} XAUUSD {price}</li><li>{e:time} Updated {price_time}</li><li>{e:session_open} {session} session</li><li>{e:analysis} Bias {bias}</li><li>{e:chart_up} {market_status}</li></ul>`;
  const signal = `<p><b>Signal</b><br>{signal_line}</p>`;
  const vip = `<p><b>VIP</b><br>{membership_status}. {vip_cta}</p>`;
  const layout = index % 4;
  if (layout === 0) {
    return `<p>{e:welcome} ${welcome}</p>${snapshotTable}${signal}${vip}${gets}${details}${footer}`;
  }
  if (layout === 1) {
    return `<p>{e:welcome} ${welcome}</p>${snapshotList}${vip}${signal}${gets}${details}${footer}`;
  }
  if (layout === 2) {
    return `<p>{e:welcome} ${welcome}</p><blockquote><b>XAUUSD {price}</b><br>Updated {price_time}<br>{session} session · bias {bias}<br>{market_status}</blockquote>${signal}${vip}${gets}${details}${footer}`;
  }
  return `<p>{e:welcome} ${welcome}</p>${snapshotTable}${gets}${signal}${vip}${details}${footer}`;
}

function layoutBody(situation: Situation, index: number): string {
  if (situation.key === "home" || situation.key === "menu.main" || situation.key === "onboarding.welcome") {
    return deskHomeBody(index);
  }
  const title = SCREEN_HEADING[situation.key] ?? situation.titles[0];
  const size = situation.highlight ? 1 : 3;
  const layout = LAYOUTS[index % LAYOUTS.length];
  const emoji = `{e:${situation.emoji}}`;
  const alt = index % 2 === 0 ? `{e:gold}` : `{e:${situation.emoji}}`;
  const heading = title ? `<h${size}>${emoji} ${title}</h${size}>` : "";
  const line = situation.lines[index % situation.lines.length];
  const second = situation.lines[(index + 1) % situation.lines.length];
  const third = situation.lines[(index + 2) % situation.lines.length];
  const footer = `<footer>TELES FX V3 · trading intelligence · times in IST</footer>`;
  const risk = `<details><summary>Risk note</summary><p>Signals are informational, not financial advice. Gold can move against you.</p></details>`;

  if (layout === "table") {
    return `${heading}<p>${line}</p><table bordered compact><tr><th>Field</th><th>Value</th></tr><tr><td>Desk</td><td>${second}</td></tr><tr><td>Note</td><td>${third}</td></tr></table>${risk}${footer}`;
  }
  if (layout === "list") {
    return `${heading}<p>${line}</p><ul><li>${alt} ${second}</li><li>{e:ok} ${third}</li><li>{e:shield} Stored rows only</li></ul>${risk}${footer}`;
  }
  if (layout === "details") {
    return `${heading}<p>${line}</p><blockquote>${second}</blockquote><details><summary>More on this screen</summary><p>${third}</p><p>Open a button. Back and Home stay last.</p></details>${footer}`;
  }
  if (layout === "quote") {
    return `${heading}<blockquote>${line}<br>${second}</blockquote><p>${third}</p>${risk}${footer}`;
  }
  if (layout === "pull") {
    return `${heading}<p>${line}</p><aside>${second}<cite>TELES FX V3</cite></aside><p>${third}</p><hr/>${risk}${footer}`;
  }
  return `${heading}<p>${line}</p><table bordered striped compact><tr><th>Item</th><th>Detail</th></tr><tr><td>Now</td><td>${second}</td></tr></table><details><summary>Desk note</summary><p>${third}</p></details>${footer}`;
}

function sqlEscape(value: string): string {
  return value.replace(/'/g, "''");
}

const rows: Array<{ situation: string; variant_id: string; body: string }> = [];
for (const situation of SITUATIONS) {
  for (let i = 0; i < 12; i += 1) {
    rows.push({
      situation: situation.key,
      variant_id: `r${String(i + 1).padStart(2, "0")}`,
      body: layoutBody(situation, i),
    });
  }
}

const root = process.cwd();
mkdirSync(path.join(root, "content/copy"), { recursive: true });
writeFileSync(path.join(root, "content/copy/variants.en.json"), JSON.stringify({ generated_at: "seed", seed: "rich-home-2", count: rows.length, variants: rows }, null, 2));

writeFileSync(
  path.join(root, "supabase/migrations/20261229007000_rich_copy_variants_1.sql"),
  `-- Disable the earlier thin copy variants. The rich-block library is seeded from
-- content/copy/variants.en.json by ensureCopyVariantsSeeded so local tests stay fast
-- and production still stores owner-editable rows in copy_variants.

update copy_variants
   set enabled = false,
       updated_at = now()
 where variant_id !~ '^r[0-9]+$';
`,
);

// Extra emoji keys are mapped from the imported library in 20261229007300_emoji_map_extra_keys.sql.

console.log(`generated ${rows.length} variants across ${SITUATIONS.length} situations`);
