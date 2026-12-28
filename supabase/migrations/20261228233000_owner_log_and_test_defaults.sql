-- Owner log queue and TEST business defaults. Values are stored settings, not runtime hardcodes.

create table if not exists owner_log_queue (
  id bigint generated always as identity primary key,
  category text not null,
  body text not null,
  photo_base64 text,
  status text not null default 'queued',
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists owner_log_queue_status_idx on owner_log_queue (status, id);

create table if not exists owner_log_topics (
  category text primary key,
  thread_id bigint not null,
  updated_at timestamptz not null default now()
);

insert into system_settings (key, value) values
  ('owner_log_group_id', 'null'::jsonb),
  ('business_defaults_profile', '"test"'::jsonb),
  ('min_payout_stars', '1'::jsonb),
  ('commission_hold_days', '0'::jsonb),
  ('commission_percent', '10'::jsonb)
on conflict (key) do nothing;

insert into subscription_plans (code, name, stars_price, duration_days, is_active)
values
  ('vip_30d', 'VIP subscription (TEST default)', 1, 30, true),
  ('one_off', 'One-off package (TEST default)', 1, null, true)
on conflict (code) do update
set stars_price = excluded.stars_price,
    duration_days = excluded.duration_days,
    is_active = true,
    name = excluded.name;

insert into commission_rules (version, plan_code, kind, percent, fixed_amount, hold_days, is_active)
values (1, 'vip_30d', 'percent', 10, null, 0, true)
on conflict (version, plan_code) do update
set percent = excluded.percent,
    hold_days = excluded.hold_days,
    is_active = true;

alter table owner_log_queue enable row level security;
alter table owner_log_topics enable row level security;
