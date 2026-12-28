# Membership and commission flow

Commercial values stay unset until the owner supplies them. The bot does not invent a Stars price, fiat price, or commission percentage.

```mermaid
flowchart TD
  A[User opens bot] --> B{Start payload?}
  B -->|issued referral code| C[Store first-touch attribution]
  B -->|none| D[Organic]
  C --> E[Onboarding]
  D --> E
  E --> F[Membership status]
  F --> G{Owner configured a plan?}
  G -->|no| H[Show status only]
  G -->|yes| I[Create payment intent or Stars invoice]
  I --> J[Verified payment webhook or Telegram payment update]
  J --> K[Activate or renew membership]
  K --> L{Commission rule configured?}
  L -->|no| M[Record payment only]
  L -->|yes| N[Create PENDING commission from rule version]
  N --> O[Hold period]
  O --> P[APPROVED then PAYABLE]
  P --> Q[Owner marks PAID]
  J --> R[Refund or chargeback]
  R --> S[Reverse unpaid commission]
```

## Attribution

- Referral credit requires an issued code or invite link.
- If Telegram does not provide enough evidence, the join stays unattributed.
- Rejoin does not create a second credit.
- Leave and rejoin events are stored separately from attribution.

## Commission states

`PENDING`, `APPROVED`, `PAYABLE`, `PAID`, `REVERSED`, `REJECTED`.

Commission is calculated only from verified, non-refunded payments. Trading P/L is never an input.

## Payments

Telegram Stars is the first adapter because it stays inside Telegram. Fiat providers can be added later. Raw card data is never stored. Payment updates are idempotent.

## Runtime behaviour

- Prices, duration, commission percent, hold days, minimum payout, reminder days, and button labels are read from `subscription_plans`, `commission_rules`, and `system_settings`. This module does not write commercial defaults.
- A 30-day Stars subscription is created with `createInvoiceLink` and `subscription_period` 2592000, because Bot API `sendInvoice` does not accept that parameter. One-time plans use `sendInvoice` with currency `XTR`.
- `pre_checkout_query` answers within Telegram's 10-second window after checking currency, payload ownership, stored plan price, and block status. No invite or membership write happens before that answer. `successful_payment` is the only event that activates membership.
- Telegram does not notify the bot when a subscription simply expires. The cron tick sweeps expired memberships and revokes VIP channel access.
- Renewals use `is_recurring` and `subscription_expiration_date`. Cancel, resume, and failed renewals arrive as `subscription` updates. The bot can also call `editUserStarSubscription`.
- VIP channel access uses a join-request invite after payment, auto-approves active members, and removes expired members. `createChatSubscriptionInviteLink` is used only when settings set `vip_access_mode` to `channel_subscription`.
- Domain events are appended to `domain_events` for payments, subscriptions, referrals, VIP access, commissions, and payouts. The owner log group can mirror those rows.
- `/paysupport` and `/terms` are available. Terms text is shown only after the owner stores `terms_text`.
