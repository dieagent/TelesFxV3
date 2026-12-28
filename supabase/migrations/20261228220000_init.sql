-- Teles Fx V3 initial schema. Additive. UTC timestamptz. Identity keys.

create table if not exists users (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  locale text not null default 'en',
  risk_accepted_at timestamptz,
  onboarding_completed_at timestamptz,
  is_blocked boolean not null default false
);

create table if not exists telegram_accounts (
  id bigint generated always as identity primary key,
  user_id bigint not null references users(id),
  telegram_user_id bigint not null unique,
  username text,
  first_name text,
  last_name text,
  language_code text,
  is_premium boolean,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists admin_roles (
  id bigint generated always as identity primary key,
  telegram_user_id bigint not null unique,
  role text not null check (role in ('owner', 'admin', 'analyst')),
  created_at timestamptz not null default now()
);

create table if not exists instruments (
  id bigint generated always as identity primary key,
  symbol text not null unique,
  display_name text not null,
  asset_class text not null default 'metal',
  price_precision integer not null default 3,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists instrument_aliases (
  id bigint generated always as identity primary key,
  instrument_id bigint not null references instruments(id),
  provider_code text not null,
  alias text not null,
  unique (provider_code, alias)
);

create table if not exists market_data_providers (
  id bigint generated always as identity primary key,
  code text not null unique,
  display_name text not null,
  kind text not null,
  requires_key boolean not null default false,
  is_enabled boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists market_raw_payloads (
  id bigint generated always as identity primary key,
  provider_code text not null,
  endpoint text not null,
  received_at timestamptz not null default now(),
  payload jsonb not null
);

create table if not exists market_quotes (
  id bigint generated always as identity primary key,
  provider_id bigint not null references market_data_providers(id),
  instrument_id bigint not null references instruments(id),
  bid numeric(18, 6),
  ask numeric(18, 6),
  mid numeric(18, 6),
  spread numeric(18, 6),
  source_timestamp timestamptz not null,
  received_at timestamptz not null default now(),
  source_label text,
  is_stale boolean not null default false,
  raw_payload_id bigint references market_raw_payloads(id)
);

create index if not exists market_quotes_lookup_idx
  on market_quotes (instrument_id, provider_id, source_timestamp desc);

create table if not exists market_candles (
  id bigint generated always as identity primary key,
  provider_id bigint not null references market_data_providers(id),
  instrument_id bigint not null references instruments(id),
  timeframe text not null check (timeframe in ('M1','M5','M15','M30','H1','H4','D1')),
  open_time timestamptz not null,
  open numeric(18, 6) not null,
  high numeric(18, 6) not null,
  low numeric(18, 6) not null,
  close numeric(18, 6) not null,
  volume numeric(18, 6),
  tick_volume numeric(18, 6),
  is_complete boolean not null,
  source_timestamp timestamptz not null,
  received_at timestamptz not null default now(),
  unique (provider_id, instrument_id, timeframe, open_time)
);

create index if not exists market_candles_lookup_idx
  on market_candles (instrument_id, timeframe, open_time desc);

create table if not exists data_health_events (
  id bigint generated always as identity primary key,
  provider_code text not null,
  status text not null,
  detail text,
  created_at timestamptz not null default now()
);

create table if not exists strategy_definitions (
  id bigint generated always as identity primary key,
  code text not null unique,
  name text not null,
  version integer not null default 1,
  config jsonb not null default '{}'::jsonb,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists analysis_runs (
  id bigint generated always as identity primary key,
  instrument_id bigint not null references instruments(id),
  provider_id bigint references market_data_providers(id),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null,
  evidence jsonb not null default '{}'::jsonb,
  data_cutoff timestamptz
);

create table if not exists strategy_results (
  id bigint generated always as identity primary key,
  analysis_run_id bigint not null references analysis_runs(id),
  strategy_code text not null,
  direction text,
  status text not null,
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists signal_proposals (
  id bigint generated always as identity primary key,
  analysis_run_id bigint references analysis_runs(id),
  strategy_code text not null,
  instrument_id bigint not null references instruments(id),
  direction text not null check (direction in ('LONG','SHORT')),
  entry numeric(18, 6) not null,
  stop_loss numeric(18, 6) not null,
  tp1 numeric(18, 6),
  tp2 numeric(18, 6),
  tp3 numeric(18, 6),
  reward_risk numeric(12, 4),
  validation_status text not null check (validation_status in ('APPROVED','REJECTED','NEEDS_REVIEW')),
  validation_reasons jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists signals (
  id bigint generated always as identity primary key,
  public_id text not null unique,
  proposal_id bigint references signal_proposals(id),
  instrument_id bigint not null references instruments(id),
  strategy_code text not null,
  direction text not null check (direction in ('LONG','SHORT')),
  timeframe text not null,
  status text not null,
  entry numeric(18, 6) not null,
  entry_zone_low numeric(18, 6),
  entry_zone_high numeric(18, 6),
  stop_loss numeric(18, 6) not null,
  invalidation text,
  reward_risk numeric(12, 4),
  analysis_summary text,
  commentary_source text,
  provider_code text not null,
  data_timestamp timestamptz not null,
  expires_at timestamptz,
  published_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists signal_targets (
  id bigint generated always as identity primary key,
  signal_id bigint not null references signals(id),
  target_index integer not null,
  price numeric(18, 6) not null,
  hit_at timestamptz,
  unique (signal_id, target_index)
);

create table if not exists signal_events (
  id bigint generated always as identity primary key,
  signal_id bigint not null references signals(id),
  event_key text not null,
  from_status text,
  to_status text not null,
  price numeric(18, 6),
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (signal_id, event_key)
);

create table if not exists signal_chart_artifacts (
  id bigint generated always as identity primary key,
  signal_id bigint references signals(id),
  instrument_id bigint not null references instruments(id),
  timeframe text not null,
  provider_code text not null,
  candle_from timestamptz not null,
  candle_to timestamptz not null,
  candle_count integer not null,
  generated_at timestamptz not null default now(),
  sha256 text,
  storage_path text
);

create table if not exists telegram_messages (
  id bigint generated always as identity primary key,
  chat_id bigint not null,
  message_id bigint not null,
  signal_id bigint references signals(id),
  kind text not null,
  created_at timestamptz not null default now(),
  unique (chat_id, message_id)
);

create table if not exists referral_partners (
  id bigint generated always as identity primary key,
  user_id bigint references users(id),
  code text not null unique,
  display_name text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists telegram_invite_links (
  id bigint generated always as identity primary key,
  partner_id bigint references referral_partners(id),
  invite_link text not null unique,
  chat_id bigint,
  created_at timestamptz not null default now()
);

create table if not exists referral_attributions (
  id bigint generated always as identity primary key,
  referred_user_id bigint not null unique references users(id),
  partner_id bigint not null references referral_partners(id),
  source text not null,
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists subscription_plans (
  id bigint generated always as identity primary key,
  code text not null unique,
  name text not null,
  stars_price integer,
  duration_days integer,
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists memberships (
  id bigint generated always as identity primary key,
  user_id bigint not null references users(id),
  plan_id bigint references subscription_plans(id),
  status text not null,
  started_at timestamptz,
  expires_at timestamptz,
  payment_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists payments (
  id bigint generated always as identity primary key,
  user_id bigint not null references users(id),
  plan_id bigint references subscription_plans(id),
  provider text not null,
  provider_payment_id text not null,
  currency text not null,
  amount numeric(18, 6) not null,
  status text not null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, provider_payment_id)
);

create table if not exists payment_events (
  id bigint generated always as identity primary key,
  payment_id bigint not null references payments(id),
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists commission_rules (
  id bigint generated always as identity primary key,
  version integer not null,
  plan_code text,
  kind text not null check (kind in ('percent','fixed')),
  percent numeric(8, 4),
  fixed_amount numeric(18, 6),
  hold_days integer,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (version, plan_code)
);

create table if not exists commissions (
  id bigint generated always as identity primary key,
  partner_id bigint not null references referral_partners(id),
  payment_id bigint not null references payments(id),
  rule_id bigint not null references commission_rules(id),
  amount numeric(18, 6) not null,
  currency text not null,
  status text not null check (status in ('PENDING','APPROVED','PAYABLE','PAID','REVERSED','REJECTED')),
  created_at timestamptz not null default now(),
  unique (payment_id, partner_id)
);

create table if not exists commission_events (
  id bigint generated always as identity primary key,
  commission_id bigint not null references commissions(id),
  from_status text,
  to_status text not null,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists payout_records (
  id bigint generated always as identity primary key,
  partner_id bigint not null references referral_partners(id),
  amount numeric(18, 6) not null,
  currency text not null,
  status text not null,
  created_at timestamptz not null default now()
);

create table if not exists watchlists (
  id bigint generated always as identity primary key,
  user_id bigint not null references users(id),
  instrument_id bigint not null references instruments(id),
  created_at timestamptz not null default now(),
  unique (user_id, instrument_id)
);

create table if not exists price_alerts (
  id bigint generated always as identity primary key,
  user_id bigint not null references users(id),
  instrument_id bigint not null references instruments(id),
  direction text not null check (direction in ('above','below')),
  price numeric(18, 6) not null,
  is_active boolean not null default true,
  triggered_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists support_threads (
  id bigint generated always as identity primary key,
  user_id bigint not null references users(id),
  status text not null default 'open',
  topic text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists education_progress (
  id bigint generated always as identity primary key,
  user_id bigint not null references users(id),
  lesson_code text not null,
  completed_at timestamptz not null default now(),
  unique (user_id, lesson_code)
);

create table if not exists broadcast_jobs (
  id bigint generated always as identity primary key,
  kind text not null,
  payload jsonb not null,
  status text not null default 'queued',
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create table if not exists broadcast_recipients (
  id bigint generated always as identity primary key,
  job_id bigint not null references broadcast_jobs(id),
  chat_id bigint not null,
  status text not null default 'queued',
  attempts integer not null default 0,
  last_error text,
  sent_at timestamptz,
  unique (job_id, chat_id)
);

create table if not exists telegram_updates (
  update_id bigint primary key,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  status text not null default 'received'
);

create table if not exists system_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists audit_logs (
  id bigint generated always as identity primary key,
  actor_telegram_id bigint,
  action text not null,
  entity text,
  entity_id text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists background_jobs (
  id bigint generated always as identity primary key,
  name text not null,
  status text not null,
  detail jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

insert into instruments (symbol, display_name, asset_class, price_precision)
values ('XAUUSD', 'Gold vs US Dollar', 'metal', 3)
on conflict (symbol) do nothing;

insert into market_data_providers (code, display_name, kind, requires_key, notes)
values
  ('biquote', 'biquote', 'aggregator', false, 'Indicative third-party XAUUSD feed. Not exchange-licensed.'),
  ('swissquote', 'Swissquote public BBO', 'dealer_quote', false, 'Quote cross-check only.'),
  ('twelve_data', 'Twelve Data', 'vendor', true, 'Requires TWELVE_DATA_API_KEY.'),
  ('oanda', 'OANDA v20', 'broker', true, 'Requires OANDA credentials.')
on conflict (code) do nothing;

insert into instrument_aliases (instrument_id, provider_code, alias)
select i.id, v.provider_code, v.alias
from instruments i
join (values
  ('biquote', 'XAUUSD'),
  ('swissquote', 'XAU/USD'),
  ('twelve_data', 'XAU/USD'),
  ('oanda', 'XAU_USD')
) as v(provider_code, alias) on true
where i.symbol = 'XAUUSD'
on conflict (provider_code, alias) do nothing;

insert into strategy_definitions (code, name, config)
values
  ('trend_continuation', 'Trend continuation', '{"adxMin": 20}'::jsonb),
  ('pullback_entry', 'Pullback entry', '{}'::jsonb),
  ('breakout_retest', 'Breakout and retest', '{}'::jsonb),
  ('liquidity_sweep', 'Liquidity sweep and reversal', '{}'::jsonb),
  ('range_bound', 'Range-bound setup', '{"adxMax": 18}'::jsonb)
on conflict (code) do nothing;

insert into system_settings (key, value)
values
  ('kill_switch', 'false'::jsonb),
  ('publication_enabled', 'false'::jsonb),
  ('max_concurrent_signals', '3'::jsonb),
  ('min_reward_risk', '1.5'::jsonb),
  ('max_spread', '1.5'::jsonb),
  ('quote_stale_seconds', '120'::jsonb),
  ('cross_check_tolerance', '3.0'::jsonb),
  ('brand_name', '"TELES FX V3"'::jsonb)
on conflict (key) do nothing;

alter table users enable row level security;
alter table telegram_accounts enable row level security;
alter table admin_roles enable row level security;
alter table instruments enable row level security;
alter table instrument_aliases enable row level security;
alter table market_data_providers enable row level security;
alter table market_raw_payloads enable row level security;
alter table market_quotes enable row level security;
alter table market_candles enable row level security;
alter table data_health_events enable row level security;
alter table strategy_definitions enable row level security;
alter table analysis_runs enable row level security;
alter table strategy_results enable row level security;
alter table signal_proposals enable row level security;
alter table signals enable row level security;
alter table signal_targets enable row level security;
alter table signal_events enable row level security;
alter table signal_chart_artifacts enable row level security;
alter table telegram_messages enable row level security;
alter table referral_partners enable row level security;
alter table telegram_invite_links enable row level security;
alter table referral_attributions enable row level security;
alter table subscription_plans enable row level security;
alter table memberships enable row level security;
alter table payments enable row level security;
alter table payment_events enable row level security;
alter table commission_rules enable row level security;
alter table commissions enable row level security;
alter table commission_events enable row level security;
alter table payout_records enable row level security;
alter table watchlists enable row level security;
alter table price_alerts enable row level security;
alter table support_threads enable row level security;
alter table education_progress enable row level security;
alter table broadcast_jobs enable row level security;
alter table broadcast_recipients enable row level security;
alter table telegram_updates enable row level security;
alter table system_settings enable row level security;
alter table audit_logs enable row level security;
alter table background_jobs enable row level security;
