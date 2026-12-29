# Teles Fx V3 — Project Handoff

_Last updated: 29 Dec 2026, 8:20 PM IST · `main` at `43a0065` plus this commit_

> Read this whole file before touching code. Section 6 lists open bugs the owner reported from real screenshots. **Fix those first.**

## 1. What this is
**Teles Fx V3** (@TelesFxV3bot) is a premium, **chat-only** Telegram bot for XAUUSD (gold) signals and VIP memberships, built for **TELES ADS** (telesads.org).
- It uses new Telegram Bot API features: Rich Messages (`sendRichMessage` blocks: headings, Details, tables, quotes, Photo, Buttons, footer), styled buttons, premium custom emoji, and Telegram Stars payments.
- There is **no Mini App or Web App**. Everything happens in the chat.

## 2. Stack and infra
| Layer | What |
|---|---|
| Code | TypeScript, Next.js 16 API routes, React 19 |
| Telegram | grammY 1.48.1 (Bot API 10.5), webhook mode |
| Hosting | Vercel project `teles-fx-v3`, team `teles-ads`. The GitHub repo is connected: a push to `main` goes live, other branches only get a preview build. |
| Live | https://teles-fx-v3.vercel.app — webhook at `/api/telegram/webhook`, health at `/api/health` |
| DB | Supabase Postgres project `teles-fx-v3` (ref `bsqnzpuirspavrtfregv`); migrations live in `supabase/migrations/` (all applied up to `20261229010000`) |
| Scheduler | Supabase pg_cron job `teles-fx-market-tick` calls `/api/jobs/tick` every minute |
| Cards | satori + resvg / @napi-rs/canvas (and puppeteer-core + @sparticuz/chromium) |
| Tests | `npm run typecheck`, `npm test` (165 pass), `npm run test:e2e` (23 pass, incl. `tests/e2e/rich-audit.test.ts`) |
| Optional AI | OpenRouter / Groq free models, add-on only |
| Repo | https://github.com/dieagent/TelesFxV3, branch `main` |

### Telegram IDs (not secrets)
- Bot @TelesFxV3bot: id 9170219213
- Owner: 7049127887
- Signal channel "Teles Fx V3 CL": -1005915740391 (bot is admin)
- Owner log group "Teles Fx V3 GP": -1005813052240 (bot is admin)
- VIP channel: **not created yet**. The owner creates a private channel and adds the bot as admin; the bot detects it and confirms in DM (PR #17).

### Secrets (never commit, print, or paste them)
- The bot token is stored encrypted in Supabase (loaded once via `POST /api/telegram/bootstrap`).
- These are set on Vercel: `DATABASE_URL`, `OWNER_TELEGRAM_IDS`, `SIGNAL_CHANNEL_ID`, `OWNER_LOG_GROUP_ID`, the cron secret (also in Supabase Vault), and the optional AI keys.

## 3. Owner's hard rules
1. Talk to the owner in casual Hinglish.
2. Never depend on AI APIs. Everything must work with AI off.
3. Nothing hardcoded: cards, copy, menus, emoji and prices are DB-driven and owner-editable.
4. No manual steps for the owner, beyond pasting the token via a secure form and creating the VIP channel.
5. Never put everything on one screen. Navigation goes hub, then sub-menu, then deeper, with **Back + Home** on every screen.
6. Use only the new Rich Message blocks. Big headings only on Home and highlight moments.
7. A card or photo is **always one message** together with its text and buttons. Never send a standalone photo.
8. Keep the chat clean: edit in place and delete the previous bot message. Never delete receipts, invoices, VIP links, channel signals or owner logs.
9. No forum topics in private chat.
10. Use 10–12 rotating copy variants per situation, with `{e:key}` premium emoji.
11. Never show users "stale", "not stored", "undefined", "null", "—", raw ISO, raw `{e:}`, or placeholder zeros. Times are in IST; gold prices use 2 decimals.
12. Commit often to `main`.

## 4. Current business state
- VIP costs **1 Star / 30 days (TEST)**. Referral is 10% (but see bug 6.4: the leaderboard card shows 25%/10%). Minimum payout is 1 Star. **The owner still has to give real prices.**
- Premium emoji in channel posts: `/channelemoji test` (owner, private chat) sends one test post to the channel; `/channelemoji on` or `off` switches forwarding from the owner's chat. Default is off.
- Channel posts (owner panel, Settings, Channel posts): early close post, weekly results card and VIP teaser. The owner asked for all three to be on (30 Dec); the tick switches each one on a single time, and a later turn off in the panel stays off. None goes out while publication is off. The teaser needs a confirmed VIP channel and a VIP price, and is posted in the public channel only for markets that VIP alone gets. No migration was needed.
- Closing a running signal in the panel records the live gold price as its result, so it counts in the stats.
- Signal publication is **OFF / manual**. The owner panel Home has a ▶️ Start / ⏸ Pause automation toggle.

## 5. What exists (on `main`)
- Signal engine (analysis, quality gate, lifecycle, monitor, stats, backtest).
- Stars membership: VIP access and expiry, referrals, commission ledger.
- Rich-message UI. Hubs: Home → Signals / Market (Live, Chart M5–D1, Calendar, Market Mood) / VIP / Me (stats) / Academy / Support.
- Premium emoji system: 875 emojis from 4 packs, `emoji_map`, resolver `src/lib/emoji/resolve.ts`.
- Copy library with `renderRich(sectionKey, data)`; about 816 enabled variants.
- Live TP/SL progress bar, personal Me stats, Market Mood (PR #15). Fuller screens (PR #16).
- Owner panel `/panel` with rich hubs: stats Home, Signals, Broadcast, Users, Settings, Stats, Logs & health, confirm steps, Start/Pause automation.
- 11 v5 cards with `/cardpreview all`, Academy/Support content, `docs/OWNER_GUIDE.md` (PR #18).
- VIP channel automation (auto-detect, one-time invites, 3-day/1-day reminders, kick on expiry) and a callback audit (PR #17).
- e2e rich-audit, which walks every command and button and fails on legacy keyboards and leak words.

## 6. OPEN BUGS — owner reported these from real screenshots on 29 Dec. Fix them first.
The automated tests pass, but **the real Telegram rendering is bad**. Verify visually in Telegram, not only with tests.

### 6.1 Buttons
- **Double emoji on every button.** The premium icon (`icon_custom_emoji_id`) is shown **and** a unicode emoji is also left in the label, e.g. "📈🚀 Signals", "👑👑 VIP", "⚙️⚙️ Owner panel", "↩️➡️ Back". The label must keep only one: either the icon or a unicode emoji, never both. Check the button styling step (`src/copy/blocks.ts`, `renderRich`, the nav button styler).
- Icons are mismatched or random (e.g. 🧠 on Academy, ➡️ on Back). Icon mapping needs a curated per-button key in `emoji_map`.
- Some buttons have no icon while their neighbours do. Make this consistent.
- Home and Back button styles look inconsistent across screens.

### 6.2 Cards (satori/resvg renders)
- **VIP member card** (`vip_member`): the member name/line renders as **tofu boxes** (missing glyphs, so the font doesn't cover the characters). Bundle a font with full coverage and never render the raw Telegram name without a fallback. The ID line under it is tiny and unreadable.
- Cards show **sample/zero data** to users: "+0 pips", "-0 Pips down", "0", "Waiting", ids like "TFX-WAIT", entry = exit, "Example data for design review only". Cards must show real data, or not be sent at all for that state.
- Large **empty space** on milestone, summary, leaderboard (one row and a big blank area), and profile (a small mascot in an empty pale card). Tighten the layouts.
- The leaderboard row overflows past the right edge of the card.
- The profile and character cards use a pale mint background that clashes with the dark gold brand of the other cards.
- The leaderboard says "Direct reward 25% / second level 10%", which doesn't match the DB referral setting (10%). It must read from the DB.

### 6.3 Charts
- Charts are a plain area/line spark, not a real trading chart. The owner wants proper **candlestick** charts with axes and price labels, the current price line, and S/R levels marked, per timeframe.
- The live price card's 24h range and its chart look disconnected. The chart has no time or price axes.

### 6.4 Screens and chat cleanliness
- Market session notices ("Asia + London is open", "London is open", ...) arrive as **separate plain messages** that pile up in the chat. They must be rich, respect per-user notification settings, and replace or delete the previous notice.
- Tables use generic "Field | Value" headers. Use meaningful headers, or no header row.
- Owner preview messages say "Owner preview. Drafts stay unpublished until /cardsave X" and pile up. Previews should be one navigable gallery message (Next/Prev) that edits in place.
- Home screen text is crowded on top of the date line (overlapping header) and has a duplicated clock icon.

## 7. Deploy notes
- The box used for this work had no git push auth. Commits were pushed via cloud agents applying `git format-patch` output.
- Deploys went through the Vercel API (upload files, then create deployment, target production). The Vercel CLI also works if logged in: `vercel --prod` from the repo root, linked to `teles-ads/teles-fx-v3`.
- After deploy, check `/api/health` (200, `ok: true`) and the webhook.
- Owner previews: `/cardpreview all`, and the preview routes `src/app/api/telegram/preview-*` (auth with the cron secret).

## 8. Next steps, in order
1. Fix §6.1 (double emoji and button icons) and verify in real Telegram.
2. Fix §6.2 cards: fonts, real data only, layouts, consistent dark gold theme.
3. Replace the line charts with candlestick charts (§6.3).
4. Fix §6.4 (session notices, tables, preview gallery, Home header).
5. Get real prices from the owner and set them in the DB.
6. Owner creates the VIP channel and adds the bot as admin. Test invite and expiry end to end with a real Stars payment.
7. Turn on automation only when the owner says so.

## 9. Useful paths
- Nav and screens: `src/lib/nav/{present,screens}.ts`. Bot: `src/lib/bot/bot.ts`. Transport: `src/lib/telegram/transport.ts`.
- Rich copy: `src/copy/**` (`renderRich`, `blocks.ts`). Copy tables: `copy_variants`, `copy_rotation`.
- Emoji: `emoji_library`, `emoji_map`, `src/lib/emoji/resolve.ts`.
- Cards: `src/lib/cards/**`, `src/app/api/cards/*`, `card_templates` table, `/cardedit` `/cardpreview` `/cardsave`.
- Owner panel: `src/owner-panel/**`. Jobs: `src/lib/jobs/tick.ts`.
- Docs: `docs/01–13*.md`, `docs/OWNER_GUIDE.md`.

## Multi-market release (30 Dec 2026)

- Markets live in `src/lib/market/instruments.ts`. The owner starts both channels in /panel > Markets; until then only gold runs, as before.
- `src/lib/jobs/markets.ts` handles every market except gold: one quote per tick, one analysis per closed M5 candle.
- Profit per signal (`src/lib/signals/profit.ts`) is calculated from recorded levels and is not a real account.
- Session cards and news alerts: `src/notifications/channel-alerts.ts`. The Pause button stops them too.
- No test or sample text goes to a channel (`assertRealPost`). The only exception is the owner's single VIP test round.
- The owner asked for every strategy (30 Dec): the tick set `reward_check_target` to tp2 a single time. Accuracy in /panel is split by channel, strategy and chart, with the number of decided signals beside each figure.
