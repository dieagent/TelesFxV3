-- Owner panel sessions, per-user notification settings, and stored desk copy defaults.
-- Additive. Copy and templates stay in system_settings so the owner can edit them.

create table if not exists notification_settings (
  user_id bigint primary key references users(id),
  new_signals boolean not null default true,
  tp_sl_hits boolean not null default true,
  market_open boolean not null default true,
  vip_expiry boolean not null default true,
  promos boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists owner_panel_sessions (
  telegram_user_id bigint primary key,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists panel_messages (
  chat_id bigint not null,
  telegram_user_id bigint not null,
  kind text not null default 'owner_panel',
  message_id bigint not null,
  updated_at timestamptz not null default now(),
  primary key (chat_id, telegram_user_id, kind)
);

alter table notification_settings enable row level security;
alter table owner_panel_sessions enable row level security;
alter table panel_messages enable row level security;

insert into system_settings (key, value)
values
  ('notification_defaults', '{"new_signals":true,"tp_sl_hits":true,"market_open":true,"vip_expiry":true,"promos":true}'::jsonb),
  ('emoji_vibe_pools', '{"gold":["🥇","✨","💛"],"calm":["🌙","🕊️","🌿"],"bold":["🔥","⚡","🎯"]}'::jsonb),
  ('menu_config', '{"hubs":["stats","signals","broadcast","settings","users"],"home_label":"Owner panel"}'::jsonb),
  ('copy_variants', '{"signal_post":"desk","broadcast":"desk"}'::jsonb),
  ('owner_panel_copy', '{}'::jsonb),
  ('notification_copy', '{}'::jsonb)
on conflict (key) do nothing;
