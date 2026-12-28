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
