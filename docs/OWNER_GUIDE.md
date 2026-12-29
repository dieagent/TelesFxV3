# Owner guide · Teles Fx V3

This is the handover guide for the bot owner. It has no secrets. Tokens, database URLs, and webhook secrets stay in the host settings, never in chat and never in git.

Teles Fx V3 is a chat-only Telegram desk for XAUUSD gold signals and VIP membership, built for TELES ADS. There is no Mini App. Everything happens in the bot chat.

## What the bot does

- Shows live gold price, charts, market mood, calendar, and news
- Publishes signal cards with entry, stop, and TP1 to TP3 after your approval, or automatically when automation is running
- Tracks TP and SL on open signals
- Sells VIP with Telegram Stars
- Runs referrals and commission from the prices you set
- Teaches gold basics in Academy and answers payment questions in Support
- Gives you an owner panel for stats, signals, broadcasts, users, settings, logs, and health

AI commentary is optional. Price, signals, payments, and menus work with AI off.

## User commands and hubs

| Command | What it opens |
|---|---|
| `/start` | Onboarding, then Home |
| `/menu` | Home |
| `/price` | Live gold price card |
| `/signals` | Signals hub |
| `/vip` or `/plans` | VIP hub or plans |
| `/referral` or `/referrals` | Referral link and rewards |
| `/academy` | Academy hub |
| `/support` or `/help` | Support hub |
| `/paysupport` | Payment support note |
| `/terms` | Terms text |
| `/settings` | Language, notifications, timezone |
| `/profile` | Profile card |
| `/panel` | Owner panel, owner only |

Home opens Signals, Market, VIP, Me, Academy, and Support. Every deeper screen has Back and Home. Cards arrive as one rich message with the photo, text, and buttons together.

Times are shown in IST. Gold prices use 2 decimals.

## Academy

Academy is a hub, then one lesson at a time:

- Gold trading basics
- How to read our signals: entry, SL, TP1 to TP3, R:R
- Risk management
- Sessions and news
- Glossary
- FAQ

Copy lives in the database (`desk_pages` and `copy_variants`). You can edit a lesson body in `desk_pages` or a rotating variant in Settings, Copy variants. Every lesson ends with a risk disclaimer. The desk does not give financial advice.

## Support

Support is a hub, then one topic:

- Contact and ticket flow
- Stars payment help
- Refund policy (`/paysupport`)
- Terms
- How VIP works

A ticket opens only when the user taps Open ticket, then they send the detail in the same chat.

## Owner panel tour

Open `/panel` or tap Owner panel on Home.

Home shows users, active VIP, Stars today, signals today, pending approvals, bot health, and the automation status.

### Start / Pause automation

The first button on panel Home is **Start automation** or **Pause automation**.

- Start asks you to confirm. After confirm, publication turns on, mode becomes auto, and the kill switch turns off. New signals that pass the quality checks post to the signal channel without a separate approve tap.
- Pause asks you to confirm. New automatic posts stop. Open signals keep being monitored and updated.
- If the kill switch is on, Home says automation is paused by the kill switch. Starting automation turns that switch off.

Leave automation paused until the signal channel is set and you are ready to go live.

### Signals

Signals hub: create a signal, pending approval, open signals, history.

- Create walks side, entry, stop, and targets, then saves for approval.
- Approve and publish asks you to confirm.
- Reject asks for a reason.
- You can edit levels or close an open signal. Close asks you to confirm.

Manual mode is the safe default: you approve each signal. Auto mode is what Start automation turns on.

### Broadcasts

Broadcast composer: write the text, optional announcement card, choose everyone / VIP / free, preview, then confirm send. Progress stays on its own screen.

### Users, VIP, ban

Users hub: search by Telegram id or username. Open a user to grant VIP, extend VIP, revoke VIP, ban, or unban. Ban and revoke ask you to confirm.

### Settings editors

Settings hub:

- Prices and plans: send the Stars price as a whole number
- Referral percent
- Card templates: `/cardpreview KIND`, `/cardedit KIND path value`, `/cardsave KIND`, `/carddiscard KIND`
- `/cardpreview all` sends all 11 v5 cards, each as one rich message
- Menu config
- Emoji vibe pools
- Copy variants for Academy, Support, and the rest of the desk
- Publication mode: manual or auto, publication on or off

v5 card locks:

- 16:9: TP B, SL A, new signal C, live price B (green), performance A
- 1:1: summary B, VIP A, profile A, milestone B
- 4:5: character C, leaderboard A

Mascots: Aurel the golden lynx is the hero. Bruno the bull, Bram the bear, Kairo the whale, and Pip the owl appear on the matching cards.

### Stats, logs, and health

Stats: users and VIPs, Stars revenue, signals and win rate, referrals.

Logs and health: bot health, recent actions, background jobs. Health shows database, market feed, gold mid, last tick, publication, mode, and kill switch.

## Set real prices

Test prices are not for real users.

1. Open `/panel` → Settings → Prices and plans.
2. Pick the plan and send the real Stars price as a whole number.
3. Set the referral percent.
4. Open VIP plans as a normal user and confirm the new price shows.
5. Keep publication and automation paused until you have checked one full test payment.

The bot will not invent a price. If a plan has no Stars price, checkout stays closed.

## Set up the VIP channel

1. Create a Telegram channel for VIP members.
2. Add @TelesFxV3bot as an admin with invite and ban rights.
3. The bot handles invite links after payment and removes access when VIP expires.

You do not paste member lists. If the channel is missing, VIP payment can still activate status, and the invite waits until the channel is ready.

Also keep the signal channel and the owner log group. The bot must stay admin in both.

## Go-live checklist

- [ ] Bot token is loaded through the secure bootstrap form, not pasted in chat
- [ ] Webhook and `/api/health` look healthy
- [ ] Signal channel exists and the bot is admin
- [ ] Owner log group exists and the bot is admin
- [ ] VIP channel exists and the bot is admin with invite and ban rights
- [ ] Real Stars prices and referral percent are saved
- [ ] `/cardpreview all` looks right
- [ ] Academy and Support pages read clearly
- [ ] One test Stars payment activates VIP
- [ ] Automation is still paused until you tap Start automation and confirm
- [ ] You know how to Pause automation if a bad signal would go out

## Troubleshooting

| What you see | What to do |
|---|---|
| Bot does not reply | Check `/api/health`, webhook, and that the token bootstrap succeeded. Do not paste the token into chat. |
| Price says market closed | Gold is in the daily break or weekend. The last real price stays on screen. |
| No signal today | Nothing passed the quality gate, or publication is paused. Check pending approval. |
| Automation will not start | Confirm the Start prompt. Check the signal channel is set and the bot is admin. |
| VIP paid but status is free | Wait a minute, then open VIP status. If it stays off, open Support with the payment time in IST. |
| VIP invite missing | Confirm the VIP channel exists and the bot is admin with invite rights. |
| Card looks old | `/cardpreview KIND` shows the draft. `/cardsave KIND` publishes it. |
| Copy still shows an old lesson | Edit `desk_pages` or the matching copy variant, then reopen the screen. |
| User sees a stuck menu | Ask them to send `/start`. Back and Home should be on every screen. |

Never commit secrets. Never ask anyone to paste the bot token, database URL, or webhook secret into Telegram.
