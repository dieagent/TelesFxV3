-- Retry-safe webhook idempotency. Additive.

alter table telegram_updates add column if not exists lease_expires_at timestamptz;
alter table telegram_updates add column if not exists attempts integer not null default 0;
alter table telegram_updates add column if not exists last_error text;
