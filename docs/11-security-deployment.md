# Security and deployment plan

## Secrets

Store in Vercel and Supabase environment settings, never in git:

- `TELEGRAM_BOT_TOKEN`, or the encrypted token stored by `POST /api/telegram/bootstrap`
- `TELEGRAM_BOT_ID`
- `TELEGRAM_WEBHOOK_SECRET`
- `OWNER_TELEGRAM_IDS`
- `DATABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` if the REST client is used
- `CRON_SECRET`
- `DASHBOARD_SECRET`
- Optional market-data and AI keys

Logs redact tokens, authorization headers, and payment payloads.

## Access control

- Owner commands require the Telegram user id to be listed in `OWNER_TELEGRAM_IDS` or `admin_roles`.
- Dashboard requires `DASHBOARD_SECRET`.
- Webhook requires `X-Telegram-Bot-Api-Secret-Token`.
- Job routes require `CRON_SECRET` or the Vercel schedule identity.
- RLS is enabled. Browser clients do not receive the service role.

## Deployment

1. Apply `supabase/migrations`.
2. Set Vercel environment variables.
3. Deploy the Next.js app to the `teles ads` Vercel team.
4. Set the Telegram webhook to `https://<deployment>/api/telegram/webhook` with the secret token.
5. Confirm `/api/health` reports database and market-data status without printing secrets.

## Reliability

- Unique Telegram update ids make webhook retries safe.
- `/api/jobs/tick` takes a database lease so the 1-minute Supabase cron and the 15-minute Vercel cron can overlap safely. The cron secret is stored in Supabase Vault, not in git.
- Bot copy loads from `content/copy/messages.en.json`, with owner drafts in `copy_override_drafts` and published overrides in `copy_overrides`.
- Broadcast jobs are queued and retried.
- Kill switch stops new publication and leaves monitoring and history intact.
- Provider outages mark data unhealthy and block publication.

## Out of scope

No broker order placement, no customer fund movement, no Mini App.
