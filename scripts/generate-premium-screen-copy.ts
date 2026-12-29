import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type VariantFile = {
  generated_at: string;
  count: number;
  variants: Array<{ situation: string; variant_id: string; body: string }>;
};

type Spec = {
  key: string;
  highlight?: boolean;
  emoji: string;
  titles: string[];
  intros: string[];
  tips: string[];
  table: string;
  details: Array<{ summary: string; body: string }>;
};

const LIVE_TABLE = `<table bordered compact><tr><th>{e:gold} Field</th><th>{e:stats} Value</th></tr><tr><td>{e:gold} Price</td><td>{price}</td></tr><tr><td>{e:up} Change</td><td>{change} ({change_pct})</td></tr><tr><td>{e:chart_up} Day high</td><td>{day_high}</td></tr><tr><td>{e:chart_down} Day low</td><td>{day_low}</td></tr><tr><td>{e:session} Session</td><td>{session}</td></tr><tr><td>{e:analysis} Bias</td><td>{tf_bias}</td></tr></table>`;

const STATS_TABLE = `<table bordered compact><tr><th>{e:stats} Field</th><th>{e:report} Value</th></tr><tr><td>{e:new_signal} Active</td><td>{signal_count}</td></tr><tr><td>{e:ok} Wins</td><td>{wins}</td></tr><tr><td>{e:sl} Losses</td><td>{losses}</td></tr><tr><td>{e:stats} Win rate</td><td>{win_rate}</td></tr><tr><td>{e:gold} Price</td><td>{price}</td></tr><tr><td>{e:session} Session</td><td>{session}</td></tr></table>`;

const SPECS: Spec[] = [
  spec("home", true, "gold",
    ["TELES FX V3", "Gold desk, open", "Your XAUUSD desk", "Welcome back", "The desk is ready", "XAUUSD at a glance", "Home levels", "Gold, one chat", "Desk home", "Start from the quote", "Live gold desk", "One screen, the full desk"],
    ["Hey {first_name}. {session} is the live session.", "XAUUSD is {price} · {market_status}.", "Membership: {membership_status}.", "{next_session}.", "Day range {day_low} to {day_high}.", "Bias: {tf_bias}.", "Change {change} ({change_pct}).", "Quote updated {updated_at}.", "Open a hub. Back and Home stay last.", "Signals stay research records, not orders.", "The card uses the latest stored quote.", "Times on this desk are IST."],
    ["Wait for the close, not the wick.", "A clean stop is part of the setup.", "Gold pays the patient reader.", "Session first, then the level.", "No setup is better than a forced setup.", "Read the range before the headline.", "Size is your decision. The desk shows levels.", "London and New York overlap is the busy window.", "A quiet Asia session can still set the day's high.", "If the quote is delayed, the desk says so.", "Win rate waits for decided closes.", "Keep risk small enough to take the next idea."],
    LIVE_TABLE,
    [
      { summary: "{e:info} How to read this desk", body: "Price is the latest stored quote to 2 decimals. Day high, low and change come from stored candles. When gold is shut, the last real price stays on screen." },
      { summary: "{e:analysis} Why this view", body: "Home is the snapshot: quote, session, bias and membership. Open Signals, Market, VIP or Me for the deeper room." },
      { summary: "{e:risk} Risk note", body: "Signals are informational, not financial advice. Gold can move against you." },
    ]),
  spec("hub.signals", false, "new_signal",
    ["Signals", "Signal hub", "Today and results", "Open the signal desk", "Levels and outcomes", "Signal rooms", "Today, results, performance", "The signal board", "Stored signals only", "One row at a time", "Read a stored signal", "Signals, clean list"],
    ["Today, results, performance, daily summary and alerts.", "{signal_count} active stored signals.", "{stats_line}", "Last result: {last_result}.", "{next_session}.", "XAUUSD {price} · {session}.", "The desk does not invent a setup.", "Open a row for entry, stop and targets.", "Empty means nothing passed the gate.", "Bias: {tf_bias}.", "Quote {market_status}.", "Times stay in IST."],
    ["Read the stop before the target.", "A pending setup is not an active trade.", "Results use stored candles only.", "Ambiguous prints stay under review.", "Open Today before you open a chart.", "No row is better than a guessed row.", "Performance waits for decided closes.", "Alerts store the level you type.", "Daily summary never invents a win.", "If Today is quiet, check the last result.", "Publication stays off until the owner enables it.", "One signal at a time keeps the chat clean."],
    STATS_TABLE,
    [
      { summary: "{e:info} How this hub works", body: "Today lists stored active signals. Results lists closed rows. Performance counts decided closes only. Daily summary recaps the IST day." },
      { summary: "{e:analysis} Why this view", body: "The hub keeps the board compact. Deeper levels live on the signal card, not on this list." },
      { summary: "{e:risk} Risk note", body: "A signal is a research record. It is not an order and it does not promise profit." },
    ]),
  spec("hub.market", false, "chart_up",
    ["Market", "Gold market", "Price and charts", "Market hub", "Live Gold context", "Session and levels", "Price, mood, calendar", "Market rooms", "XAUUSD market", "Read the session", "Market, one screen", "Quote, chart, news"],
    ["Live price, charts, mood, calendar and news.", "XAUUSD {price} · {market_status}.", "Session {session}. {next_session}.", "Day {day_low} to {day_high}.", "Change {change} ({change_pct}).", "Bias: {tf_bias}.", "Closed markets keep the last real price.", "No invented quotes.", "Open Live price for bid and ask.", "Chart opens with M5 to D1.", "Calendar times are IST.", "Updated {updated_at}."],
    ["Read the session before the candle.", "Day high and low frame the range.", "A delayed quote is labelled delayed.", "Calendar risk can freeze a setup.", "Mood is context, not a signal.", "M5 is noise until H1 agrees.", "News is a headline, not an entry.", "If gold is shut, wait for the next open.", "Spread belongs next to the mid.", "Bias can disagree across timeframes.", "The chart uses stored candles only.", "Refresh edits this same screen."],
    LIVE_TABLE,
    [
      { summary: "{e:info} How this hub works", body: "Live price shows the quote table. Chart draws stored candles. Calendar lists this week's events. Mood reads bias and volatility." },
      { summary: "{e:analysis} Why this view", body: "Market is context for a signal. It does not replace entry, stop and target." },
      { summary: "{e:risk} Risk note", body: "Quotes are indicative. They are not a broker fill." },
    ]),
  spec("hub.vip", false, "vip",
    ["VIP", "VIP hub", "Plans and status", "Membership", "VIP rooms", "Stars membership", "Plans, renew, benefits", "VIP desk", "Membership in Stars", "VIP, clearly", "Your VIP status", "Plans without invented prices"],
    ["Plans, membership, renew and benefits.", "Status: {membership_status}.", "XAUUSD {price} · {session}.", "{stats_line}", "Prices come from stored plans only.", "Stars checkout stays inside Telegram.", "VIP does not change a signal outcome.", "{next_session}.", "Open Plans for the rate card.", "Renew uses the same stored plan.", "Benefits list what VIP includes.", "Times stay in IST."],
    ["VIP is access, not a profit promise.", "Read Benefits before you pay.", "A free desk still shows the quote.", "Expiry is a stored timestamp in IST.", "Renew before the last day if you want no gap.", "Stars payments are verified before VIP opens.", "Referral rewards follow the published rule.", "The channel invite appears after payment.", "Status never invents an expiry.", "One-off and 30-day plans stay separate.", "If no price is configured, the desk says so.", "Trading P/L is separate from subscription revenue."],
    `<table bordered compact><tr><th>{e:vip} Field</th><th>{e:premium} Value</th></tr><tr><td>{e:premium} Status</td><td>{membership_status}</td></tr><tr><td>{e:gold} Price</td><td>{price}</td></tr><tr><td>{e:session} Session</td><td>{session}</td></tr><tr><td>{e:stats} Desk stats</td><td>{stats_line}</td></tr><tr><td>{e:time} Next session</td><td>{next_session}</td></tr></table>`,
    [
      { summary: "{e:info} How VIP works", body: "Pay with Telegram Stars. Membership activates only after a verified payment. Expiry is stored and shown in IST." },
      { summary: "{e:gift} What you get", body: "VIP status on Home, plan access, and the VIP channel invite when the channel is configured." },
      { summary: "{e:risk} What VIP does not do", body: "VIP does not change a signal outcome and does not promise profit." },
    ]),
  spec("hub.me", false, "welcome",
    ["Me", "Your desk", "Profile hub", "Account", "Me rooms", "Profile and stats", "Referrals and settings", "Your rows", "Member desk", "Me, one screen", "Your stored stats", "Profile, board, settings"],
    ["Hey {first_name}. Profile, stats, referrals, board and settings.", "Membership: {membership_status}.", "{stats_line}", "Signals viewed {viewed_count}.", "XAUUSD {price} · {session}.", "Referral earnings {referral_earnings} Stars.", "Numbers come from stored rows only.", "{next_session}.", "Open Profile for the card.", "Stats wait for decided closes you opened.", "Settings hold language, notify and timezone.", "Times stay in IST."],
    ["Your stats are personal, not the public board.", "A viewed signal is not a taken trade.", "Referral credit is first-touch only.", "Language changes the desk, not the quote.", "Timezone defaults to IST.", "Quiet hours live in notifications.", "The leaderboard stays empty until stored ranks exist.", "Profile cards use stored rows only.", "Win rate ignores ambiguous candles.", "Payouts follow the stored minimum.", "Settings never invent a locale.", "Open one room at a time."],
    `<table bordered compact><tr><th>{e:profile} Field</th><th>{e:stats} Value</th></tr><tr><td>{e:welcome} Name</td><td>{first_name}</td></tr><tr><td>{e:premium} Membership</td><td>{membership_status}</td></tr><tr><td>{e:stats} Viewed</td><td>{viewed_count}</td></tr><tr><td>{e:referral} Earnings</td><td>{referral_earnings} Stars</td></tr><tr><td>{e:gold} Price</td><td>{price}</td></tr><tr><td>{e:session} Session</td><td>{session}</td></tr></table>`,
    [
      { summary: "{e:info} How Me works", body: "Profile, stats, referrals, leaderboard and settings each open as their own screen. Back returns here." },
      { summary: "{e:stats} How numbers are counted", body: "Win rate uses decided closed signals you opened. Earnings use stored commission rows." },
      { summary: "{e:risk} Risk note", body: "Personal stats are a record, not advice." },
    ]),
  spec("academy", false, "academy",
    ["Academy", "Short lessons", "How a signal is read", "Desk school", "Learn the levels", "Academy hub", "Read before you size", "Lesson list", "How this desk thinks", "Academy, quietly", "Signal literacy", "Start with lesson one"],
    ["Short lessons on how this desk treats a signal.", "A signal is a research record, not an order.", "XAUUSD {price} · {session}.", "Bias: {tf_bias}.", "Win rate uses only decided closed signals.", "Lesson {lesson_number} is ready.", "Open a lesson. Mark it done when you finish.", "{next_session}.", "Entry, stop and target stay on the card.", "Ambiguous candles stay under review.", "The quote on this screen is live context.", "Times stay in IST."],
    ["Read the invalidation before the target.", "A lesson is not a trade.", "If stop and target print on one candle, wait for review.", "Win rate without decided closes is not a win rate.", "Sessions change the character of gold.", "News can pause a setup.", "Size is yours. The desk shows levels.", "Do not chase a missed entry.", "Academy progress is stored, scores are not invented.", "Start with how a signal is read.", "The chart is context for the lesson.", "Come back after the next session if you want a live example."],
    LIVE_TABLE,
    [
      { summary: "{e:info} How Academy works", body: "Each lesson is one screen. Mark done stores progress. The desk does not invent a score." },
      { summary: "{e:analysis} Why this view", body: "Academy sits beside the live quote so the lesson has a real market around it." },
      { summary: "{e:risk} Risk note", body: "Education is not a signal and not financial advice." },
    ]),
  spec("academy.lesson", false, "academy",
    ["Lesson", "How a signal is read", "Entry, stop, target", "Read the card", "Lesson notes", "Signal literacy", "One lesson", "Desk lesson", "Levels explained", "Ambiguous candles", "Win rate rules", "Mark the lesson done"],
    ["Lesson {lesson_number}. A signal is a research record, not an order.", "Entry, stop and target come from stored candles.", "If one candle touches both stop and target, the outcome stays ambiguous.", "Win rate uses only decided closed signals.", "XAUUSD {price} · {session}.", "Bias: {tf_bias}.", "Day range {day_low} to {day_high}.", "{next_session}.", "Mark done when you have read the notes.", "The live quote is context for the lesson.", "No invented examples.", "Times stay in IST."],
    ["Read invalidation last, then decide size.", "A target without a stop is not a setup.", "Ambiguous is an honest outcome.", "Do not treat a lesson as a live call.", "H1 bias can disagree with M5.", "Wait for the candle to close.", "The desk stores progress, not a grade.", "Come back to Today after the lesson.", "Risk note stays on every lesson.", "One lesson per screen.", "The quote can move while you read.", "IST times keep the calendar honest."],
    LIVE_TABLE,
    [
      { summary: "{e:info} Entry, stop, target", body: "Those three levels come from stored candles. Size is your decision." },
      { summary: "{e:warning} Ambiguous candles", body: "If one candle touches both stop and target, the outcome stays under review." },
      { summary: "{e:stats} Win rate", body: "Win rate uses only decided closed signals. Ambiguous and open rows stay out." },
    ]),
  spec("support", false, "support",
    ["Support", "Ticket open", "Tell the desk", "Support desk", "Send the detail", "We read stored tickets", "Support, one chat", "Open ticket", "Payment help lives here", "Describe the issue", "Support note", "Ticket received path"],
    ["Ticket {ticket_id} is open. Send the detail in this chat.", "Stars purchases are handled in Telegram.", "XAUUSD {price} · {session}.", "Membership: {membership_status}.", "The desk does not invent a refund.", "Use /paysupport for the payment note.", "{next_session}.", "Include the signal id if the question is about a setup.", "Quote {market_status}.", "A human reads the ticket.", "Back and Home stay last.", "Times stay in IST."],
    ["One ticket, one topic.", "Payment questions need the Stars receipt.", "Do not paste a password or token.", "Signal questions need the public id.", "The desk cannot reverse a market move.", "VIP access follows the stored expiry.", "If the quote looks delayed, say so.", "Support cannot invent a fill.", "Keep the chat clean: one message with the detail.", "Refunds follow the stored payment row.", "Academy answers most reading questions.", "IST timestamps help the desk find the event."],
    `<table bordered compact><tr><th>{e:support} Field</th><th>{e:info} Value</th></tr><tr><td>{e:support} Ticket</td><td>{ticket_id}</td></tr><tr><td>{e:premium} Membership</td><td>{membership_status}</td></tr><tr><td>{e:gold} Price</td><td>{price}</td></tr><tr><td>{e:session} Session</td><td>{session}</td></tr><tr><td>{e:time} Next session</td><td>{next_session}</td></tr></table>`,
    [
      { summary: "{e:money} Payments", body: "Stars purchases are handled in Telegram. Use /paysupport for the payment note. A refund is recorded only from a stored payment." },
      { summary: "{e:new_signal} Signals", body: "Send the public id such as TFX-YYYYMMDD-0001. The desk reads stored events only." },
      { summary: "{e:vip} VIP access", body: "Access follows the stored membership row. Expiry is shown in IST." },
    ]),
  spec("signals.today", false, "new_signal",
    ["Signals today", "Active signals", "Open setups", "Today on the desk", "Stored active signals", "Live signal list", "Today, clean table", "What is open", "Active XAUUSD signals", "Today board", "Open signal rows", "No invented setups"],
    ["{signal_count} stored active signals.", "Open a row for entry, stop and targets.", "XAUUSD {price} · {session}.", "Last result: {last_result}.", "{next_session}.", "Bias: {tf_bias}.", "{stats_line}", "Empty means nothing passed the gate.", "Quote {market_status}.", "Day range {day_low} to {day_high}.", "The desk does not invent a setup.", "Times stay in IST."],
    ["Open the card before you size.", "A pending entry is not yet active.", "Refresh edits this same list.", "If Today is quiet, read the last result.", "Stops belong on the card.", "Do not chase a missed entry.", "One row, one setup.", "Ambiguous is not a win.", "Publication can stay off while the board is live.", "Session context sits above the list.", "The chart is one tap from Market.", "IST times mark the last update."],
    STATS_TABLE,
    [
      { summary: "{e:info} What happens next", body: "When a setup passes the gate, it appears here with entry, stop and targets." },
      { summary: "{e:analysis} Why this view", body: "Today is the working list. Detail lives on the signal card." },
      { summary: "{e:risk} Risk note", body: "An open signal can still hit the stop." },
    ]),
  spec("signals.empty", false, "info",
    ["No active signal", "Quiet signal desk", "Nothing open", "No stored setup", "Signals empty", "The board is clear", "No active row", "Waiting on the gate", "Empty today", "No signal invented", "Desk is quiet", "Nothing to open"],
    ["No active signal is stored right now.", "The desk does not invent a setup.", "Last result: {last_result}.", "{next_session}.", "XAUUSD {price} · {session}.", "{stats_line}", "When a setup passes the gate, it appears here.", "Bias: {tf_bias}.", "Day range {day_low} to {day_high}.", "Quote {market_status}.", "Open Results for closed rows.", "Times stay in IST."],
    ["A quiet board is a valid board.", "Wait for the gate, not the urge.", "Last result is history, not a new call.", "Next session can bring a new range.", "Check Market mood while you wait.", "No invented entry.", "Academy is open while the board is quiet.", "Alerts can watch a level you choose.", "Daily summary still recaps the day.", "Empty is not a loss.", "The quote still updates.", "Come back after the next close."],
    STATS_TABLE,
    [
      { summary: "{e:info} What to expect", body: "A new row appears only after a setup passes the stored gate. Until then the last result and next session stay on this screen." },
      { summary: "{e:time} Next session", body: "{next_session}. Closed gold keeps the last real price." },
      { summary: "{e:risk} Risk note", body: "No signal is better than a forced signal." },
    ]),
  spec("signals.results", false, "stats",
    ["Results", "Closed signals", "Stored outcomes", "Result board", "Decided closes", "Recent results", "Outcome list", "Closed XAUUSD signals", "Results, stored only", "Win and loss rows", "Result desk", "No invented pips"],
    ["Closed signals use stored candles.", "Last result: {last_result}.", "{stats_line}", "XAUUSD {price} · {session}.", "Ambiguous prints stay under review.", "Pips appear only when stored.", "{next_session}.", "Open a row for the card.", "Bias: {tf_bias}.", "Quote {market_status}.", "Win rate waits for decided closes.", "Times stay in IST."],
    ["A loss is a stored result, not a verdict on the desk.", "Ambiguous is not a win.", "Pips without a stored exit stay pending.", "Read the card, not just the outcome.", "Past results do not predict the next signal.", "Break-even stays out of the win-rate denominator when configured.", "One closed row at a time.", "Daily summary recaps the IST day.", "Performance groups the same rows.", "Do not size from a streak.", "The quote is live context.", "IST close times stay human."],
    STATS_TABLE,
    [
      { summary: "{e:info} How results are stored", body: "Outcomes come from stored candles. Ambiguous candles stay under review." },
      { summary: "{e:stats} Win rate", body: "Only decided closed signals count. Open rows stay out." },
      { summary: "{e:risk} Past performance", body: "Past results do not predict the next signal." },
    ]),
  spec("summary.performance", false, "stats",
    ["Performance", "Verified stats", "Closed-signal stats", "Performance sheet", "Win rate, stored", "Desk performance", "Results summary", "Performance, compact", "Decided closes", "Stats from storage", "Performance board", "How the desk counts"],
    ["Period {period_label}.", "{stats_line}", "Win rate {win_rate}.", "XAUUSD {price} · {session}.", "Only decided closed signals count.", "Last result: {last_result}.", "{next_session}.", "Ambiguous candles stay out.", "Day range {day_low} to {day_high}.", "Bias: {tf_bias}.", "The card uses stored closes.", "Times stay in IST."],
    ["A short sample is not a track record.", "Switch 24H, 7D or 30D for the same rules.", "Win rate waits when nothing is decided.", "Do not mix open signals into the rate.", "The card is a picture of stored rows.", "Past performance is not a promise.", "Read Results for the individual closes.", "Empty periods stay honest.", "Session context sits beside the stats.", "No invented pips.", "Refresh edits this same screen.", "IST dates label the period."],
    STATS_TABLE,
    [
      { summary: "{e:stats} How win rate is counted", body: "{win_rate_definition}" },
      { summary: "{e:info} Empty periods", body: "If no decided close exists, the desk says so and shows the last result and next session." },
      { summary: "{e:risk} Past performance", body: "Past results do not predict the next signal." },
    ]),
  spec("summary.daily", true, "stats",
    ["Daily signal summary", "Today on Gold", "Daily desk recap", "Signals today, stored", "Daily summary", "The day's closes", "Today's signal sheet", "Daily XAUUSD recap", "Summary, today", "Desk day close", "Today's results", "Daily signal sheet"],
    ["{summary_date}.", "{stats_line}", "Win rate {win_rate}.", "XAUUSD {price} · {session}.", "Last result: {last_result}.", "{next_session}.", "Day range {day_low} to {day_high}.", "Bias: {tf_bias}.", "Active now: {signal_count}.", "Quote {market_status}.", "Empty days stay honest.", "Times shown in IST."],
    ["A quiet day is still a complete recap.", "Wins and losses wait for decided closes.", "The daily card uses stored rows only.", "Tomorrow's session is a new range.", "Do not annualise one day.", "Last result belongs on the recap.", "If nothing closed, the desk says so.", "Price context sits beside the stats.", "No invented profit.", "Open Results for the row list.", "The recap is not a new signal.", "IST marks the day boundary."],
    STATS_TABLE,
    [
      { summary: "{e:stats} How today is counted", body: "The recap uses stored signals for the IST day. Win rate waits for decided closes. Ambiguous candles stay out." },
      { summary: "{e:info} If the day is quiet", body: "The desk shows the last result, the live quote and the next session. It does not print a bare zero line." },
      { summary: "{e:risk} Risk note", body: "A daily recap is a record, not a forecast." },
    ]),
  spec("market.price", false, "gold",
    ["Live price", "XAUUSD quote", "Gold price", "Market price", "The latest quote", "Price card", "Mid, bid, ask", "Quote, stored", "Live Gold", "Price desk", "XAUUSD mid", "Quote now"],
    ["Mid {price}.", "Bid {bid} · ask {ask} · spread {spread}.", "Session {session}.", "{market_status}.", "Updated {updated_at}.", "Day {day_low} to {day_high}.", "Change {change} ({change_pct}).", "Bias: {tf_bias}.", "{next_session}.", "Closed markets keep the last real price.", "No invented quotes.", "Times stay in IST."],
    ["Mid is the latest real quote to 2 decimals.", "Spread is context for a fill, not a fill.", "Day high and low come from stored candles.", "Refresh edits this same screen.", "If gold is shut, the last price stays.", "Bias is multi-timeframe context.", "Open Chart for the candles.", "A delayed quote is labelled delayed.", "Do not treat the quote as a broker ticket.", "Session overlap is the busy window.", "The card and the table travel together.", "IST marks the update."],
    `<table bordered compact><tr><th>{e:gold} Field</th><th>{e:stats} Value</th></tr><tr><td>{e:gold} Mid</td><td>{price}</td></tr><tr><td>{e:up} Bid</td><td>{bid}</td></tr><tr><td>{e:down} Ask</td><td>{ask}</td></tr><tr><td>{e:info} Spread</td><td>{spread}</td></tr><tr><td>{e:chart_up} Day high</td><td>{day_high}</td></tr><tr><td>{e:chart_down} Day low</td><td>{day_low}</td></tr><tr><td>{e:up} Change</td><td>{change} ({change_pct})</td></tr><tr><td>{e:session} Session</td><td>{session}</td></tr><tr><td>{e:analysis} Bias</td><td>{tf_bias}</td></tr><tr><td>{e:time} Updated</td><td>{updated_at}</td></tr></table>`,
    [
      { summary: "{e:info} How to read this", body: "Mid is the latest real quote, shown to 2 decimals. Day high, low and change come from stored candles when the feed provides them." },
      { summary: "{e:analysis} Why this view", body: "Live price is the quote room. Chart, mood and calendar sit beside it on the Market hub." },
      { summary: "{e:risk} Risk note", body: "The quote is indicative. It is not a broker fill." },
    ]),
  spec("market.charts", false, "chart_up",
    ["Charts", "Pick a timeframe", "Chart menu", "Candle charts", "Timeframes", "Chart desk", "Open a chart", "M5 to D1", "Chart rooms", "Charts, compact", "Choose a frame", "Chart list"],
    ["Pick a timeframe. The chart opens with its own tools.", "Charts use stored candles.", "XAUUSD {price} · {session}.", "Bias: {tf_bias}.", "Day range {day_low} to {day_high}.", "{next_session}.", "M5, M15, M30, H1, H4 and D1 stay on the switcher.", "No invented bars.", "Quote {market_status}.", "Indicators and key levels toggle on the chart.", "Updated {updated_at}.", "Times stay in IST."],
    ["Start with H1 if you are unsure.", "M5 is for timing, not for bias.", "D1 sets the week's character.", "A missing candle history is said plainly.", "Key levels are confirmed swings.", "Do not trade a chart without a stop.", "The photo and the notes stay in one message.", "Refresh after a new candle.", "Session context sits above the frames.", "Mood can disagree with one timeframe.", "The switcher never drops M30 or H4.", "IST marks the last candle."],
    LIVE_TABLE,
    [
      { summary: "{e:info} How charts work", body: "Each timeframe opens one chart message with indicators, key levels and a why-this-view note." },
      { summary: "{e:analysis} Why this view", body: "Charts are context. Stops belong on a stored signal." },
      { summary: "{e:risk} Risk note", body: "A chart is not an order." },
    ]),
  spec("market.chart", false, "chart_up",
    ["Chart", "Timeframe view", "Candle view", "Chart notes", "Structure on this frame", "Chart desk", "This chart", "Levels on the chart", "Chart, compact", "Read the swings", "Chart context", "Stored candles"],
    ["Timeframe {timeframe}.", "Bias {bias}.", "Support {support} · resistance {resistance}.", "Last close {price}.", "{why_view}", "Session {session}.", "Day range {day_low} to {day_high}.", "{candle_count} stored candles.", "Updated {updated_at}.", "{next_session}.", "Indicators and levels stay on this card.", "Times stay in IST."],
    ["Wait for the candle to close.", "A swing is confirmed only after the right-side bars.", "Support is the latest confirmed swing low.", "Resistance is the latest confirmed swing high.", "If bias flips, wait for the next stored candle.", "M5 noise can hide H1 structure.", "The chart photo stays with these notes.", "Why this view explains the candle count.", "No invented bars.", "Stops belong on a signal, not a glance.", "Toggle indicators if the chart feels busy.", "IST marks the last candle."],
    `<table bordered compact><tr><th>{e:chart_up} Field</th><th>{e:stats} Value</th></tr><tr><td>{e:time} Timeframe</td><td>{timeframe}</td></tr><tr><td>{e:gold} Last close</td><td>{price}</td></tr><tr><td>{e:analysis} Bias</td><td>{bias}</td></tr><tr><td>{e:chart_down} Support</td><td>{support}</td></tr><tr><td>{e:chart_up} Resistance</td><td>{resistance}</td></tr><tr><td>{e:session} Session</td><td>{session}</td></tr><tr><td>{e:stats} Candles</td><td>{candle_count}</td></tr><tr><td>{e:time} Updated</td><td>{updated_at}</td></tr></table>`,
    [
      { summary: "{e:analysis} Trend", body: "Structure bias on this timeframe is {bias}." },
      { summary: "{e:chart_up} Key levels", body: "Support {support}. Resistance {resistance}." },
      { summary: "{e:info} Why this view", body: "{why_view}" },
      { summary: "{e:risk} What invalidates it", body: "A close through the marked swing flips the bias. Wait for the next stored candle." },
    ]),
  spec("market.calendar", false, "calendar",
    ["Calendar", "This week", "High-impact events", "Calendar desk", "Event list", "Week calendar", "Calendar, compact", "Stored events", "This week's events", "Calendar board", "Event times in IST", "No invented events"],
    ["Range {range_label}.", "{event_count} events this week.", "Times shown in {timezone_label}.", "XAUUSD {price} · {session}.", "Bias: {tf_bias}.", "{next_session}.", "Empty means the feed listed nothing.", "High-impact rows can pause a setup.", "Quote {market_status}.", "Day range {day_low} to {day_high}.", "Open a day for the table.", "No invented events."],
    ["Read the clock before the headline.", "High-impact USD events move gold.", "Forecast and previous are context.", "An empty week is a valid week.", "The title uses the IST week, not a raw date.", "Do not invent a print.", "News blackout can hold publication.", "Session overlap plus a print is the busy window.", "The quote still updates during events.", "One day, one details block.", "If the feed is quiet, the desk says so.", "IST keeps the week honest."],
    `<table bordered compact><tr><th>{e:calendar} Field</th><th>{e:stats} Value</th></tr><tr><td>{e:calendar} Week</td><td>{range_label}</td></tr><tr><td>{e:stats} Events</td><td>{event_count}</td></tr><tr><td>{e:gold} Price</td><td>{price}</td></tr><tr><td>{e:session} Session</td><td>{session}</td></tr><tr><td>{e:analysis} Bias</td><td>{tf_bias}</td></tr><tr><td>{e:time} Next session</td><td>{next_session}</td></tr></table>`,
    [
      { summary: "{e:info} How the calendar works", body: "Each day opens as Details with time, impact, currency and event. Forecast, previous and actual appear when the feed stores them." },
      { summary: "{e:warning} High-impact risk", body: "A high-impact print can pause a setup. The desk does not invent a result." },
      { summary: "{e:time} Empty week", body: "If no event is listed, the next session and the live quote stay on this screen." },
    ]),
  spec("vip.plans", false, "vip",
    ["VIP plans", "Membership plans", "Plans in Stars", "VIP rate card", "Choose a plan", "Plans, compact", "VIP desk", "Stored plans", "Membership prices", "Plan list", "VIP plans, clear", "Stars plans"],
    ["Status: {membership_status}.", "{plan_rows}", "Plan {plan_name} · {stars_price} Stars · {plan_days}.", "XAUUSD {price} · {session}.", "Prices stay unset until the owner configures them.", "Stars checkout stays inside Telegram.", "{stats_line}", "{next_session}.", "VIP does not change a signal outcome.", "Open a plan to pay.", "Renew uses the same stored plan.", "Times stay in IST."],
    ["Read the length before you pay.", "A test price is never shown as a live label.", "If no price is configured, the desk says so.", "Stars are verified before VIP opens.", "One-off and 30-day plans stay separate.", "Renew before expiry if you want no gap.", "Benefits sit one tap away.", "The quote is unrelated to the Stars price.", "No invented discount.", "Payment support is /paysupport.", "Status on this screen is stored.", "IST marks expiry after you pay."],
    `<table bordered compact><tr><th>{e:vip} Field</th><th>{e:money} Value</th></tr><tr><td>{e:premium} Status</td><td>{membership_status}</td></tr><tr><td>{e:vip} Plan</td><td>{plan_name}</td></tr><tr><td>{e:money} Stars</td><td>{stars_price}</td></tr><tr><td>{e:time} Length</td><td>{plan_days}</td></tr><tr><td>{e:gold} Price</td><td>{price}</td></tr><tr><td>{e:session} Session</td><td>{session}</td></tr></table>`,
    [
      { summary: "{e:info} How checkout works", body: "Telegram Stars collect the payment. Membership activates only after a verified successful payment." },
      { summary: "{e:gift} What the plan includes", body: "VIP status, plan access, and the channel invite when the VIP channel is configured." },
      { summary: "{e:risk} What VIP does not do", body: "VIP does not change a signal outcome and does not promise profit." },
    ]),
  spec("me.profile", false, "profile",
    ["Profile", "Your profile", "Member card", "Profile desk", "Account card", "Profile, compact", "Your name", "Profile note", "Member profile", "Profile board", "Stored profile", "You on the desk"],
    ["{first_name}.", "Membership: {membership_status}.", "Signals viewed {viewed_count}.", "Referral earnings {referral_earnings} Stars.", "XAUUSD {price} · {session}.", "{stats_line}", "Referrals and lessons come from stored rows only.", "{next_session}.", "Open My stats for decided closes.", "The card uses stored rows only.", "Quote {market_status}.", "Times stay in IST."],
    ["The card is a picture of stored rows.", "Viewed is not the same as traded.", "Membership badge follows the stored expiry.", "Open Stats for win rate.", "Referrals live on their own screen.", "The live quote is context.", "No invented rank.", "Profile stays compact.", "Back returns to Me.", "Lessons done are stored.", "The photo and the table stay together.", "IST marks the snapshot."],
    `<table bordered compact><tr><th>{e:profile} Field</th><th>{e:stats} Value</th></tr><tr><td>{e:welcome} Name</td><td>{first_name}</td></tr><tr><td>{e:premium} Membership</td><td>{membership_status}</td></tr><tr><td>{e:stats} Viewed</td><td>{viewed_count}</td></tr><tr><td>{e:referral} Earnings</td><td>{referral_earnings} Stars</td></tr><tr><td>{e:gold} Price</td><td>{price}</td></tr><tr><td>{e:session} Session</td><td>{session}</td></tr></table>`,
    [
      { summary: "{e:info} What this card uses", body: "Name, referrals and lessons come from stored rows only." },
      { summary: "{e:stats} Next step", body: "Open My stats for viewed signals, win rate and streak." },
      { summary: "{e:risk} Risk note", body: "A profile card is not a performance promise." },
    ]),
];

function spec(
  key: string,
  highlight: boolean,
  emoji: string,
  titles: string[],
  intros: string[],
  tips: string[],
  table: string,
  details: Array<{ summary: string; body: string }>,
): Spec {
  if (titles.length !== 12 || intros.length !== 12 || tips.length !== 12) {
    throw new Error(`${key} needs 12 titles, intros and tips`);
  }
  return { key, highlight, emoji, titles, intros, tips, table, details };
}

function cleanCopy(body: string): string {
  return body
    .replace(/\bstored\b/gi, "saved")
    .replace(/\binvented\b/gi, "made-up")
    .replace(/\bstorage\b/gi, "the desk")
    .replace(/Prices stay unset until the owner configures them\./g, "Plan prices are shown in Stars on the plans screen.");
}

function bodyFor(item: Spec, index: number): string {
  const size = item.highlight ? 1 : 3;
  const title = item.titles[index];
  const intro = item.intros[index];
  const second = item.intros[(index + 1) % 12];
  const third = item.intros[(index + 2) % 12];
  const tip = item.tips[index];
  const details = item.details
    .map((block) => `<details><summary>${block.summary}</summary><p>${block.body}</p></details>`)
    .join("");
  return [
    `<h${size}>{e:${item.emoji}} ${title}</h${size}>`,
    `<p>{e:${item.emoji}} ${intro}</p>`,
    `<p>{e:info} ${second}</p>`,
    `<p>{e:ok} ${third}</p>`,
    item.table,
    `<blockquote>{e:analysis} ${tip}</blockquote>`,
    `<hr/>`,
    details,
    `<footer>{e:time} {ist_time} · TELES FX V3 · times in IST</footer>`,
  ].join("");
}

const root = process.cwd();
const filePath = path.join(root, "content/copy/variants.en.json");
const file = JSON.parse(readFileSync(filePath, "utf8")) as VariantFile;
const redesigned = new Map(SPECS.map((item) => [item.key, item]));
const next: VariantFile["variants"] = [];
const seen = new Set<string>();
for (const row of file.variants) {
  const specItem = redesigned.get(row.situation);
  if (!specItem) {
    next.push(row);
    continue;
  }
  const index = Number(row.variant_id.replace(/^r/, "")) - 1;
  next.push({
    situation: row.situation,
    variant_id: row.variant_id,
    body: cleanCopy(bodyFor(specItem, Number.isFinite(index) && index >= 0 ? index : 0)),
  });
  seen.add(row.situation);
}
for (const item of SPECS) {
  if (seen.has(item.key)) continue;
  for (let i = 0; i < 12; i += 1) {
    next.push({
      situation: item.key,
      variant_id: `r${String(i + 1).padStart(2, "0")}`,
      body: cleanCopy(bodyFor(item, i)),
    });
  }
}

for (const row of next.filter((item) => redesigned.has(item.situation))) {
  if (!row.body.includes("{e:")) throw new Error(`${row.situation} ${row.variant_id} missing emoji`);
  if (!row.body.includes("{ist_time}")) throw new Error(`${row.situation} missing ist_time`);
  if (row.body.includes("—") || /not stored|undefined|stale|stored|invented/i.test(row.body)) {
    throw new Error(`${row.situation} ${row.variant_id} has banned text`);
  }
}

writeFileSync(filePath, JSON.stringify({ generated_at: "premium-screens", count: next.length, variants: next }, null, 2));

console.log(`updated ${SPECS.length} situations, library count ${next.length}`);
