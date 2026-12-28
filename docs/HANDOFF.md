# Teles Fx V3 — Project Handoff

_Last updated: 29 Dec 2026, 5:15 AM IST_

## 1. What we are building
**Teles Fx V3** (@TelesFxV3bot) is a premium, **chat-only Telegram bot** for XAUUSD (gold) signals and VIP memberships, made for **TELES ADS** (telesads.org, X @TelesAdsx).
- It uses advanced, new Telegram Bot API features: **Rich Messages** (`sendRichMessage` blocks such as headings, Details, tables, quotes, Photo, Buttons and footer), styled buttons, premium custom emoji, and Telegram Stars payments.
- **There is NO Mini App or Web App.** Everything happens inside the chat.
- The owner gave full creative freedom: go beyond the brief with extra sections, buttons and features.

## 2. Stack
| Layer | What |
|---|---|
| Language/framework | TypeScript, Next.js 16 (API routes), React 19 |
| Telegram | grammY 1.48.1 (Bot API 10.5), webhook mode |
| Hosting | Vercel, project `teles-fx-v3` on team `teles-ads` (hobby), deployed with the **Vercel CLI** (not a git integration) |
| Live URL | https://teles-fx-v3.vercel.app — webhook `/api/telegram/webhook`, health `/api/health` |
| Database | Supabase Postgres, project `teles-fx-v3` (ref `bsqnzpuirspavrtfregv`), via `DATABASE_URL`, with migrations in `supabase/migrations/` |
| Scheduler | Supabase **pg_cron** job `teles-fx-market-tick`, which calls `/api/jobs/tick` every minute |
| Cards/images | satori + resvg / @napi-rs/canvas (and puppeteer-core + @sparticuz/chromium) for the PNG cards |
| Validation/tests | zod, vitest (`npm test`), `npm run typecheck`, e2e harness (PR #10) |
| Optional AI | OpenRouter and Groq free models, **optional only** |
| Repo | https://github.com/dieagent/TelesFxV3, integration branch **`main`** |

### Telegram IDs (not secrets)
- Bot: @TelesFxV3bot (id 9170219213)
- Owner: Telegram user 7049127887
- Signal channel "Teles Fx V3 CL": -1005915740391 (bot is admin)
- Owner log group "Teles Fx V3 GP": -1005813052240 (bot is admin, not a forum)

### Secrets (never commit, print or paste in chat)
- `TELEGRAM_BOT_TOKEN`: the owner keeps it. It was loaded once via `POST /api/telegram/bootstrap` (self-authenticates with getMe and stores the token encrypted in Supabase).
- On Vercel: `DATABASE_URL`, `OWNER_TELEGRAM_IDS`, `SIGNAL_CHANNEL_ID`, `OWNER_LOG_GROUP_ID`, the cron secret, and the optional AI keys.

## 3. Owner's hard rules (do not break these)
1. **Talk to the owner in casual Hinglish**, matching his chatty style.
2. **The system never depends on AI APIs.** Every core flow must work with AI off.
3. **Nothing hardcoded.** Cards, copy, menus, emoji and prices are DB-driven and owner-editable.
4. **No manual steps for the owner.** He only provides the token through a secure form.
5. **Never put everything on one screen.** Use hubs, then sub-menus, then deeper buttons, with **Back and Home** on every screen.
6. **Use Rich Messages heavily**: collapsible Details, headings, tables, quotes and dividers. Use only the NEW rich blocks, not old parse_mode formatting.
7. **Big headings/text ONLY on Home and highlight moments.** Everything else is compact, with detail tucked into Details blocks.
8. **A card or photo is ALWAYS one message with its text and buttons** (rich Photo plus Buttons blocks, or photo plus caption plus markup; use `editMessageMedia` when navigating). Never a standalone photo.
9. **Clean chat:** edit in place, and delete the previous bot message when a new one is sent. Never delete receipts, invoices, VIP links, channel signals or owner logs.
10. **No forum topics in private chat.** Reply in the same thread.
11. **10–12 rotating text variants per situation** (don't repeat the last ~4 per chat), using **premium emoji pools** from the owner's imported packs (`{e:key}` tokens).
12. Never show users `stale`, `undefined`, `null`, em-dash placeholders or raw ISO times. Use human IST times and 2-decimal gold prices.
13. Commit and push often to `main`.

### Card ratios and picks (v5 final)
- 16:9 cards: TP **B**, SL **A**, new signal **C**, live price **B (green)**, performance **A**.
- 1:1 cards: summary **B**, VIP **A**, profile **A**, milestone **B**. 4:5 cards: character **C**, leaderboard **A**.
- Mascot cast: Aurel (main hero, golden lynx), Bruno (bull), Bram (bear), Kairo (whale), Pip (owl).

### Test business values (temporary)
VIP costs 1 Star for 30 days, one-off is 1 Star, referral is 10%, hold is 0 days, minimum payout is 1 Star. Signal publication is **OFF** (manual mode).

## 4. Done ✅ (all on `main`)
- Research playbook (`docs/`, Telegram advanced API playbook) and a 339-message copy library.
- Signal engine: XAUUSD analysis, quality gate, lifecycle, monitor, stats and backtest (PR #2).
- Membership: Stars payments, VIP access and expiry, referrals, commission ledger (PR #3).
- Secure token bootstrap; webhook is live; owner DM and log group "bot online" verified (PR #4).
- Rich Message UI, premium emoji pack importer (`/emojipack`, `/emojiset`, `/emojis`, auto-import on sending a custom emoji), and the raw-newline rendering fix (PR #5).
- DB holds **875 premium emojis from 4 packs, 245 emoji-vibe mappings across 53 keys**, and a variant rotation engine.
- Private-chat topics disabled; replies stay in the same thread.
- Hub navigation redesign: Home with a smart CTA plus Signals / Market / VIP / Me hubs, Academy and Support, in-place screens, and v5 cards (PR #6).
- Market data hardening: fallback feeds, live/delayed/market_closed status, day high/low/change, 2-decimal prices, IST formatter, this-week calendar, consistent timeframes M5–D1, and Market Mood view models (PR #7).
- Owner panel `/panel`: stats, signal create/approve/publish, broadcast composer, settings editors, user VIP/ban management, plus per-user notification settings (PR #8).
- Integration of market and panel into the hub screens, deployed (PR #9).
- **Rich-text copy library: 804 templates, 67 situations × 12 variants**, including all signal texts and summaries, via `renderRich(sectionKey, data)` (PR #11, merged).
- Card editor commands: `/cardedit`, `/cardpreview`, `/cardsave`, `/carddiscard`, `/setloggroup`, plus the dashboard at `/dashboard/cards`.

## 5. In progress 🔄 (as of this handoff)
- **Deploy and live preview of the rich-text library** (Home, VIP, new signal, TP hit, daily summary) to the owner.
- **UI bug sweep** from the owner's screen recording:
  - Live Market, Chart and Calendar sent a standalone photo and then a separate text with buttons. These must be merged into one message.
  - Old menus piled up. Navigation must edit or delete instead.
  - Deep screens were missing Back.
  - Users saw "stale", "—" placeholders and raw ISO times.
  - The calendar title had the wrong date.
  - The TF switcher dropped M30/H4.
  - The "I didn't catch that" message cluttered the chat (needs to be friendly and auto-delete).
- **QA e2e harness** (PR #10, open): walks every command and button and asserts the rules above. It writes BUGS.md. Merge it, then fix everything it lists.
- Send the 11 v5 card previews (BM-3) and a demo of rotated TP-hit and welcome variants (BM-9) to the owner.

## 6. Pending / next ⏳
- Premium extras: live TP/SL progress bar inside signal screens, personal stats in Me, and wiring up the Market Mood screen.
- Full button audit: no dead or duplicate callbacks; send ReplyKeyboardRemove once; old buttons open a fresh screen.
- **VIP channel** is not created yet. It needs the bot as admin with invite and ban rights, for auto invite links and kicking on expiry.
- **Real prices and commission** must be set before charging real users. Decide when to turn signal publication ON.
- Owner hasn't confirmed whether HTML widgets are OK.
- Close the stale PR #5 (already contained in main).

## 7. Useful paths and commands
- `npm test`, `npm run typecheck`, `npm run backtest`, and the e2e command `npm run test:e2e` (after PR #10).
- API routes: `src/app/api/telegram/{webhook,bootstrap,setup,preview-*}`, `src/app/api/jobs/tick`, `src/app/api/cards/*`.
- Copy: `content/copy/`, `src/copy/**` (renderRich), `copy_variants` / `copy_rotation` tables.
- Emoji: the `emoji_library` and `emoji_map` tables, and `src/lib/emoji/resolve.ts`.
- Docs: `docs/01–13*.md` (architecture, schema, strategy, navigation, security and more).

---

## 8. Handoff prompt (paste this into the new AI)

```
You are taking over "Teles Fx V3", a premium chat-only Telegram XAUUSD signals + VIP bot for my agency TELES ADS.
Repo: https://github.com/dieagent/TelesFxV3 (work on `main`; commit + push often).
Stack: TypeScript, Next.js 16 API routes, grammY 1.48.1 (Bot API 10.5 Rich Messages), Vercel (project teles-fx-v3, team teles-ads, deploy with the Vercel CLI), Supabase Postgres + pg_cron (market tick every minute). Optional AI via OpenRouter/Groq only.
Live: https://teles-fx-v3.vercel.app (webhook /api/telegram/webhook, health /api/health). Bot @TelesFxV3bot.

First: read docs/HANDOFF.md and docs/01-13*.md, run `npm install && npm run typecheck && npm test`, check open PRs (#10 QA harness), and tell me in a few lines what's done vs pending.

HARD RULES:
- Talk to me in casual Hinglish, in my style.
- Never depend on AI APIs; everything works with AI off.
- Nothing hardcoded: cards, copy, menus, emoji and prices come from the DB and I can edit them.
- No manual steps for me. Never ask me to paste the bot token, IDs or passwords in chat. Never commit or print secrets.
- No Mini App. Chat only.
- Hubs, then sub-menus, then deeper buttons, with Back + Home on every screen. Never everything on one screen.
- Use ONLY the new Telegram Rich Messages blocks (Details, headings, tables, quotes, Photo, Buttons). Big headings only on Home and highlight moments.
- A card or photo is ALWAYS one message with its text and buttons (editMessageMedia when navigating). Never a separate photo.
- Clean chat: edit in place, and delete the previous bot message on a new one (except receipts, invoices, VIP links, channel signals and owner logs). No forum topics in private chat.
- 10-12 rotating variants per situation, with my premium emoji pools ({e:key}).
- Never show users "stale", "undefined", "—", or raw ISO times. Use IST and 2-decimal gold prices.

PENDING WORK (in order):
1) Merge QA PR #10, run the e2e harness, and fix every bug in BUGS.md.
2) Fix the UI bugs: standalone photos in Live Market / Chart / Calendar, piling menus, missing Back, stale/placeholder/ISO text, the calendar title, the TF switcher dropping M30/H4, and the noisy "I didn't catch that".
3) Live TP/SL progress bar in signals, personal stats in Me, and the Market Mood screen.
4) Send me previews in Telegram of all 11 v5 cards and the rich-text samples.
5) Help me set up the VIP channel (auto invite + kick on expiry), then set real prices before going live.
Deploy after each step and send me a short Hinglish update with what's live.
```
