# Teles Fx V3 · Bot message library (English)

Premium chat-only Telegram copy for **Teles Fx V3** by TELES ADS. No Mini App. Every dynamic value is a placeholder in braces; the library contains no real or sample stats, prices, member counts or profit claims.

## Files

- `messages.en.json`: all templates, keyed for i18n.
- `preview.md`: 15 standout examples rendered as they read in Telegram.
- `validate.py`: checks JSON, HTML tags, lengths, callback_data size, button shape, rich block fields and banned phrases. Run `python3 validate.py`.

## Totals

- **339 message templates** across **25 sections**
- 314 text messages, 25 photo captions (sent under a card image, 1024-character limit)
- 24 templates also carry a Bot API 10.5 Rich Message version (`rich.rich_message.blocks`)
- 8 templates are row fragments reused inside list placeholders (e.g. `calendar.row_template`); they are not sent alone

| Section | Templates | Captions | Rich versions |
|---|---:|---:|---:|
| Onboarding (`onboarding`) | 17 | 0 | 0 |
| Main menu (`menu`) | 10 | 0 | 0 |
| Live market (`market`) | 10 | 2 | 2 |
| Charts (`charts`) | 8 | 3 | 0 |
| Economic calendar (`calendar`) | 9 | 0 | 1 |
| News (`news`) | 7 | 0 | 0 |
| Signals (`signals`) | 28 | 10 | 3 |
| Performance (`performance`) | 5 | 2 | 2 |
| Profile (`profile`) | 5 | 1 | 1 |
| Leaderboard (`leaderboard`) | 5 | 1 | 1 |
| Alerts and watchlists (`alerts`) | 16 | 1 | 0 |
| Academy / education (`academy`) | 14 | 1 | 1 |
| Support (`support`) | 11 | 0 | 1 |
| VIP membership (`vip`) | 10 | 1 | 3 |
| Stars payments (`payments`) | 25 | 1 | 1 |
| VIP channel access (`vip_access`) | 10 | 0 | 0 |
| Referrals and commissions (`referrals`) | 25 | 0 | 3 |
| Owner admin desk (`admin`) | 54 | 2 | 4 |
| Owner log group events (`owner_log`) | 25 | 0 | 0 |
| Errors (`errors`) | 12 | 0 | 0 |
| Rate limits (`rate_limits`) | 5 | 0 | 0 |
| Maintenance (`maintenance`) | 4 | 0 | 0 |
| AI-off fallback replies (`ai_fallback`) | 6 | 0 | 0 |
| Settings and language (`settings`) | 12 | 0 | 0 |
| Legal and risk disclaimer (`legal`) | 6 | 0 | 1 |
| **Total** | **339** | **25** | **24** |

## Entry format

~~~json
{
  "key": "signal.tp1_hit",
  "section": "signals",
  "type": "caption",        // text | caption | rich
  "media": "photo",          // captions only: sent with the card image
  "parse_mode": "HTML",       // null for plain-text fields (invoice title/description, callback toasts, pre-checkout error)
  "body": "...HTML...",
  "buttons": [[{"text": "Details", "callback_data": "sig:view:{signal_id}"}]],
  "rich": {"method": "sendRichMessage", "rich_message": {"blocks": [ ]}},   // optional alternative
  "placeholders": ["signal_id"],
  "notes": "..."
}
~~~

Buttons are rows of inline buttons. Besides `callback_data`, a button may use `url` or `copy_text` (CopyTextButton). Callback ids use short prefixes per section: `ob:`, `nav:`, `mkt:`, `cht:`, `cal:`, `news:`, `sig:`, `perf:`, `pro:`, `lb:`, `alr:`, `wl:`, `aca:`, `sup:`, `vip:`, `pay:`, `ref:`, `adm:`, `set:`, `legal:`.

## Rules for rendering

- **Escape values.** Before inserting any placeholder into an HTML body or caption, escape &, < and > (display names, news titles, owner-written notes). URL placeholders must be valid https:// or tg:// links.
- **No fake data.** If a feed is down, use the unavailable or stale templates instead of filling placeholders with estimates.
- **Length.** Limits apply to the rendered text after placeholders are filled and tags are removed. Templates sit far below the limits, but long owner-managed placeholders (terms text, lesson body, news summary, brief text) should be trimmed or split before sending.
- **callback_data** is limited to 64 bytes. Templates stay within 33 bytes; placeholders such as signal_id or user_id must stay short (numeric ids).
- **Plain fields.** `payment.invoice_title` (max 32 chars), `payment.invoice_description` (max 255), `payment.invoice_label`, `payment.precheckout_failed` (answerPreCheckoutQuery error) and `rate.button_spam` (answerCallbackQuery toast, max 200) are plain text with parse_mode null.
- **Toggle labels.** Toggle placeholders in button labels are a check mark or an empty box, based on the user's current setting.
- **Compliance.** Signal and performance posts carry the short risk line (`legal.risk_short`) or a past-performance note. No template promises profit.
- **i18n.** Keys are stable (section.name). Add messages.hi.json or a Hinglish file with the same keys; missing keys fall back to en. Keep placeholders unchanged in translations.

## Rich Message versions (Bot API 10.5)

Checked against https://core.telegram.org/bots/api (Bot API 10.5). Rich versions use sendRichMessage with InputRichMessage.blocks. Block types used: heading (size 1-6), paragraph, table (cells as rows of RichBlockTableCell with align/valign, is_bordered, is_striped, optional caption), details (summary, blocks), blockquote, expandable_blockquote (blocks, optional credit), list (items of InputRichBlockListItem with blocks, optional value/type), footer, and buttons (RichMessageButton, 1-8 per row). Rich text uses plain strings, arrays, and objects with type bold, italic, code, spoiler or url. Limits: 32768 UTF-8 characters, 500 blocks, 20 table columns. Tables that list records contain one placeholder row; repeat it per record. Rich messages can also carry a normal reply_markup inline keyboard, so the buttons of the HTML version still apply.

## Index by section

### Onboarding (17)

- `onboarding.welcome`
- `onboarding.welcome_referred`
- `onboarding.choose_language`
- `onboarding.risk_ack`
- `onboarding.risk_declined`
- `onboarding.terms`
- `onboarding.how_it_works`
- `onboarding.tour_market`
- `onboarding.tour_signals`
- `onboarding.tour_vip`
- `onboarding.tour_referrals`
- `onboarding.complete`
- `onboarding.returning`
- `onboarding.referral_invalid`
- `onboarding.referral_self`
- `onboarding.referral_already_set`
- `onboarding.account_restricted`

### Main menu (10)

- `menu.main`
- `menu.main_vip`
- `menu.main_owner`
- `menu.more`
- `menu.help`
- `menu.commands`
- `menu.unknown_command`
- `menu.unknown_text`
- `menu.back_home`
- `menu.feature_locked`

### Live market (10)

- `market.live_price` _(caption)_
- `market.snapshot` _(+rich)_
- `market.session`
- `market.closed` _(caption)_
- `market.stale`
- `market.unavailable`
- `market.levels` _(+rich)_
- `market.bias`
- `market.volatility`
- `market.daily_brief`

### Charts (8)

- `charts.menu`
- `charts.ready` _(caption)_
- `charts.levels_overlay` _(caption)_
- `charts.signal_chart` _(caption)_
- `charts.generating`
- `charts.failed`
- `charts.data_missing`
- `charts.indicators`

### Economic calendar (9)

- `calendar.today` _(+rich)_
- `calendar.week`
- `calendar.row_template` _(fragment)_
- `calendar.event_detail`
- `calendar.high_impact`
- `calendar.empty`
- `calendar.unavailable`
- `calendar.reminder_set`
- `calendar.reminder`

### News (7)

- `news.latest`
- `news.row_template` _(fragment)_
- `news.item`
- `news.empty`
- `news.unavailable`
- `news.gold_brief`
- `news.source_note`

### Signals (28)

- `signal.new` _(caption, +rich)_
- `signal.new_vip` _(caption)_
- `signal.teaser_free`
- `signal.pending_entry`
- `signal.activated` _(caption)_
- `signal.update`
- `signal.tp1_hit` _(caption)_
- `signal.tp2_hit` _(caption)_
- `signal.tp3_hit` _(caption)_
- `signal.sl_hit` _(caption)_
- `signal.breakeven` _(caption)_
- `signal.sl_moved`
- `signal.expired` _(caption)_
- `signal.cancelled`
- `signal.invalidated`
- `signal.entry_missed`
- `signal.closed_manual` _(caption)_
- `signal.partial_close`
- `signal.list_active` _(+rich)_
- `signal.row_template` _(fragment)_
- `signal.list_empty`
- `signal.detail` _(+rich)_
- `signal.history`
- `signal.history_empty`
- `signal.vip_only`
- `signal.followed`
- `signal.unfollowed`
- `signal.risk_line`

### Performance (5)

- `performance.summary` _(caption, +rich)_
- `performance.breakdown` _(+rich)_
- `performance.empty`
- `performance.monthly_recap` _(caption)_
- `performance.disclaimer`

### Profile (5)

- `profile.card` _(caption)_
- `profile.overview` _(+rich)_
- `profile.membership`
- `profile.activity_empty`
- `profile.id`

### Leaderboard (5)

- `leaderboard.referrals` _(caption, +rich)_
- `leaderboard.row_template` _(fragment)_
- `leaderboard.empty`
- `leaderboard.your_rank`
- `leaderboard.rules`

### Alerts and watchlists (16)

- `alerts.menu`
- `alerts.new_prompt`
- `alerts.created`
- `alerts.triggered` _(caption)_
- `alerts.list`
- `alerts.row_template` _(fragment)_
- `alerts.empty`
- `alerts.deleted`
- `alerts.limit_reached`
- `alerts.invalid_price`
- `alerts.signal_prefs`
- `watchlist.home`
- `watchlist.added`
- `watchlist.removed`
- `watchlist.empty`
- `watchlist.full`

### Academy / education (14)

- `academy.menu`
- `academy.lesson`
- `academy.what_is_xauusd`
- `academy.reading_signal`
- `academy.tp_sl`
- `academy.risk_basics`
- `academy.sessions`
- `academy.news_risk`
- `academy.position_size`
- `academy.quiz_prompt`
- `academy.quiz_correct`
- `academy.quiz_wrong`
- `academy.glossary` _(+rich)_
- `academy.complete` _(caption)_

### Support (11)

- `support.menu`
- `support.new_prompt`
- `support.ticket_opened`
- `support.ticket_received`
- `support.reply`
- `support.closed`
- `support.list`
- `support.faq` _(+rich)_
- `support.payment_help`
- `support.contact`
- `support.outside_hours`

### VIP membership (10)

- `vip.overview` _(+rich)_
- `vip.plans` _(+rich)_
- `vip.plan_row` _(fragment)_
- `vip.plan_detail`
- `vip.benefits`
- `vip.active` _(caption)_
- `vip.inactive`
- `vip.compare` _(+rich)_
- `vip.locked_feature`
- `vip.expiring_soon`

### Stars payments (25)

- `payment.invoice_intro`
- `payment.invoice_title` _(plain)_
- `payment.invoice_description` _(plain)_
- `payment.invoice_label` _(plain)_
- `payment.precheckout_failed` _(plain)_
- `payment.success` _(caption)_
- `payment.failed`
- `payment.cancelled`
- `payment.duplicate`
- `payment.refund_started`
- `payment.refund_done`
- `payment.refund_declined`
- `payment.renewal_success`
- `payment.renewal_failed`
- `payment.renewal_manage`
- `payment.expiry_reminder`
- `payment.expiry_tomorrow`
- `payment.expired`
- `payment.cancel_confirm`
- `payment.cancel_done`
- `payment.cancel_kept`
- `payment.history` _(+rich)_
- `payment.row_template` _(fragment)_
- `payment.history_empty`
- `payment.stars_note`

### VIP channel access (10)

- `vip_access.invite`
- `vip_access.granted`
- `vip_access.denied`
- `vip_access.join_approved`
- `vip_access.join_declined`
- `vip_access.expired`
- `vip_access.removed`
- `vip_access.link_expired`
- `vip_access.already_member`
- `vip_access.not_configured`

### Referrals and commissions (25)

- `referral.hub` _(+rich)_
- `referral.link`
- `referral.share_text`
- `referral.new_join`
- `referral.qualified`
- `referral.commission_earned`
- `referral.commission_hold`
- `referral.commission_released`
- `referral.commission_reversed`
- `referral.balance`
- `referral.payout_request`
- `referral.payout_confirm`
- `referral.payout_submitted`
- `referral.payout_below_min`
- `referral.payout_invalid_amount`
- `referral.payout_approved`
- `referral.payout_paid`
- `referral.payout_rejected`
- `referral.payout_pending_exists`
- `referral.history` _(+rich)_
- `referral.row_template` _(fragment)_
- `referral.history_empty`
- `referral.no_referrals`
- `referral.rules` _(+rich)_
- `referral.destination_prompt`

### Owner admin desk (54)

- `admin.denied`
- `admin.signal_queue`
- `admin.signal_queue_empty`
- `admin.signal_review` _(caption, +rich)_
- `admin.signal_approved`
- `admin.signal_reject_reason`
- `admin.signal_rejected`
- `admin.signal_edit_prompt`
- `admin.signal_edit_invalid`
- `admin.signal_manual_close`
- `admin.auto_publish_on`
- `admin.auto_publish_off`
- `admin.broadcast_prompt`
- `admin.broadcast_audience`
- `admin.broadcast_preview`
- `admin.broadcast_confirm`
- `admin.broadcast_started`
- `admin.broadcast_progress`
- `admin.broadcast_done`
- `admin.broadcast_cancelled`
- `admin.members_menu`
- `admin.member_lookup_prompt`
- `admin.member_detail` _(+rich)_
- `admin.member_not_found`
- `admin.member_banned`
- `admin.member_unbanned`
- `admin.member_grant_vip`
- `admin.member_revoke_vip`
- `admin.payout_queue`
- `admin.payout_review`
- `admin.payout_mark_paid`
- `admin.settings` _(+rich)_
- `admin.settings_saved`
- `admin.price_prompt`
- `admin.price_updated`
- `admin.commission_prompt`
- `admin.commission_updated`
- `admin.channels`
- `admin.card_editor`
- `admin.card_template`
- `admin.card_preview` _(caption)_
- `admin.card_saved`
- `admin.card_reset_confirm`
- `admin.card_reset`
- `admin.ai_status`
- `admin.ai_enabled`
- `admin.ai_disabled`
- `admin.ai_test_result`
- `admin.stats`
- `admin.stats_trading`
- `admin.stats_finance` _(+rich)_
- `admin.health`
- `admin.maintenance_on`
- `admin.maintenance_off`

### Owner log group events (25)

- `log.new_member`
- `log.referral_join`
- `log.signal_created`
- `log.signal_published`
- `log.signal_result`
- `log.signal_rejected`
- `log.payment_success`
- `log.payment_failed`
- `log.payment_refund`
- `log.vip_join`
- `log.vip_left`
- `log.membership_expired`
- `log.commission_created`
- `log.payout_request`
- `log.payout_decision`
- `log.support_ticket`
- `log.broadcast`
- `log.settings_change`
- `log.card_change`
- `log.ai_toggle`
- `log.ai_provider_down`
- `log.feed_issue`
- `log.maintenance`
- `log.error`
- `log.startup`

### Errors (12)

- `error.generic`
- `error.not_found`
- `error.permission`
- `error.invalid_input`
- `error.market_data`
- `error.database`
- `error.payment`
- `error.timeout`
- `error.stale_button`
- `error.feature_disabled`
- `error.chart_render`
- `error.session_expired`

### Rate limits (5)

- `rate.slow_down`
- `rate.button_spam` _(plain)_
- `rate.broadcast_wait`
- `rate.alert_limit`
- `rate.ticket_limit`

### Maintenance (4)

- `maintenance.active`
- `maintenance.scheduled`
- `maintenance.ended`
- `maintenance.read_only`

### AI-off fallback replies (6)

- `ai.off_fallback`
- `ai.unavailable`
- `ai.commentary_unavailable`
- `ai.question_fallback`
- `ai.news_summary_fallback`
- `ai.disabled_notice`

### Settings and language (12)

- `settings.menu`
- `settings.language`
- `settings.language_saved`
- `settings.language_unavailable`
- `settings.timezone`
- `settings.timezone_saved`
- `settings.notifications`
- `settings.notifications_saved`
- `settings.quiet_hours`
- `settings.quiet_saved`
- `settings.privacy`
- `settings.deletion_requested`

### Legal and risk disclaimer (6)

- `legal.risk_disclaimer` _(+rich)_
- `legal.risk_short`
- `legal.terms`
- `legal.no_advice`
- `legal.past_performance`
- `legal.refund_policy`
