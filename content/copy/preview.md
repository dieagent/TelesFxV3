# Teles Fx V3 · Preview of 15 standout templates

Rendered roughly as the messages read in Telegram. Formatting tags are removed here; in Telegram, bold, italic, code blocks, quotes and spoilers show as styled text. Every placeholder in braces is filled at send time from live data or settings. Nothing below is a real stat or price.

Button rows are shown as [ Label ]. Callback ids are listed under each example.

## 1. `onboarding.welcome` · text

~~~text
⚜️ TELES FX V3
Gold signals. Clean levels. Zero noise.

Welcome, {first_name} 👋

You just stepped into a focused XAUUSD desk built for traders who want structure:
❝ • Live Gold market and real chart images
• Signals with clear entry, stop loss and targets
• Economic calendar and market news
• VIP membership, referrals and rewards
Before we start, pick your language and read the risk note. It takes a few seconds.

[ 🌐 Language ]  [ ⚠️ Risk note ]
[ 🚀 Get started ]
~~~
Callbacks: `set:lang`, `legal:risk`, `ob:start`

## 2. `onboarding.risk_ack` · text

~~~text
⚠️ Risk disclosure

Please read this before using Teles Fx V3.
❝ [expandable quote] Trading Gold (XAUUSD) and other leveraged products involves a high level of risk and may not be suitable for everyone. You can lose part or all of the money you trade.

Signals, analysis, charts and commentary from Teles Fx V3 are informational only. They are not financial, investment or trading advice, and they are not a recommendation to buy or sell anything.

Past results do not predict future results. No signal, strategy or tool can guarantee a profit or prevent a loss.

You are responsible for your own decisions. Only trade money you can afford to lose, and consider speaking with a licensed adviser.
Tap I understand to continue.

[ ✅ I understand ]
[ ✖️ Not now ]
~~~
Callbacks: `ob:risk:accept`, `ob:risk:decline`

## 3. `menu.main` · text

~~~text
⚜️ TELES FX V3 · Main menu

Hey {first_name}, what are we looking at?
❝ XAUUSD {price} · {market_status}
Membership: {membership_status}

[ 📈 Live Market ]  [ 🕯 Charts ]
[ 🎯 Signals ]  [ 📊 Performance ]
[ 🗓 Calendar ]  [ 📰 News ]
[ 💎 VIP ]  [ 🤝 Referrals ]
[ 👤 Profile ]  [ 🏆 Leaderboard ]
[ 🔔 Alerts ]  [ 🎓 Academy ]
[ ⚙️ Settings ]  [ 💬 Support ]
~~~
Callbacks: `mkt:live`, `cht:menu`, `sig:list`, `perf:home`, `cal:today`, `news:latest`, `vip:home`, `ref:home`, `pro:home`, `lb:home`, `alr:home`, `aca:home`, `set:home`, `sup:home`

## 4. `market.live_price` · caption · photo caption under card

_[ card image ]_

~~~text
🥇 XAUUSD · Live

Price: {price}
Bid {bid} · Ask {ask} · Spread {spread}
Change: {change} ({change_pct})

Session: {session}
Updated {updated_at} · Source: {data_source}

[ 🔄 Refresh ]  [ 🕯 Chart ]
[ 🗓 Calendar ]  [ 🏠 Menu ]
~~~
Callbacks: `mkt:refresh`, `cht:menu`, `cal:today`, `nav:home`

## 5. `market.snapshot` · text

~~~text
🥇 XAUUSD market snapshot

Price    {price}
Bid      {bid}
Ask      {ask}
Spread   {spread}
Day high {day_high}
Day low  {day_low}
Change   {change} ({change_pct})
Session: {session} · Market: {market_status}
Updated {updated_at} · Source: {data_source}

[ 🔄 Refresh ]  [ 🕯 Chart ]
[ 📐 Levels ]  [ 🏠 Menu ]
~~~
Callbacks: `mkt:refresh`, `cht:menu`, `mkt:levels`, `nav:home`

**Rich Message version (sendRichMessage):**

~~~text
🥇 XAUUSD market snapshot
│ Field    │ Value                   │
├──────────┼─────────────────────────┤
│ Price    │ {price}                 │
│ Bid      │ {bid}                   │
│ Ask      │ {ask}                   │
│ Spread   │ {spread}                │
│ Day high │ {day_high}              │
│ Day low  │ {day_low}               │
│ Change   │ {change} ({change_pct}) │
│ Session  │ {session}               │
│ Market   │ {market_status}         │
— Updated {updated_at} · Source: {data_source}

[ 🔄 Refresh ]  [ 🕯 Chart ]
[ 📐 Levels ]  [ 🏠 Menu ]
~~~

## 6. `signal.new` · caption · photo caption under card

_[ card image ]_

~~~text
🎯 NEW SIGNAL · #{signal_id}
🥇 XAUUSD · {direction_icon} {direction}

Entry   {entry_low} – {entry_high}
SL      {sl}
TP1     {tp1}
TP2     {tp2}
TP3     {tp3}
Risk / reward: {risk_reward} · Timeframe: {timeframe}
Published {published_at} · Valid until {valid_until}
❝ [expandable quote] {analysis_note}
⚠️ Trading Gold carries risk. Signals are informational, not financial advice, and results are never guaranteed.

[ 🕯 Chart ]  [ 📄 Details ]
[ ⚠️ Risk note ]
~~~
Callbacks: `sig:chart:{signal_id}`, `sig:view:{signal_id}`, `legal:risk`

**Rich Message version (sendRichMessage):**

~~~text
🎯 New signal · #{signal_id}
🥇 XAUUSD · {direction_icon} {direction}
│ Level     │ Price                      │
├───────────┼────────────────────────────┤
│ Entry     │ {entry_low} – {entry_high} │
│ Stop loss │ {sl}                       │
│ TP1       │ {tp1}                      │
│ TP2       │ {tp2}                      │
│ TP3       │ {tp3}                      │
Risk / reward: {risk_reward} · Timeframe: {timeframe}
▸ Analysis note  (tap to expand)
    {analysis_note}
— ⚠️ Trading Gold carries risk. Signals are informational, not financial advice, and results are never guaranteed.

[ 🕯 Chart ]  [ 📄 Details ]
[ ⚠️ Risk note ]
~~~

## 7. `signal.tp1_hit` · caption · photo caption under card

_[ card image ]_

~~~text
✅ TP1 HIT · Signal #{signal_id}

🥇 XAUUSD · {direction_icon} {direction}
TP1 reached at {tp1}
Move from entry: {pips_moved} pips

Next targets: TP2 {tp2} · TP3 {tp3}
{hit_at}

[ 📄 Details ]  [ 📊 Performance ]
~~~
Callbacks: `sig:view:{signal_id}`, `perf:home`

## 8. `signal.sl_hit` · caption · photo caption under card

_[ card image ]_

~~~text
🛑 STOP LOSS HIT · Signal #{signal_id}

🥇 XAUUSD · {direction_icon} {direction}
Stop loss reached at {sl}
Move from entry: {pips_moved} pips

Signal closed.
{hit_at}
❝ Losses are part of trading. Respect the stop and protect your capital.

[ 📄 Details ]  [ 📊 Performance ]
~~~
Callbacks: `sig:view:{signal_id}`, `perf:home`

## 9. `performance.summary` · caption · photo caption under card

_[ card image ]_

~~~text
📊 Performance · {period_label}

Signals closed  {signals_closed}
TP hit          {tp_count}
SL hit          {sl_count}
Breakeven       {breakeven_count}
Win rate        {win_rate}
Net pips        {net_pips}
Updated {updated_at}. Includes every closed signal in the period.
❝ Past performance does not guarantee future results.

[ 24H ]  [ 7D ]  [ 30D ]  [ All ]
[ 📋 Breakdown ]  [ 🕘 History ]
[ 🏠 Menu ]
~~~
Callbacks: `perf:p:24h`, `perf:p:7d`, `perf:p:30d`, `perf:p:all`, `perf:breakdown`, `sig:history`, `nav:home`

**Rich Message version (sendRichMessage):**

~~~text
📊 Performance · {period_label}
│ Metric         │ Value             │
├────────────────┼───────────────────┤
│ Signals closed │ {signals_closed}  │
│ TP hit         │ {tp_count}        │
│ SL hit         │ {sl_count}        │
│ Breakeven      │ {breakeven_count} │
│ Win rate       │ {win_rate}        │
│ Net pips       │ {net_pips}        │
— Updated {updated_at}. Includes every closed signal in the period. Past performance does not guarantee future results.

[ 24H ]  [ 7D ]  [ 30D ]  [ All ]
[ 📋 Breakdown ]  [ 🕘 History ]
[ 🏠 Menu ]
~~~

## 10. `leaderboard.referrals` · caption · photo caption under card

_[ card image ]_

~~~text
🏆 Referral leaderboard · {period_label}

{leaderboard_rows}

Your rank: {rank}
Ranked by qualified referrals in the period.

[ 7D ]  [ 30D ]  [ All ]
[ 🤝 My link ]  [ 🏠 Menu ]
~~~
Callbacks: `lb:p:7d`, `lb:p:30d`, `lb:p:all`, `ref:link`, `nav:home`

**Rich Message version (sendRichMessage):**

~~~text
🏆 Referral leaderboard · {period_label}
│ Rank   │ Member         │ Referrals        │
├────────┼────────────────┼──────────────────┤
│ {rank} │ {display_name} │ {referral_count} │
— Ranked by qualified referrals in the period.

[ 7D ]  [ 30D ]  [ All ]
[ 🤝 My link ]  [ 🏠 Menu ]
~~~

## 11. `vip.overview` · text

~~~text
💎 TELES FX VIP

The full Gold signal desk, inside Telegram.
❝ • All VIP signals with entry, SL and targets
• Private VIP channel with live updates
• Signal charts and detailed analysis notes
• Priority support
Your status: {membership_status}

[ 💎 View plans ]  [ 📋 Benefits ]
[ 📊 Performance ]  [ 🏠 Menu ]
~~~
Callbacks: `vip:plans`, `vip:benefits`, `perf:home`, `nav:home`

**Rich Message version (sendRichMessage):**

~~~text
💎 TELES FX VIP
The full Gold signal desk, inside Telegram.
• All VIP signals with entry, SL and targets
• Private VIP channel with live updates
• Signal charts and detailed analysis notes
• Priority support
Your status: {membership_status}
— ⚠️ Trading Gold carries risk. Signals are informational, not financial advice, and results are never guaranteed.

[ 💎 View plans ]  [ 📋 Benefits ]
[ 📊 Performance ]  [ 🏠 Menu ]
~~~

## 12. `payment.success` · caption · photo caption under card

_[ card image ]_

~~~text
✅ Payment received

Thank you, {first_name}. Your {plan_name} membership is active.
❝ Paid: {stars_price} ⭐
Valid until: {expires_at}
Reference: {payment_ref}
Your VIP channel invite is next.

[ 🔗 Join VIP channel ]  [ 💎 My VIP ]
[ 🏠 Menu ]
~~~
Callbacks: `vip:channel`, `vip:status`, `nav:home`

## 13. `referral.hub` · text

~~~text
🤝 Referrals & rewards

Invite traders and earn a commission when they buy an eligible membership.
❝ Invited: {referral_count}
Qualified: {qualified_count}
On hold: {commission_on_hold} ⭐
Available: {commission_available} ⭐
Paid out: {commission_paid} ⭐

[ 🔗 My link ]  [ 📒 Rewards ]
[ 💸 Request payout ]  [ 🏆 Leaderboard ]
[ 📜 Rules ]  [ 🏠 Menu ]
~~~
Callbacks: `ref:link`, `ref:history`, `ref:payout`, `lb:home`, `ref:rules`, `nav:home`

**Rich Message version (sendRichMessage):**

~~~text
🤝 Referrals & rewards
Invite traders and earn a commission when they buy an eligible membership.
│ Item      │ Value                    │
├───────────┼──────────────────────────┤
│ Invited   │ {referral_count}         │
│ Qualified │ {qualified_count}        │
│ On hold   │ {commission_on_hold} ⭐   │
│ Available │ {commission_available} ⭐ │
│ Paid out  │ {commission_paid} ⭐      │
[ 🔗 My link ]  [ 💸 Request payout ]
~~~

## 14. `admin.signal_review` · caption · photo caption under card

_[ card image ]_

~~~text
🧐 Review signal #{signal_id}
🥇 XAUUSD · {direction_icon} {direction}

Entry   {entry_low} – {entry_high}
SL      {sl}
TP1     {tp1}
TP2     {tp2}
TP3     {tp3}
R/R     {risk_reward}
Strategy: {strategy_name} · Timeframe: {timeframe}
Checks: {validation_status}
❝ [expandable quote] {analysis_note}

[ ✅ Approve ]  [ ❌ Reject ]
[ ✏️ Edit levels ]  [ 🕯 Chart ]
[ 🎯 Queue ]
~~~
Callbacks: `adm:sig:ok:{signal_id}`, `adm:sig:no:{signal_id}`, `adm:sig:edit:{signal_id}`, `sig:chart:{signal_id}`, `adm:sig:queue`

**Rich Message version (sendRichMessage):**

~~~text
🧐 Review signal #{signal_id}
🥇 XAUUSD · {direction_icon} {direction}
│ Level         │ Price                      │
├───────────────┼────────────────────────────┤
│ Entry         │ {entry_low} – {entry_high} │
│ Stop loss     │ {sl}                       │
│ TP1           │ {tp1}                      │
│ TP2           │ {tp2}                      │
│ TP3           │ {tp3}                      │
│ Risk / reward │ {risk_reward}              │
│ Strategy      │ {strategy_name}            │
│ Checks        │ {validation_status}        │
▸ Analysis note  (tap to expand)
    {analysis_note}
[ ✅ Approve ]  [ ❌ Reject ]
~~~

## 15. `legal.risk_disclaimer` · text

~~~text
⚠️ Risk disclaimer

❝ [expandable quote] Trading involves substantial risk. Gold (XAUUSD) and leveraged products can move quickly, and you may lose part or all of the money you trade.

Teles Fx V3 provides market information, charts, analysis and trade signals for informational and educational purposes only. Nothing here is financial, investment, legal or tax advice, or a personal recommendation to buy or sell any instrument.

No outcome is guaranteed. Past performance, win rates and previous signals do not guarantee future results. Your results depend on your own decisions, execution, broker conditions, spread and slippage.

Only trade with money you can afford to lose. Consider getting advice from a licensed financial adviser before trading.
Version {disclaimer_version} · Updated {updated_at}

[ ✅ I understand ]  [ 🏠 Menu ]
~~~
Callbacks: `ob:risk:accept`, `nav:home`

**Rich Message version (sendRichMessage):**

~~~text
⚠️ Risk disclaimer
❝ [expandable quote]
┃ Trading involves substantial risk. Gold (XAUUSD) and leveraged products can move quickly, and you may lose part or all of the money you trade.
┃ Teles Fx V3 provides market information, charts, analysis and trade signals for informational and educational purposes only. Nothing here is financial, investment, legal or tax advice, or a personal recommendation to buy or sell any instrument.
┃ No outcome is guaranteed. Past performance, win rates and previous signals do not guarantee future results. Your results depend on your own decisions, execution, broker conditions, spread and slippage.
┃ Only trade with money you can afford to lose. Consider getting advice from a licensed financial adviser before trading.
— Version {disclaimer_version} · Updated {updated_at}

[ ✅ I understand ]  [ 🏠 Menu ]
~~~
