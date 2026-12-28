# Teles Fx V3: Advanced Telegram Bot API Implementation Playbook

Research date: 29 Dec 2026 (IST). Scope: a chat-only premium Telegram bot (no Mini App / Web App) for XAUUSD (Gold) signals, Telegram Stars membership, referrals and commissions. Stack: TypeScript, grammY, Next.js on Vercel serverless (webhook), Supabase.

## 0. Baseline facts (verified)

| Item | Finding | Source |
|---|---|---|
| Latest Bot API | **Bot API 10.5, 22 November 2026**. Confirmed on both the API page and the changelog. Before it: 10.4 (9 Nov 2026), 10.3 (24 Aug 2026), 10.2 (14 Jul 2026), 10.1 (11 Jun 2026), 10.0 (8 May 2026), 9.6 (3 Apr 2026), 9.5 (1 Mar 2026), 9.4 (9 Feb 2026), 9.3 (31 Dec 2025). | https://core.telegram.org/bots/api , https://core.telegram.org/bots/api-changelog |
| Library | `package.json` on branch `cursor/teles-fx-v3-foundation-e486` has `"grammy": "^1.48.1"`. npm `latest` is 1.48.1, which depends on `@grammyjs/types` 5.2.0. I checked the published type files: they include `sendRichMessage`, `sendRichMessageDraft`, `sendMessageDraft`, `sendWidget`, `setMySettings`, `BotFullInfo`, `EphemeralMessageParameters`, `editEphemeralMessageText`, `answerChatJoinRequestQuery`, `BotSubscriptionUpdated`, `answerGuestQuery`, `getManagedBotToken`, and the button fields `style`, `icon_custom_emoji_id`, `copy_text`, `disabled`. **grammY 1.48.1 covers Bot API 10.5.** | https://github.com/dieagent/TelesFxV3 (raw package.json), npm package tarballs |
| Framework | Next.js `^16.5.3`, Node `>=22`. The webhook is `src/app/api/telegram/webhook/route.ts`. | same |

grammY helpers worth knowing (from the 1.48.1 type files):
- `InlineKeyboard`: `.style()`, `.primary()`, `.success()`, `.danger()`, `.icon(customEmojiId)`, `.disabled(text)`, `.copyText(text, copyText)`. `Keyboard` (reply keyboard) has the same style and icon helpers.
- `webhookCallback(bot, "std/http", { secretToken, onTimeout, timeoutMilliseconds })`. The default timeout is 10 000 ms.
- API methods: `bot.api.sendRichMessage(chat_id, rich_message, other?)`, `bot.api.sendRichMessageEphemeralForCallback(callback_query_id, rich_message, other?)`, `bot.api.sendRichMessageDraft(chat_id, draft_id, rich_message, other?)`, `bot.api.sendMessageDraft(chat_id, draft_id, text, other?)`, `bot.api.sendWidget(chat_id, html, other?)`, `bot.api.setMySettings(other?)`, `bot.api.getMe()` (returns `BotFullInfo`).
- Context aliases: `ctx.replyWithRichMessage(...)`, `ctx.replyWithRichMessageDraft(...)`, `ctx.replyWithWidget(...)`.

### What the current branch already does (read from raw files)
- The webhook route checks `X-Telegram-Bot-Api-Secret-Token` against `TELEGRAM_WEBHOOK_SECRET`, but **only if the env var is set**. If it is missing, the check is skipped. It inserts `update_id` into `telegram_updates` with `on conflict do nothing` and returns 200 for duplicates. It calls `webhookCallback` with `timeoutMilliseconds: 25_000`.
- `src/app/api/telegram/setup/route.ts` calls `setWebhook` with `allowed_updates: ["message", "callback_query", "chat_member", "my_chat_member", "chat_join_request"]`. **`pre_checkout_query` is not in that list.** Telegram sends only the update types you list, so Stars checkouts would never reach the bot, and every payment would fail after the 10-second pre-checkout window. `subscription`, `purchased_paid_media` and `stopped_message_generation` are missing too. Fix this before testing payments.
- `src/lib/bot/bot.ts` already has `sendRichOrHtml()`, which tries `sendRichMessage({ html })` and falls back to `sendMessage` with `parse_mode: "HTML"`. It handles `message:successful_payment` and `message:refunded_payment`, but on this branch those handlers only write to the owner log. I found no `pre_checkout_query` handler on this branch. Other swarm branches may add one; only this branch was visible.
- `src/lib/owner-log.ts` already creates one forum topic per log category (`signals`, `members`, `payments`, `commissions`, `broadcasts`, `admin`, `ai`, `errors`, `health`) when the owner log group is a forum, and stores the thread ids in `owner_log_topics`.
- `src/lib/bot/keyboards.ts` already uses `.primary()`, `.success()` and `.danger()`.

---

## 1. Top 15 features ranked by impact for Teles Fx V3

| # | Feature | Why it matters here | Effort |
|---|---|---|---|
| 1 | **Webhook hardening + idempotency + correct `allowed_updates`** | Payments, memberships and commissions must never be double-applied or silently dropped. The current `allowed_updates` list drops `pre_checkout_query`. | S |
| 2 | **Stars invoices** (`sendInvoice` / `createInvoiceLink`, `pre_checkout_query`, `successful_payment`) | This is the revenue path. Test prices are 1 Star. | M |
| 3 | **Stars subscriptions + `BotSubscriptionUpdated` + `editUserStarSubscription`** | Recurring 30-day VIP membership, with cancel and failed-renewal handling. | M |
| 4 | **Rich Messages** (`sendRichMessage`: tables, headings, details, expandable quotes, buttons inside) | Signal sheets, performance reports, rate cards and leaderboards rendered natively in chat, with no image needed. | M |
| 5 | **Styled, disabled, copy-text and custom-emoji buttons** | Premium look. Copy buttons for referral links and wallet addresses. Disabled buttons for locked VIP items. | S |
| 6 | **Join requests** (`chat_join_request`, `approveChatJoinRequest`, optional join-request queries) | Controls who gets into the VIP channel and ties access to an active membership. | M |
| 7 | **Forum topics in the owner log group** | Already partly built. Keeps signals, payments, commissions and errors in separate threads. | S |
| 8 | **Private-chat topics + topic sidebar** (`setMySettings.has_topics_enabled`, `has_topic_sidebar`) | Separate threads for Signals, Membership, Referrals and Support inside the user's private chat. | M |
| 9 | **Refunds** (`refundStarPayment`, `refunded_payment`) + commission reversal | Needed for support and disputes. Must reverse referral commissions. | S |
| 10 | **Formatting entities**: HTML parse mode, expandable blockquote, spoiler, `date_time` | Cheap polish for every message. `date_time` shows signal and expiry times in each user's local timezone. | S |
| 11 | **Ephemeral messages and ephemeral button replies** | Private replies inside the community or support group, e.g. "My membership" or "My referral stats" without clutter. | M |
| 12 | **Streaming drafts** (`sendMessageDraft` / `sendRichMessageDraft`) | Live progress for slower jobs (chart render, AI brief). Optional, since AI is optional. | S |
| 13 | **Paid media** (`sendPaidMedia`, `purchased_paid_media`) | One-off paid premium analysis or chart packs without a subscription. | S |
| 14 | **HTML in-message widgets** (`sendWidget`, 10.4) | Interactive live-price or performance panels in the private chat. Production supports private chats only, and widgets cannot reach the network, so the bot has to push updates. | L |
| 15 | **Channel subscription invite links** (`createChatSubscriptionInviteLink`) | An alternative VIP model where Telegram itself bills channel access every 30 days. Pick either this or bot subscriptions, not both for the same perk. | M |

Next in line, lower impact: paid broadcasts (only once the user base is large), channel DMs and suggested posts, guest mode, message effects, `setMySettings`/`BotFullInfo` self-checks, business connections, bot-to-bot, managed bots, `force_reply`, member tags.

---

## 2. Rich Messages (Bot API 10.1, extended in 10.2, 10.3, 10.5)

**Methods and fields**
- `sendRichMessage` with required `rich_message: InputRichMessage`. Optional: `chat_id`, `message_thread_id`, `direct_messages_topic_id`, `ephemeral_message_parameters`, `reply_parameters`, `reply_markup`, `protect_content`, `disable_notification`, `allow_paid_broadcast`, `message_effect_id`, `suggested_post_parameters`, `business_connection_id`.
- `InputRichMessage`: **exactly one** of `html`, `markdown` or `blocks`. Optional `media` (`InputRichMessageMedia`, referenced from html/markdown as `tg://photo?id=...`, `tg://video?id=...`, `tg://document?id=...`, `tg://audio?id=...`), `is_rtl`, `skip_entity_detection`.
- Edit an existing message into rich content with `editMessageText` + `rich_message`. Ephemeral messages use `editEphemeralMessageText` + `rich_message`.
- Incoming rich messages arrive in `Message.rich_message` (`RichMessage.blocks`).

**Blocks available as `InputRichBlock*`**: Paragraph, SectionHeading, Preformatted, Footer, Divider, MathematicalExpression, Anchor, List (+ `InputRichBlockListItem`), BlockQuotation, **ExpandableBlockQuotation**, PullQuotation, Collage, Slideshow, **Table** (`is_bordered`, `is_striped`, `is_compact`), **Details** (`summary`, `blocks`, `is_open`), Map, Animation, Audio, Document, Photo, Video, VoiceNote, Thinking, **Buttons** (`InputRichBlockButtons`, 1-8 buttons per row, `align` left/center/right).

**Collapsible content**
- `<details><summary>Title</summary>…</details>`, or `<details open>` to start expanded. Block form: `{ type: "details", summary, blocks, is_open }`.
- `<blockquote expandable>` is an expandable block quotation. Since 10.5 its content is `blocks` (it can hold arbitrary blocks), not `text`.

**Buttons inside rich messages**
- Inline in text: `<tg-button type="callback_data" data="...">Label</tg-button>`. As a row: `<tg-button-row align="center">…</tg-button-row>`.
- `RichMessageButton` types: `url`, `callback_data` (1-64 bytes), `web_app` (not used, no Mini App), `login_url`, `switch_inline_query*`, `copy_text`, `disabled`.
- `style`: `danger`, `success`, `primary`, or `link`. **`link` is allowed only for callback buttons.**
- Button text may contain only plain text, custom emoji and date-time.

**Limits**
- Up to **32 768 UTF-8 characters** of text, counting custom-emoji alternatives and formula source.
- Up to **500 blocks**, counting nested blocks, list items, table rows, quotations and details.
- Up to **16 levels** of nesting.
- Up to **50 media attachments**.
- Up to **20 columns** in a table.
- Table cells can contain only inline formatting.
- Media blocks in markdown/html accept only HTTP(S) URLs, unless you use `tg://…?id=` with the `media` field.

**TypeScript (grammY), HTML form**
```ts
import type { Bot } from "grammy";

export async function sendSignalSheet(bot: Bot, chatId: number, s: {
  side: "BUY" | "SELL"; entry: string; sl: string; tps: string[]; issuedUnix: number; rationale: string;
}) {
  const rows = s.tps.map((tp, i) => `<tr><td>TP${i + 1}</td><td align="right"><code>${tp}</code></td></tr>`).join("");
  const html = `
<h2>XAUUSD · ${s.side} signal</h2>
<table bordered striped compact>
  <tr><th>Level</th><th align="right">Price</th></tr>
  <tr><td>Entry</td><td align="right"><code>${s.entry}</code></td></tr>
  <tr><td>Stop loss</td><td align="right"><code>${s.sl}</code></td></tr>
  ${rows}
</table>
<p>Issued <tg-time unix="${s.issuedUnix}" format="wDT">recently</tg-time></p>
<details><summary>Why this setup</summary><p>${s.rationale}</p></details>
<blockquote expandable>Risk disclosure: signals are educational and not financial advice…</blockquote>
<tg-button-row align="center">
  <tg-button type="callback_data" style="primary" data="sig:chart">Chart</tg-button>
  <tg-button type="copy_text" text="${s.entry}">Copy entry</tg-button>
</tg-button-row>`;
  return bot.api.sendRichMessage(chatId, { html });
}
```

**TypeScript, blocks form (typed, no HTML escaping needed for text)**
```ts
await bot.api.sendRichMessage(chatId, {
  blocks: [
    { type: "heading", text: "Performance · 30D", size: 2 },
    { type: "table", is_bordered: true, is_compact: true, cells: [
      [{ text: "Metric", is_header: true, align: "left", valign: "middle" }, { text: "Value", is_header: true, align: "right", valign: "middle" }],
      [{ text: "Win rate", align: "left", valign: "middle" }, { text: winRate, align: "right", valign: "middle" }],
    ] },
    { type: "details", summary: "Methodology", blocks: [{ type: "paragraph", text: methodology }] },
    { type: "buttons", align: "center", buttons: [
      { text: "7D", callback_data: "perf:7D", style: "primary" },
      { text: "30D", callback_data: "perf:30D" },
    ] },
  ],
});
```
(Checked against `@grammyjs/types` 5.2.0: `InputRichBlockSectionHeading` is `{ type: "heading", text, size }`, with `size` 1-6 where 1 is the largest.)

**Gotchas**
- Send exactly one of `html`, `markdown` or `blocks`.
- Escape user-provided text in the HTML form (`<`, `>`, `&`). Named entities are limited to `&lt; &gt; &amp; &quot; &apos; &nbsp; &hellip; &mdash; &ndash; &lsquo; &rsquo; &ldquo; &rdquo;`. Numeric entities all work.
- In Rich Markdown, markdown is not parsed inside block HTML tags other than `<details>`, `<tg-collage>` and `<tg-slideshow>`.
- Clients show an "Open this link?" confirmation before opening inline links.
- Callback buttons inside rich messages arrive as normal `callback_query` updates, so existing `bot.on("callback_query:data")` handlers work.
- Older clients may not render rich messages. The repo's fallback to `sendMessage` HTML is a sensible pattern. Keep it, but log the rich-message error instead of swallowing it, or real bugs stay hidden.
- Rich messages and the image cards solve different problems. Cards stay image-based (the user wants premium image cards). Use rich messages for text-heavy reports, tables and menus.

**Teles Fx use**: signal sheet with an Entry/SL/TP table, a 30D performance report, a membership rate card with Buy buttons, a referral leaderboard table, an economic calendar table, and Academy lessons with collapsible sections.

Sources: https://core.telegram.org/bots/api#rich-messages , https://core.telegram.org/bots/api#rich-message-formatting-options , https://core.telegram.org/bots/api#sendrichmessage , https://core.telegram.org/bots/features#rich-messages

---

## 3. Streaming drafts: `sendMessageDraft` / `sendRichMessageDraft`

**Methods**
- `sendMessageDraft(chat_id, draft_id, text?, parse_mode?, entities?, message_thread_id?, can_stop?, keep_on_stop?)`. `text` is 0-4096 characters. **An empty text shows a "Thinking…" placeholder.**
- `sendRichMessageDraft(chat_id, draft_id, rich_message, message_thread_id?, can_stop?, keep_on_stop?)`. Rich drafts can use `<tg-thinking>Thinking...</tg-thinking>` or `InputRichBlockThinking`. Direct file uploads and URL uploads are not supported in drafts.
- `draft_id` must be **non-zero**. Updates with the same `draft_id` are animated; a different id replaces the draft without animation.
- The draft is a **temporary ~30-second preview**. When the result is final you must call `sendMessage` / `sendRichMessage` to persist it.
- `can_stop: true` shows a Stop button. If the user presses it, the bot receives `stopped_message_generation` (`MessageGenerationStopped`: `chat`, `message_thread_id?`, `draft_id`). `keep_on_stop` keeps the partial draft visible for a short time.
- Private chats only (`chat_id` is an Integer). Available to all bots since 9.5.

```ts
const draftId = Math.floor(Date.now() / 1000); // non-zero, unique per generation
await bot.api.sendMessageDraft(chatId, draftId, "");            // "Thinking…"
await bot.api.sendRichMessageDraft(chatId, draftId, { html: "<h3>Building your Gold brief…</h3>" });
// …render chart / compute…
await bot.api.sendRichMessage(chatId, { html: finalHtml });       // persists the result
```

**Gotchas**: drafts vanish, so never treat a draft as delivery. Serverless functions are short-lived, so stream only within one invocation. Don't spam drafts faster than about 1 per second per chat. Add `stopped_message_generation` to `allowed_updates` if you use `can_stop`. The system must not depend on AI, so use drafts for slow deterministic work (chart rendering, multi-source price checks) and treat AI streaming as optional.

**Teles Fx use**: "Rendering H1 chart…" while the candle chart image is generated, or a progressive market brief.

Sources: https://core.telegram.org/bots/api#sendmessagedraft , https://core.telegram.org/bots/api#sendrichmessagedraft , https://core.telegram.org/bots/features (Streaming Replies)

---

## 4. Ephemeral messages and ephemeral button replies (10.2, extended in 10.3 and 10.4)

**Fields and methods**
- `ephemeral_message_parameters: EphemeralMessageParameters` on `sendMessage`, `sendRichMessage`, `sendPhoto`, `sendVideo`, `sendAnimation`, `sendAudio`, `sendDocument`, `sendLivePhoto`, `sendSticker`, `sendVideoNote`, `sendVoice`, `sendContact`, `sendLocation`, `sendVenue`.
- `EphemeralMessageParameters`: `receiver_user_id?`, `callback_query_id?`, `replace_callback_query_message?`.
  - With `receiver_user_id`: only that user sees the message.
  - With `callback_query_id` and no `receiver_user_id`: an **ephemeral reply to the button press**, shown only to the user who pressed it. Works in any chat except channel direct messages chats. `chat_id` becomes optional.
  - `replace_callback_query_message: true` shows the ephemeral message **in place of** the original message, for that user only. It must be false for callback queries that came from ephemeral messages.
- Incoming ephemeral messages carry `Message.ephemeral_message_id` and `Message.receiver_user`. Reply to one with `reply_parameters.ephemeral_message_id`.
- Edit and delete: `editEphemeralMessageText` (with `text` or `rich_message`), `editEphemeralMessageMedia`, `editEphemeralMessageCaption`, `editEphemeralMessageReplyMarkup`, `deleteEphemeralMessage`. All take `chat_id`, `receiver_user_id` and `ephemeral_message_id`.
- Ephemeral commands: `BotCommand.is_ephemeral: true`. The user's command is invisible to other members.

**Constraints**
- Any bot can send an ephemeral message **within 15 seconds** of the triggering callback query or incoming ephemeral message. It goes to the specific client app that triggered it.
- A bot that is a **chat administrator** can send an ephemeral message to any non-bot member at any time using `receiver_user_id`.
- Delivery is **not guaranteed**, especially if the user is offline. Ephemeral messages may disappear after some time or when the app restarts.
- The bot must still call `answerCallbackQuery`.
- `web_app` and `login_url` buttons are not supported on ephemeral messages.
- `ephemeral_message_id` can be reused after the message is deleted or expires, so don't use it as a long-term key.

```ts
// In the community group: "My stats" button shows a private rich reply to the presser
bot.callbackQuery("grp:mystats", async (ctx) => {
  await ctx.answerCallbackQuery();
  const stats = await loadReferralStats(ctx.from.id);
  await bot.api.sendRichMessageEphemeralForCallback(ctx.callbackQuery.id, {
    html: `<h3>Your referrals</h3><p>Invited: <b>${stats.invited}</b> · Earned: <b>${stats.stars} ⭐</b></p>`,
  }, { ephemeral_message_parameters: { callback_query_id: ctx.callbackQuery.id, replace_callback_query_message: false } });
});

// Targeted ephemeral message (bot must be admin in that group)
await bot.api.sendMessage(groupId, "Your VIP membership expires soon.", {
  ephemeral_message_parameters: { receiver_user_id: userId },
});
```
(grammY also exposes `sendRichMessageEphemeralForCallback`. Passing `chat_id` as well is harmless if the API ignores it when `receiver_user_id` is omitted. **Uncertain**: whether sending both is rejected. Test once.)

**Teles Fx use**: in the public community or support group, buttons like "My membership", "My referral link" (with a copy button) and "Today's signal status" answer privately. Welcome a new group member with an ephemeral risk disclaimer.

Sources: https://core.telegram.org/bots/api#ephemeral-messages-and-commands , https://core.telegram.org/bots/api#ephemeralmessageparameters , https://core.telegram.org/bots/features#ephemeral-messages

---

## 5. Private-chat topics and the topic sidebar (9.3, 9.4, 10.4, 10.5)

**Methods and fields**
- Enable with `setMySettings({ has_topics_enabled: true })` (10.5). Before 10.5 this was a BotFather setting. `allows_users_to_create_topics` controls whether users may create and delete topics.
- `setMySettings({ has_topic_sidebar: true })` shows the topic list in a **sidebar** (10.5).
- Read back with `getMe()` → `BotFullInfo.has_topics_enabled`, `allows_users_to_create_topics`, `has_topic_sidebar`.
- `createForumTopic(chat_id = user id, name, icon_color?, icon_custom_emoji_id?)` works in private chats since 9.4. `name` is 1-128 characters. `icon_color` must be one of 7322096, 16766590, 13338331, 9367192, 16749490, 16478047. `editForumTopic` and `deleteForumTopic` also work in private chats.
- Send into a topic with `message_thread_id` on `sendMessage`, `sendRichMessage`, `sendPhoto`, `sendInvoice`, `sendPaidMedia` and others. Incoming messages carry `message_thread_id` and `is_topic_message`.
- Deep link to a private topic: `https://t.me/<bot_username>/<message_thread_id>` (10.4). It opens only for the user who owns that topic.

```ts
await bot.api.setMySettings({ has_topics_enabled: true, allows_users_to_create_topics: false, has_topic_sidebar: true });

async function ensureUserTopic(userId: number, key: "signals" | "membership" | "referrals" | "support") {
  const row = await sqlOne<{ thread_id: string }>(
    "select thread_id::text from user_topics where telegram_user_id = $1 and topic_key = $2", [userId, key]);
  if (row) return Number(row.thread_id);
  const topic = await bot.api.createForumTopic(userId, key[0].toUpperCase() + key.slice(1));
  await sql("insert into user_topics (telegram_user_id, topic_key, thread_id) values ($1,$2,$3) on conflict do nothing",
    [userId, key, topic.message_thread_id]);
  return topic.message_thread_id;
}
```

**Gotchas**: needs a new table (`user_topics`). Users can delete topics unless you disallow it, so handle "message thread not found" by recreating the topic. Topic mode changes the chat UI for everyone, so consider a per-user opt-in stored in settings. Whether topic mode can differ per user is **uncertain**; `setMySettings` is bot-wide.

**Teles Fx use**: sidebar with Signals, Membership & Payments, Referrals & Earnings, Support. Signal updates and TP/SL results go to the Signals topic. Payment receipts go to Membership.

Sources: https://core.telegram.org/bots/api#setmysettings , https://core.telegram.org/bots/api#createforumtopic , https://core.telegram.org/bots/api-changelog , https://core.telegram.org/bots/features#topics-in-private-chats

---

## 6. Styled, disabled and copy-text buttons; `force_reply`

**Fields on `InlineKeyboardButton`** (also `KeyboardButton` for `style` and `icon_custom_emoji_id`)
- `style`: `danger` (red), `success` (green), `primary` (blue). Omitted means the app default. (9.4)
- `disabled: DisabledButton` (pass `{}`): the button is shown but does nothing. (10.3)
- `copy_text: CopyTextButton` with `text` of **1-256 characters**. (7.11)
- `pay: true`: Pay button, must be first in the first row, invoice messages only.
- `InlineKeyboardMarkup.force_reply: true` opens the reply interface as if the user tapped Reply. It can't be changed when the keyboard is edited. (10.3)
- Exactly one action field per button.

```ts
import { InlineKeyboard } from "grammy";

const kb = new InlineKeyboard()
  .copyText("Copy referral link", `https://t.me/${botUsername}?start=${refCode}`).row()
  .text("Buy VIP · 1 ⭐", "buy:vip").success()
  .text("VIP signals", "vip:locked").icon(lockEmojiId).row()   // or disabled:
  .disabled("VIP only");

await ctx.reply("Send your payout wallet address:", { reply_markup: { inline_keyboard: [], force_reply: true } });
```

**Gotchas**: a disabled button sends no callback, so it is purely visual. Style colors are theme-dependent. The copy text limit is 256 characters.

**Teles Fx use**: green for BUY/TP and purchase buttons, red for SELL/SL and the owner kill switch, blue for primary navigation. Copy buttons for referral links, entry/SL/TP values and payout addresses. Disabled "VIP only" buttons as an upsell. `force_reply` for payout wallet input and support replies.

Sources: https://core.telegram.org/bots/api#inlinekeyboardbutton , https://core.telegram.org/bots/api#copytextbutton , https://core.telegram.org/bots/api#disabledbutton

---

## 7. Custom emoji in messages and on buttons

**Requirements** (from the formatting docs and 9.4): custom emoji entities can be used by **bots that purchased additional usernames on Fragment**, or **in messages sent directly by the bot to private, group and supergroup chats if the owner of the bot has a Telegram Premium subscription**. The same rule applies to `icon_custom_emoji_id` on buttons: "if they are able to use custom emoji in the message".
- Channels are not in the "private, group and supergroup" list, so custom emoji in channel posts needs the Fragment username unless the owner-Premium rule also covers channels. **Uncertain**: test in the signal channel.
- Syntax: HTML `<tg-emoji emoji-id="…">🔥</tg-emoji>`, MarkdownV2 `![](tg://emoji?id=…)`. The fallback emoji inside is required and is shown where custom emoji can't be displayed.
- Entity form: `{ type: "custom_emoji", custom_emoji_id, offset, length }`. Look up emoji with `getCustomEmojiStickers`.
- Buttons: `icon_custom_emoji_id`. Rich messages: `RichTextCustomEmoji`, and button text may include custom emoji.

```ts
const GOLD = process.env.EMOJI_GOLD_ID; // store ids in DB/settings so they are not hardcoded
const title = GOLD ? `<tg-emoji emoji-id="${GOLD}">🥇</tg-emoji> <b>XAUUSD</b>` : "🥇 <b>XAUUSD</b>";
const kb = new InlineKeyboard().text("Signals", "menu:signals");
if (signalIconId) kb.icon(signalIconId);
```

**Gotchas**: if the owner's Premium lapses, sends may fail with an entity error. Catch that and retry without custom emoji. Keep a plain-emoji fallback. Custom emoji ids belong to sticker sets, so store them in `system_settings` or the card templates, in line with "nothing hardcoded".

**Teles Fx use**: branded gold, bull and bear icons in headers and on menu buttons.

Sources: https://core.telegram.org/bots/api#html-style , https://core.telegram.org/bots/api#inlinekeyboardbutton , https://core.telegram.org/bots/api-changelog (Bot API 9.4)

---

## 8. Message effects

- `message_effect_id` on `sendMessage`, `sendPhoto`, `sendRichMessage`, `sendInvoice`, `sendWidget` and others, plus `forwardMessage`/`copyMessage` since 9.3. **Private chats only.** Received messages expose `Message.effect_id`.
- The Bot API does not publish the list of effect ids. The MTProto API uses `messages.getAvailableEffects`. Community lists give 🔥 `5104841245755180586`, 🎉 `5046509860389126442`, 👍 `5107584321108051014`, 👎 `5104858069142078462`. **Uncertain**: verify these ids with a test send before relying on them.

```ts
await bot.api.sendPhoto(userId, tpCard, { caption: "TP2 hit ✅", message_effect_id: effects.party });
```

**Teles Fx use**: a 🎉 effect on a TP-hit DM, or on a successful membership purchase. Use sparingly.

Sources: https://core.telegram.org/bots/api#sendmessage , https://core.telegram.org/api/effects , https://stackoverflow.com/questions/78600012/message-effect-id-in-telegram-bot-api

---

## 9. HTML in-message widgets (Bot API 10.4)

**Methods and types**
- `sendWidget(chat_id, html, message_thread_id?, width?, height?, public_data?, chat_data?, caption?, allow_queries?, is_shared?, …)` → `Message` with `widget: Widget`.
- `sendSharedWidget` sends a shared widget again. `editMessageWidgetData` changes `public_data`/`chat_data`. `editSharedWidgetData` changes shared public data.
- Queries: `Update.widget_query` (`WidgetQuery`) and `Update.shared_widget_query`. Answer with `answerWidgetQuery(widget_query_id, data?)` **within 15 seconds**.

**Constraints**
- HTML is 1-32 768 bytes, and **at most 4096 bytes after zlib level-9 compression**.
- `width` is clamped to 200 px up to the bubble width. `height` is clamped to 50-600 px.
- `public_data` and `chat_data` are 0-1024 bytes each. Query `data` is 1-64 bytes. Answer `data` is 0-1024 bytes.
- Each user can send at most **5 queries per 5 seconds**. Public or shared data can be edited **at most once per second**.
- **Production: private chats only.** Sent widgets are automatically protected content and can't be forwarded. Groups, inline mode and forwards work only on the test server.
- The widget is sandboxed (QuickJS) with **no network access**. Only the bot can change its state. The HTML is fixed once sent.
- Widget messages can't be copied with `copyMessage`/`copyMessages`.
- Widgets are **not** Mini Apps: they render inside the message bubble. They still fit the "no Mini App" rule, but confirm with the user.

```ts
const html = `<h3>XAUUSD</h3><div id="p">Loading…</div>
<script>
  function draw(){ const s = TelegramWidget.publicData; document.getElementById('p').textContent = s ? JSON.parse(s).mid : '—'; }
  TelegramWidget.onEvent('publicDataChanged', draw); draw();
</script>`;
const msg = await bot.api.sendWidget(userId, html, { is_shared: true, allow_queries: true, public_data: JSON.stringify({ mid: "unavailable" }) });
// later, from the market tick (max once per second):
await bot.api.editSharedWidgetData(msg.widget!.id!, { public_data: JSON.stringify({ mid }) });
```
(`TelegramWidget.publicData` and the `publicDataChanged` event are taken from the widgets guide. For a shared widget that is already on screen, the guide says it receives a new shared state only if it called `TelegramWidget.watchPublicData()`. Otherwise the new state shows when the chat is opened or scrolled. `editSharedWidgetData(widget_id, public_data, cache_time?)` also takes `cache_time`, 5-3600 s, default 30.)

**Teles Fx use**: a live Gold price panel or an interactive performance panel in the private chat. The Vercel cron tick is every 15 minutes (`vercel.json`), so "live" updates would be at most every 15 minutes unless an external scheduler is added.

Sources: https://core.telegram.org/bots/api#sendwidget , https://core.telegram.org/bots/widgets , https://core.telegram.org/bots/api-changelog (Bot API 10.4)

---

## 10. `setMySettings` and `BotFullInfo` (10.5)

- `setMySettings`: settings you don't pass stay unchanged. Parameters: `supports_inline_queries`, `inline_query_placeholder`, `needs_inline_query_location`, `inline_feedback_share_denominator` (1, 10, 100, 1000, or 0 to stop), `can_join_groups`, `can_read_all_group_messages`, `can_connect_to_business`, `can_manage_bots`, `supports_guest_queries`, `supports_join_request_queries`, `has_topics_enabled`, `allows_users_to_create_topics`, `has_topic_sidebar`, `can_communicate_with_bots`, `callback_query_mode` (`default` | `auto` | `inline`).
- `callback_query_mode`: `auto` puts `inline_message_id` in `CallbackQuery` instead of `message` when the message is inaccessible to the bot. Leave it at `default` unless you edit inline-mode messages.
- `getMe()` now returns `BotFullInfo`: `id`, `username`, `active_usernames?`, `can_join_groups`, `can_read_all_group_messages`, `supports_guest_queries`, `supports_inline_queries`, `supports_join_request_queries`, `can_connect_to_business`, `can_manage_bots`, `has_main_web_app`, `has_topics_enabled`, `allows_users_to_create_topics`, `has_topic_sidebar`, and others.

```ts
const me = await bot.api.getMe();
await bot.api.setMySettings({
  can_join_groups: true,
  can_connect_to_business: false,
  can_manage_bots: false,
  supports_guest_queries: false,
  has_topics_enabled: true,
  has_topic_sidebar: true,
});
await enqueueOwnerLog("health", `Bot settings: topics=${me.has_topics_enabled} sidebar=${me.has_topic_sidebar}`);
```
Privacy mode changes (`can_read_all_group_messages`) take effect only after the bot is re-added to the group (features page).

**Teles Fx use**: an owner-desk "Bot settings" screen that shows `BotFullInfo` and toggles features. Turn off business, managed bots and guest mode if unused, which reduces attack surface.

Sources: https://core.telegram.org/bots/api#setmysettings , https://core.telegram.org/bots/api#botfullinfo

---

## 11. Stars invoices, subscriptions, subscription updates, refunds, paid media

### 11.1 One-time Stars invoice
- `sendInvoice` or `createInvoiceLink`: `currency: "XTR"`, `provider_token: ""` (or omitted), `prices` with **exactly one** `LabeledPrice`, `payload` 1-128 bytes, `title` 1-32 characters, `description` 1-255 characters.
- Flow: invoice → `Update.pre_checkout_query` → `answerPreCheckoutQuery(id, ok, error_message?)` **within 10 seconds** → `message.successful_payment`.
- Store `successful_payment.telegram_payment_charge_id`. It is needed for refunds.
- If `reply_markup` is set on an invoice, its first button must be a Pay button.

```ts
await bot.api.sendInvoice(userId, "Teles Fx VIP", "30 days of VIP Gold signals", `vip:${userId}:${Date.now()}`, "XTR",
  [{ label: "VIP", amount: priceStars }], { provider_token: "" });

bot.on("pre_checkout_query", async (ctx) => {
  const q = ctx.preCheckoutQuery;
  const ok = await validatePayload(q.invoice_payload, q.from.id, q.total_amount, q.currency);
  await ctx.answerPreCheckoutQuery(ok, ok ? undefined : "This offer is no longer available.");
});

bot.on("message:successful_payment", async (ctx) => {
  const p = ctx.message.successful_payment;
  // idempotent on telegram_payment_charge_id (unique constraint)
  await recordPaymentAndGrantMembership(ctx.from!.id, p);
});
```

### 11.2 Stars subscriptions (recurring)
- **Only `createInvoiceLink` has `subscription_period`.** `sendInvoice` does not list it, so subscriptions go through an invoice link (URL button) or a link sent in chat.
- `subscription_period` must be **2592000 (30 days)**. Currency must be XTR. Price is at most **10 000 Stars** per period. A user can hold several concurrent subscriptions.
- `SuccessfulPayment` fields for renewals: `is_recurring`, `is_first_recurring`, `subscription_expiration_date`.
- `editUserStarSubscription(user_id, telegram_payment_charge_id, is_canceled)`: `true` cancels future renewals and keeps access until the end of the paid period. `false` lets the user re-enable a subscription the bot canceled.
- `Update.subscription` → `BotSubscriptionUpdated { user, invoice_payload, state }`, where `state` is `canceled`, `active` (re-enabled) or `failed` (renewal payment failed). Added in 10.2. **Add `"subscription"` to `allowed_updates`.**

```ts
const link = await bot.api.createInvoiceLink("Teles Fx VIP", "VIP Gold signals, billed every 30 days",
  `vipsub:${userId}`, "", "XTR", [{ label: "VIP 30 days", amount: priceStars }], { subscription_period: 2592000 });
await ctx.reply("Subscribe to VIP:", { reply_markup: new InlineKeyboard().url("Subscribe · 1 ⭐ / 30 days", link).success() });

bot.on("subscription", async (ctx) => {
  const s = ctx.subscription; // BotSubscriptionUpdated
  if (s.state === "canceled") await markAutoRenewOff(s.user.id, s.invoice_payload);
  if (s.state === "active")   await markAutoRenewOn(s.user.id, s.invoice_payload);
  if (s.state === "failed")   await notifyRenewalFailed(s.user.id);
  await enqueueOwnerLog("payments", `Subscription ${s.state} for ${s.user.id}`);
});

// Owner cancels renewal
await bot.api.editUserStarSubscription(userId, chargeId, true);
```
**Gotchas**: expiry is driven by `subscription_expiration_date` on each payment. Run a job that removes VIP channel access after expiry plus a grace period. `BotSubscriptionUpdated` does not itself say the period ended. Whether Telegram sends anything at the moment of expiry is **uncertain**, so rely on the stored expiration date.

### 11.3 Refunds
- `refundStarPayment(user_id, telegram_payment_charge_id)`.
- The user gets a `message.refunded_payment` service message (`RefundedPayment`: `currency`, `total_amount`, `invoice_payload`, `telegram_payment_charge_id`).

```ts
await bot.api.refundStarPayment(userId, chargeId);
// on refunded_payment: revoke membership, reverse pending referral commission (commission_events)
```

### 11.4 Paid media
- `sendPaidMedia(chat_id, star_count, media, payload?, caption?, message_thread_id?, …)`. `star_count` is **1-25 000**. `media` takes up to **10** items (`InputPaidMediaPhoto`, `InputPaidMediaVideo`, `InputPaidMediaLivePhoto`).
- In channels, proceeds go to the channel's balance. Elsewhere they go to the bot's balance.
- `Update.purchased_paid_media` → `PaidMediaPurchased { from, paid_media_payload }`, only for non-empty payloads in non-channel chats. **Add it to `allowed_updates`.**
- `copyMessage`/`copyMessages` can't copy paid media.

```ts
await bot.api.sendPaidMedia(userId, 1, [{ type: "photo", media: chartFileId }], {
  payload: `premium-analysis:${analysisId}`, caption: "Premium Gold breakdown",
});
bot.on("purchased_paid_media", async (ctx) => { await unlockAnalysis(ctx.purchasedPaidMedia.from.id, ctx.purchasedPaidMedia.paid_media_payload); });
```

**Teles Fx use**: 1-Star test membership, 30-day VIP subscription, refunds from the owner desk, and a one-off paid weekly outlook image.

Sources: https://core.telegram.org/bots/api#sendinvoice , https://core.telegram.org/bots/api#createinvoicelink , https://core.telegram.org/bots/api#answerprecheckoutquery , https://core.telegram.org/bots/api#successfulpayment , https://core.telegram.org/bots/api#edituserstarsubscription , https://core.telegram.org/bots/api#botsubscriptionupdated , https://core.telegram.org/bots/api#refundstarpayment , https://core.telegram.org/bots/api#sendpaidmedia , https://core.telegram.org/bots/payments-stars

---

## 12. Channel subscription invite links, join requests, join-request queries

### 12.1 Channel subscription invite links
- `createChatSubscriptionInviteLink(chat_id, subscription_period, subscription_price, name?)`. Channel only. The bot needs `can_invite_users`. `subscription_period` must be **2592000**. `subscription_price` is **1-10 000 Stars**.
- `editChatSubscriptionInviteLink` can change only the `name`. `revokeChatInviteLink` revokes the link.
- `ChatInviteLink` exposes `subscription_period` and `subscription_price`. `ChatMemberMember.until_date` is the subscription expiry for such members.

```ts
const link = await bot.api.createChatSubscriptionInviteLink(vipChannelId, 2592000, 1, "VIP channel");
```
**Gotcha**: this bills through the channel, separately from bot invoices, so referral commission attribution is harder. **Uncertain**: which updates the bot receives for these channel payments. Prefer bot-side subscriptions plus join-request approval unless the owner wants Telegram-native channel billing.

### 12.2 Join requests
- `createChatInviteLink(chat_id, { creates_join_request: true, name, expire_date })`. `member_limit` can't be combined with `creates_join_request`.
- `Update.chat_join_request` → `ChatJoinRequest { chat, from, user_chat_id, date, bio?, invite_link?, query_id? }`. The bot needs `can_invite_users` to receive it.
- `user_chat_id` lets the bot DM the user for **5 minutes** until the request is processed, even if the user never started the bot.
- `approveChatJoinRequest(chat_id, user_id)` / `declineChatJoinRequest(chat_id, user_id)`.
- Track membership changes with `chat_member` (already in `allowed_updates`).

```ts
bot.on("chat_join_request", async (ctx) => {
  const r = ctx.chatJoinRequest;
  if (r.query_id) return handleGuardQuery(r);          // see 12.3
  const active = await hasActiveMembership(r.from.id);
  if (active) await ctx.approveChatJoinRequest(r.from.id);
  else {
    await ctx.declineChatJoinRequest(r.from.id);
    await bot.api.sendMessage(r.user_chat_id, "VIP access needs an active membership.", { reply_markup: buyKb }).catch(() => {});
  }
});
```

### 12.3 Join-request queries (guard bot, 10.1)
- Enable with `setMySettings({ supports_join_request_queries: true })`. `BotFullInfo.supports_join_request_queries` reports it. `ChatFullInfo.guard_bot` is the bot assigned to process join requests (visible to admins).
- If `ChatJoinRequest.query_id` is present, the bot **must** call `answerChatJoinRequestQuery` or `sendChatJoinRequestWebApp` **within 10 seconds**.
- `answerChatJoinRequestQuery(chat_join_request_query_id, result)`, where `result` is `approve`, `decline` or `queue` (leave it to other admins).
- `sendChatJoinRequestWebApp` shows a Mini App, so **don't use it** (no Mini App).

```ts
async function handleGuardQuery(r: { query_id?: string; from: { id: number } }) {
  const ok = await hasActiveMembership(r.from.id);
  await bot.api.answerChatJoinRequestQuery(r.query_id!, ok ? "approve" : "decline");
}
```
**Gotcha**: answer within 10 seconds, so keep the membership check to one indexed Supabase query. If the DB is slow, answer `queue` rather than time out.

Sources: https://core.telegram.org/bots/api#createchatsubscriptioninvitelink , https://core.telegram.org/bots/api#chatjoinrequest , https://core.telegram.org/bots/api#answerchatjoinrequestquery , https://core.telegram.org/bots/api#createchatinvitelink

---

## 13. Suggested posts and channel direct messages (9.2)

- A channel can have a direct messages chat: a supergroup with `Chat.is_direct_messages: true` and `parent_chat`. Each user conversation is a `DirectMessagesTopic { topic_id, user }`. Send with `direct_messages_topic_id`.
- `suggested_post_parameters: SuggestedPostParameters { price?, send_date? }` on send methods, including `sendRichMessage`. `send_date` must be 300 s to 2 678 400 s (30 days) in the future.
- `SuggestedPostPrice { currency: "XTR" | "TON", amount }`. Stars price is 5-100 000.
- `approveSuggestedPost(chat_id, message_id, send_date?)` needs `can_post_messages` in the channel. `declineSuggestedPost(chat_id, message_id, comment?)` needs `can_manage_direct_messages`. The comment is 0-128 characters.
- Service messages: `suggested_post_approved`, `suggested_post_approval_failed` (insufficient funds), `suggested_post_declined`, `suggested_post_paid`, `suggested_post_refunded`.
- `Message.is_paid_post`: paid posts **must not be deleted for 24 hours** to receive payment, and can't be edited.

```ts
await bot.api.approveSuggestedPost(dmChatId, messageId);
```
**Teles Fx use**: optional. Channel followers could DM the channel, and the bot (as channel admin) routes questions to support. Low priority.

Sources: https://core.telegram.org/bots/api#suggestedpostparameters , https://core.telegram.org/bots/api#approvesuggestedpost , https://core.telegram.org/bots/features

---

## 14. Forum topics in groups (owner log group)

- The supergroup must be a forum (`Chat.is_forum`). `createForumTopic(chat_id, name, icon_color?, icon_custom_emoji_id?)` needs admin + `can_manage_topics`. Send with `message_thread_id`. `closeForumTopic`, `reopenForumTopic`, `editForumTopic`, `deleteForumTopic` (delete needs `can_delete_messages`).
- Groups are limited to **20 messages per minute** per bot (FAQ). Batch log lines, or send fewer, richer messages.

```ts
// Already implemented in src/lib/owner-log.ts: one topic per LOG_CATEGORIES entry, stored in owner_log_topics.
await bot.api.sendMessage(logGroupId, text, { message_thread_id: threadId, parse_mode: "HTML" });
```
**Improvements**: give topics colored icons per category. Use rich-message tables for daily summaries. Add a "Payments" topic alert with inline buttons (Refund / View user) for the owner.

Sources: https://core.telegram.org/bots/api#createforumtopic , https://core.telegram.org/bots/faq

---

## 15. Guest mode (10.0)

- Enable with `setMySettings({ supports_guest_queries: true })` or in BotFather. `Update.guest_message` → a `Message` with `guest_query_id`, `guest_bot_caller_user`, `guest_bot_caller_chat`.
- `answerGuestQuery(guest_query_id, result: InlineQueryResult)` → `SentGuestMessage { inline_message_id }`. **One reply** per summon.
- Triggered when a user mentions the bot or replies to its message in a chat it isn't in. Up to 3 guest bots can be mentioned in one message. No access to history or members.

```ts
bot.on("guest_message", async (ctx) => {
  const m = ctx.guestMessage;
  await bot.api.answerGuestQuery(m.guest_query_id!, {
    type: "article", id: "xau", title: "XAUUSD", input_message_content: { message_text: await publicGoldSummary() },
  });
});
```
(**Uncertain**: the exact `InlineQueryResult` variant accepted for rich replies. `InputRichMessageContent` is allowed in guest query results per 10.1.)

**Teles Fx use**: marketing. Someone mentions the bot in any group and gets a public Gold snapshot plus a link to start the bot with a referral code. Don't expose VIP signals.

Sources: https://core.telegram.org/bots/api#answerguestquery , https://core.telegram.org/bots/features#guest-bots

---

## 16. Bot-to-bot messaging and managed bots

- **Bot-to-bot** (10.0): both bots need Bot-to-Bot Communication Mode (`setMySettings({ can_communicate_with_bots: true })`) for private messages via `sendMessage("@OtherBot", …)`. In groups, a bot can reach another by `/command@OtherBot` or by replying to it if at least one has the mode enabled. Loop prevention is required: dedupe, rate-limit, cap depth.
- **Managed bots** (9.6): `can_manage_bots`, link `https://t.me/newbot/{manager_bot_username}/{suggested_bot_username}?name=…`, `Update.managed_bot` → `ManagedBotUpdated { user, bot }`, `getManagedBotToken(user_id)`, `replaceManagedBotToken(user_id)`, `getManagedBotAccessSettings` / `setManagedBotAccessSettings(user_id, is_access_restricted, added_user_ids?)` (up to 10 extra users).
- `KeyboardButtonRequestManagedBot` is a reply-keyboard button.

**Teles Fx use**: optional later. Examples: white-label bots for referral partners, or a separate owner-ops bot. Keep tokens in a secret store, never in logs. Not needed for launch.

Sources: https://core.telegram.org/bots/features#bot-to-bot-communication , https://core.telegram.org/bots/api#getmanagedbottoken , https://core.telegram.org/bots/api#setmysettings

---

## 17. Business connections

- Updates: `business_connection`, `business_message`, `edited_business_message`, `deleted_business_messages`. `getBusinessConnection(business_connection_id)` → `BusinessConnection { id, user, user_chat_id, date, rights?: BusinessBotRights, is_enabled }`.
- Rights include `can_reply` (private chats with incoming messages in the last 24 hours), `can_read_messages`, `can_delete_sent_messages`, `can_delete_all_messages`, and more. Since 10.0, business bots can manage accounts without the owner having Premium.
- Enable with `setMySettings({ can_connect_to_business: true })`.

**Teles Fx use**: low priority. It could let the owner's personal account auto-answer client DMs, but it adds privacy risk. Leave it disabled unless requested.

Sources: https://core.telegram.org/bots/api#businessconnection , https://core.telegram.org/bots/api#businessbotrights

---

## 18. Paid broadcasts and real rate limits

From the Bot FAQ and the API "Paid Broadcasts" section:
- **One chat**: avoid more than **1 message per second**. Short bursts may pass, then you get 429.
- **Groups**: at most **20 messages per minute**.
- **Bulk broadcasts**: about **30 messages per second** for free.
- **Paid broadcasts**: enable in @BotFather. Up to **1000 messages per second**. Each message above the free 30/s costs **0.1 Stars**, paid from the bot's balance. The bot needs **at least 10 000 Stars** on its balance. Only successful sends are charged. Pass `allow_paid_broadcast: true` on each send.
- On 429, respect `retry_after` in `ResponseParameters`.

```ts
// broadcast worker: ~25 msg/s free tier, handle 429
for (const uid of batch) {
  try { await bot.api.sendMessage(uid, text, { allow_paid_broadcast: paidEnabled }); }
  catch (e) {
    if (e instanceof GrammyError && e.error_code === 429) { await sleep(((e.parameters.retry_after ?? 1) + 1) * 1000); }
    else if (e instanceof GrammyError && e.error_code === 403) { await markBlocked(uid); }
  }
  await sleep(40);
}
```
**Teles Fx use**: signal broadcasts to all members. Stay under 30/s unless the bot holds 10 000+ Stars. Vercel function time limits mean broadcasts should run from a queue (`broadcast_jobs` / `broadcast_recipients` already exist) in chunks.

Sources: https://core.telegram.org/bots/faq#how-do-i-avoid-hitting-limits , https://core.telegram.org/bots/api#paid-broadcasts

---

## 19. Webhook hardening checklist (Vercel serverless)

1. **`secret_token`**: set it in `setWebhook` (1-256 characters, `A-Z a-z 0-9 _ -`). Reject requests whose `X-Telegram-Bot-Api-Secret-Token` doesn't match. Make the secret **mandatory**: fail closed if the env var is missing. The current route skips the check when it is unset. Compare in constant time.
2. **Idempotency on `update_id`**: insert into `telegram_updates` with a unique key. The current code marks the update `received` before handling. If handling then fails or times out, Telegram retries, the retry is treated as a duplicate, and the update is lost. Better: store `status`, and on a duplicate re-process only if the previous attempt is `failed` or stale `received`. Also make side effects idempotent on their own keys: `telegram_payment_charge_id` for payments, signal id + event type for signal posts.
3. **`allowed_updates`**: list every type you handle. Current list misses `pre_checkout_query`, `subscription`, `purchased_paid_media`, and optionally `stopped_message_generation`, `edited_message`, `guest_message`, `widget_query`. Recommended: `["message","edited_message","callback_query","pre_checkout_query","chat_member","my_chat_member","chat_join_request","subscription","purchased_paid_media"]`.
4. **Fast 200**: Telegram retries non-2xx responses. Do the DB writes, then return 200. Move slow work (chart rendering, broadcasts, AI) to a queue processed by the cron tick or `waitUntil`. Keep the handler well under the function limit. The current grammY timeout is 25 s.
5. **Errors**: don't return 500 for handler bugs that would just be retried forever. Log to the owner log `errors` topic and return 200 once the update is safely stored.
6. **Ordering**: updates can arrive out of order or be redelivered. Don't assume sequence. `update_id` increases sequentially, except after a week with no updates.
7. **Retention**: undelivered updates are kept for 24 hours.
8. **Ports/TLS**: Vercel serves HTTPS on 443 with a valid certificate, which is fine. Telegram sends from 149.154.160.0/20 and 91.108.4.0/22 (optional extra filter).
9. **Monitoring**: call `getWebhookInfo` from the health job and alert on `last_error_message` or a growing `pending_update_count`.
10. **Setup route** stays protected by `CRON_SECRET` (already done).
11. **Deployment protection**: if Vercel Deployment Protection is on for the production domain, Telegram can't deliver. Use the public production domain.

```ts
// sketch: status-aware idempotency
const rows = await sql<{ status: string }>(`
  insert into telegram_updates (update_id, status) values ($1, 'processing')
  on conflict (update_id) do update set status = 'processing'
    where telegram_updates.status = 'failed'
       or (telegram_updates.status in ('received','processing') and telegram_updates.received_at < now() - interval '60 seconds')
  returning status`, [updateId]);
if (!rows.length) {
  const prev = await sqlOne<{ status: string }>("select status from telegram_updates where update_id = $1", [updateId]);
  if (prev?.status === "done") return new Response("duplicate", { status: 200 });
  return new Response("in progress", { status: 409 }); // let Telegram retry later
}
```
(The `telegram_updates` table has `update_id`, `received_at`, `processed_at` and `status`.)

Sources: https://core.telegram.org/bots/api#setwebhook , https://core.telegram.org/bots/api#update , https://core.telegram.org/bots/webhooks

---

## 20. Formatting entities: HTML vs MarkdownV2

- **Recommendation: HTML parse mode** for regular messages. The repo already uses it with `escapeHtml`. MarkdownV2 requires escaping `_ * [ ] ( ) ~ ` > # + - = | { } . !`, and dynamic prices or names break easily.
- HTML tags: `<b> <strong> <i> <em> <u> <ins> <s> <strike> <del> <span class="tg-spoiler"> <tg-spoiler> <a href> <tg-emoji> <tg-time> <code> <pre> <pre><code class="language-…"> <blockquote> <blockquote expandable>`. Only `&lt; &gt; &amp; &quot;` named entities, plus all numeric ones.
- **Spoiler**: `<tg-spoiler>…</tg-spoiler>`. **Expandable blockquote**: `<blockquote expandable>…</blockquote>`. Blockquotes can't be nested.
- **Date/time entities exist**: `MessageEntity.type = "date_time"` (9.5), with `unix_time` and `date_time_format`. HTML: `<tg-time unix="1647531900" format="wDT">22:45 tomorrow</tg-time>`. MarkdownV2: `![22:45 tomorrow](tg://time?unix=1647531900&format=wDT)`.
  - Format regex `r|w?[dD]?[tT]?`: `r` relative; `w` weekday; `d`/`D` short/long date; `t`/`T` short/long time. An empty format shows the underlying text, and the user can still see the date in local format.
- Other entity types: mention, hashtag, cashtag, bot_command, url, email, phone_number, bank_card_number, ton_address, bold, italic, underline, strikethrough, spoiler, blockquote, expandable_blockquote, code, pre, text_link, text_mention, custom_emoji, date_time.
- Legacy `Markdown` can't do underline, spoiler, blockquote or custom emoji. Don't use it.
- Limits: message text 4096 characters, caption 1024.

```ts
const text = `<b>XAUUSD BUY</b>
Entry <code>${entry}</code>
Next news: <tg-time unix="${newsUnix}" format="wDT">soon</tg-time> (<tg-time unix="${newsUnix}" format="r">soon</tg-time>)
<blockquote expandable>${escapeHtml(longAnalysis)}</blockquote>
VIP target: <tg-spoiler>${tp3}</tg-spoiler>`;
await ctx.reply(text, { parse_mode: "HTML" });
```

**Teles Fx use**: show signal times, news times and membership expiry in each user's local time with `<tg-time>`. Hide VIP-only levels behind spoilers in public posts. Put long disclaimers in expandable quotes.

Sources: https://core.telegram.org/bots/api#formatting-options , https://core.telegram.org/bots/api#date-time-entity-formatting , https://core.telegram.org/bots/api#html-style , https://core.telegram.org/bots/api#markdownv2-style

---

## 21. Other 2026 additions worth considering

- **Owner invite link** `https://t.me/botinvite/<bot_username>` (10.5): the owner can invite up to 10 users at once to the bot's private chat, and the bot can message them. `WriteAccessAllowed.inviter` identifies the inviter. Useful for onboarding a test group.
- **`force_reply` on inline keyboards** (10.3).
- **Member tags**: `setChatMemberTag`, `ChatMemberMember.tag` (9.5). Could tag VIP members in the community group.
- **`can_send_welcome_messages`** admin right (10.3).
- **Polls** got media, single-option polls and new options (10.0/9.6). Could run community sentiment polls on Gold.
- **Live photos** (10.0), including as paid media.
- **Communities** (10.2): link the signal channel, VIP channel, support group and bot. Early support only.
- **Quotes from rich messages**: `ReplyParameters.quote_rich_texts` (10.4).
- `getUserPersonalChatMessages` (10.0): reads a user's profile personal channel. Not relevant.

Sources: https://core.telegram.org/bots/api-changelog

---

## 22. Implementation order (suggested)

1. Fix `allowed_updates` (add `pre_checkout_query`, `subscription`, `purchased_paid_media`) and make the webhook secret mandatory. Make idempotency status-aware.
2. Stars checkout: `pre_checkout_query` validation, idempotent `successful_payment`, membership grant, owner log.
3. Subscriptions via `createInvoiceLink` with `subscription_period: 2592000`, the `subscription` update handler, expiry job, VIP join-request approval.
4. Rich-message templates for signal sheet, performance, rate card and leaderboard, with HTML fallback kept and errors logged.
5. Button polish: copy-text referral link, disabled VIP buttons, custom emoji icons (with fallback).
6. Private-chat topics and sidebar (opt-in), ephemeral replies in groups.
7. Refunds with commission reversal, paid media, drafts for slow renders.
8. Later: widgets, guest mode, channel subscription links, bot-to-bot, managed bots.

## 23. Uncertain items (verify by testing)
- Custom emoji in **channel** posts under the owner-Premium rule.
- Community-reported `message_effect_id` values.
- Widget refresh behaviour on screen for shared widgets (depends on `watchPublicData()` and `cache_time`).
- Whether passing `chat_id` together with an ephemeral callback reply is accepted.
- Whether Telegram notifies the bot when a subscription period simply expires.
- Which updates the bot receives for channel subscription invite link payments.
- How older Telegram clients display rich messages and widgets.
