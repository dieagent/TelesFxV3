-- Membership, Stars payments, VIP access, commissions, payouts, domain events.
-- Additive. Does not insert prices, commission rates, or labels.

alter table memberships add column if not exists telegram_user_id bigint;
alter table memberships add column if not exists telegram_payment_charge_id text;
alter table memberships add column if not exists invoice_payload text;
alter table memberships add column if not exists auto_renew boolean not null default true;
alter table memberships add column if not exists canceled_at timestamptz;
alter table memberships add column if not exists reminder_sent_at timestamptz;
alter table memberships add column if not exists access_state text;
alter table memberships add column if not exists source text;
alter table memberships add column if not exists billing_mode text;

create unique index if not exists memberships_user_uidx on memberships (user_id);

alter table payments add column if not exists telegram_user_id bigint;
alter table payments add column if not exists invoice_payload text;
alter table payments add column if not exists is_recurring boolean not null default false;
alter table payments add column if not exists is_first_recurring boolean not null default false;
alter table payments add column if not exists subscription_expiration_date timestamptz;
alter table payments add column if not exists refunded_at timestamptz;
alter table payments add column if not exists membership_id bigint;

alter table telegram_invite_links add column if not exists user_id bigint references users(id);
alter table telegram_invite_links add column if not exists telegram_user_id bigint;
alter table telegram_invite_links add column if not exists kind text;
alter table telegram_invite_links add column if not exists expires_at timestamptz;
alter table telegram_invite_links add column if not exists revoked_at timestamptz;

alter table payout_records add column if not exists requested_by bigint;
alter table payout_records add column if not exists decided_by bigint;
alter table payout_records add column if not exists decided_at timestamptz;
alter table payout_records add column if not exists note text;

alter table referral_partners add column if not exists telegram_user_id bigint;

create table if not exists membership_events (
  id bigint generated always as identity primary key,
  membership_id bigint references memberships(id),
  user_id bigint not null references users(id),
  event_type text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists vip_channel_events (
  id bigint generated always as identity primary key,
  telegram_user_id bigint not null,
  chat_id bigint,
  event_type text not null,
  invite_link text,
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists payout_commissions (
  payout_id bigint not null references payout_records(id),
  commission_id bigint not null references commissions(id),
  primary key (payout_id, commission_id)
);

create table if not exists domain_events (
  id bigint generated always as identity primary key,
  event_type text not null,
  actor_telegram_id bigint,
  entity text,
  entity_id text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists domain_events_type_idx on domain_events (event_type, id desc);
create index if not exists memberships_expiry_idx on memberships (status, expires_at);
create index if not exists payments_user_idx on payments (user_id, created_at desc);
create index if not exists commissions_status_idx on commissions (status, created_at);

alter table membership_events enable row level security;
alter table vip_channel_events enable row level security;
alter table payout_commissions enable row level security;
alter table domain_events enable row level security;
