-- Signal engine: approval mode, audit fields, desk events, monitor cursor.

alter table signal_proposals add column if not exists timeframe text;
alter table signal_proposals add column if not exists entry_zone_low numeric(18, 6);
alter table signal_proposals add column if not exists entry_zone_high numeric(18, 6);
alter table signal_proposals add column if not exists invalidation text;
alter table signal_proposals add column if not exists confidence numeric(6, 2);
alter table signal_proposals add column if not exists reason_codes jsonb not null default '[]'::jsonb;
alter table signal_proposals add column if not exists commentary text;
alter table signal_proposals add column if not exists commentary_source text;
alter table signal_proposals add column if not exists provider_code text;
alter table signal_proposals add column if not exists data_timestamp timestamptz;
alter table signal_proposals add column if not exists evidence jsonb not null default '{}'::jsonb;
alter table signal_proposals add column if not exists status text not null default 'open';

alter table signals add column if not exists confidence numeric(6, 2);
alter table signals add column if not exists reason_codes jsonb not null default '[]'::jsonb;
alter table signals add column if not exists original_stop_loss numeric(18, 6);
alter table signals add column if not exists break_even_applied boolean not null default false;
alter table signals add column if not exists last_monitored_open_time timestamptz;
alter table signals add column if not exists outcome text;
alter table signals add column if not exists exit_price numeric(18, 6);
alter table signals add column if not exists pips numeric(12, 4);
alter table signals add column if not exists r_multiple numeric(12, 4);
alter table signals add column if not exists source_evidence jsonb not null default '{}'::jsonb;
alter table signals add column if not exists approved_by bigint;
alter table signals add column if not exists approved_at timestamptz;

create table if not exists desk_events (
  id bigint generated always as identity primary key,
  event_type text not null,
  entity text,
  entity_id text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists desk_events_created_idx on desk_events (created_at desc);
create index if not exists desk_events_type_idx on desk_events (event_type, id desc);

create table if not exists signal_monitor_cursors (
  signal_id bigint primary key references signals(id),
  timeframe text not null,
  last_open_time timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists backtest_runs (
  id bigint generated always as identity primary key,
  instrument text not null default 'XAUUSD',
  provider_code text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  candle_from timestamptz,
  candle_to timestamptz,
  assumptions jsonb not null default '{}'::jsonb,
  report jsonb not null default '{}'::jsonb,
  status text not null default 'running'
);

insert into system_settings (key, value)
values
  ('signal_publish_mode', '"manual"'::jsonb),
  ('news_blackout_minutes_before', '30'::jsonb),
  ('news_blackout_minutes_after', '15'::jsonb),
  ('min_atr', '0.4'::jsonb),
  ('max_atr', '80'::jsonb),
  ('break_even_after_tp1', 'true'::jsonb),
  ('signal_expiry_hours', '24'::jsonb),
  ('pip_size', '0.1'::jsonb),
  ('adx_trend_min', '20'::jsonb),
  ('adx_range_max', '18'::jsonb),
  ('atr_stop_buffer', '0.2'::jsonb)
on conflict (key) do nothing;

alter table desk_events enable row level security;
alter table signal_monitor_cursors enable row level security;
alter table backtest_runs enable row level security;
