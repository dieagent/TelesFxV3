import { readFileSync, writeFileSync } from "node:fs";

const path = "content/copy/messages.en.json";
const catalog = JSON.parse(readFileSync(path, "utf8"));

const updates = {
  "onboarding.welcome": {
    type: "rich",
    body: `<h3>{e:gold} Gold signals, built to be read.</h3>
<p>Welcome, <b>{first_name}</b>. A focused XAUUSD desk with structure.</p>
<blockquote><b>Clean levels. Zero noise.</b><br>Gold signals written so the entry, the stop, and the target stay easy to check.</blockquote>
<ul>
<li>{e:ok} Live Gold prices and real chart images</li>
<li>{e:new_signal} Signals with entry, stop loss and targets</li>
<li>{e:vip} VIP membership, referrals and rewards</li>
</ul>
<table bordered>
<tr><th>What you get</th><th>On this desk</th></tr>
<tr><td>{e:up} Live Gold</td><td>Price, chart, session</td></tr>
<tr><td>{e:new_signal} Signals</td><td>Entry, stop, targets</td></tr>
<tr><td>{e:vip} VIP</td><td>Membership in Stars</td></tr>
<tr><td>{e:referral} Referrals</td><td>Invite link and rewards</td></tr>
</table>
<footer>TELES FX V3 · trading intelligence</footer>`,
    buttons: [
      [{ text: "Get started", callback_data: "ob:start", style: "success", icon_key: "launch" }],
      [
        { text: "Language", callback_data: "set:lang", icon_key: "language" },
        { text: "Risk note", callback_data: "legal:risk", icon_key: "risk" },
      ],
      [
        { text: "Website", url: "https://telesads.org", icon_key: "website" },
        { text: "Support", callback_data: "sup:home", icon_key: "support" },
      ],
    ],
  },
  "menu.main": {
    type: "rich",
    body: `<h3>{e:gold} TELES FX V3</h3>
<p>Hey <b>{first_name}</b>, what are we looking at?</p>
<blockquote><b>XAUUSD</b> <code>{price}</code> · {market_status}<br>Membership: <b>{membership_status}</b></blockquote>`,
  },
  "settings.language": {
    type: "rich",
    body: `<h3>{e:language} Language</h3>
<p>Current: <b>{language_name}</b></p>
<p>Choose your language.</p>`,
  },
  "onboarding.risk_ack": {
    type: "rich",
    body: `<h3>{e:risk} Risk disclosure</h3>
<p>Please read this before using Teles Fx V3.</p>
<blockquote expandable>Trading Gold (XAUUSD) and other leveraged products involves a high level of risk and may not be suitable for everyone. You can lose part or all of the money you trade.<br><br>Signals, analysis, charts and commentary from Teles Fx V3 are <b>informational only</b>. They are not financial, investment or trading advice.<br><br>Past results do not predict future results. Only trade money you can afford to lose.</blockquote>
<p>Tap <b>I understand</b> to continue.</p>`,
    buttons: [
      [{ text: "I understand", callback_data: "ob:risk:accept", style: "success", icon_key: "ok" }],
      [{ text: "Not now", callback_data: "ob:risk:decline", icon_key: "fail" }],
    ],
  },
  "vip.plans": {
    type: "rich",
    body: `<h3>{e:vip} VIP plans</h3>
<p>Status: <b>{membership_status}</b></p>
<table bordered striped>
<tr><th>Plan</th><th>Price</th></tr>
<tr><td>{plan_name}</td><td>{stars_price} Stars · {plan_days} days</td></tr>
</table>
<p>{plan_rows}</p>
<footer>Prices stay unset until the owner configures them. Trading P/L is separate from subscription revenue.</footer>`,
    buttons: [
      [{ text: "Choose plan", callback_data: "mem:pay", style: "primary", icon_key: "premium" }],
      [{ text: "Menu", callback_data: "nav:home" }],
    ],
  },
  "referral.hub": {
    type: "rich",
    body: `<h3>{e:referral} Referrals and rewards</h3>
<p>Invite traders and earn a commission when they buy an eligible membership.</p>
<table bordered>
<tr><th>Tier</th><th>Count</th></tr>
<tr><td>Invited</td><td>{referral_count}</td></tr>
<tr><td>Qualified</td><td>{qualified_count}</td></tr>
<tr><td>On hold</td><td>{commission_on_hold}</td></tr>
<tr><td>Available</td><td>{commission_available}</td></tr>
<tr><td>Paid out</td><td>{commission_paid}</td></tr>
</table>
<p>Your link: <code>{referral_link}</code></p>
<p>{commission_rule}</p>`,
    buttons: [
      [{ text: "Copy link", copy_text: "{referral_link}", icon_key: "referral" }],
      [
        { text: "Rewards", callback_data: "ref:history" },
        { text: "Leaderboard", callback_data: "lb:home", icon_key: "leaderboard" },
      ],
      [{ text: "Menu", callback_data: "nav:home" }],
    ],
  },
  "signal.detail": {
    type: "rich",
    body: `<h3>{e:new_signal} Signal #{signal_id}</h3>
<p>XAUUSD · <b>{direction}</b> · {signal_status}</p>
<table bordered compact>
<tr><th>Level</th><th>Price</th></tr>
<tr><td>Entry</td><td>{entry_low} – {entry_high}</td></tr>
<tr><td>Stop loss</td><td>{sl}</td></tr>
<tr><td>TP1</td><td>{tp1}</td></tr>
<tr><td>TP2</td><td>{tp2}</td></tr>
<tr><td>TP3</td><td>{tp3}</td></tr>
</table>
<details><summary>Why this setup</summary><p>{strategy_name} · {timeframe}</p><p>{signal_timeline}</p></details>
<footer>Trading Gold carries risk. Signals are informational, not financial advice.</footer>`,
  },
  "performance.summary": {
    type: "rich",
    body: `<h3>{e:stats} Performance</h3>
<p>{period_label}</p>
<table bordered>
<tr><th>Metric</th><th>Value</th></tr>
<tr><td>Win rate</td><td>{win_rate}</td></tr>
<tr><td>Signals</td><td>{signal_count}</td></tr>
</table>`,
  },
  "leaderboard.referrals": {
    type: "rich",
    body: `<h3>{e:leaderboard} Referral leaderboard</h3>
<p>{leaderboard_rows}</p>`,
  },
  "calendar.today": {
    type: "rich",
    body: `<h3>{e:calendar} Calendar · {date}</h3>
<p>{timezone} · {calendar_source}</p>
<p>{event_rows}</p>`,
  },
  "news.latest": {
    type: "rich",
    body: `<h3>{e:news} Market news</h3>
<p>{news_sources}</p>
<p>{news_rows}</p>`,
  },
  "menu.help": {
    type: "rich",
    body: `<h3>{e:support} Help</h3>
<p>Use the buttons to move around. Commands also work anytime.</p>
<details><summary>/start</summary><p>Open the bot.</p></details>
<details><summary>/menu</summary><p>Main menu.</p></details>
<details><summary>/price</summary><p>Live Gold price.</p></details>
<details><summary>/signals</summary><p>Latest signals.</p></details>
<details><summary>/vip</summary><p>Membership.</p></details>
<details><summary>/referral</summary><p>Your invite link.</p></details>`,
  },
};

let changed = 0;
for (const message of catalog.messages) {
  const update = updates[message.key];
  if (!update) continue;
  message.type = update.type;
  message.body = update.body;
  if (update.buttons) message.buttons = update.buttons;
  changed += 1;
}
writeFileSync(path, `${JSON.stringify(catalog, null, 2)}\n`);
console.log(`updated ${changed} templates`);
