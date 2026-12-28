-- Owner panel sessions and the promo toggle on the existing desk prefs table.
-- Emoji pools stay in emoji_map. Copy rotation stays in copy_variants.

alter table user_desk_prefs add column if not exists notify_promos boolean not null default true;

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

alter table owner_panel_sessions enable row level security;
alter table panel_messages enable row level security;

insert into system_settings (key, value)
values
  ('notification_defaults', '{"new_signals":true,"tp_sl_hits":true,"market_open":true,"vip_expiry":true,"promos":true}'::jsonb),
  ('owner_panel_copy', '{}'::jsonb),
  ('notification_copy', '{}'::jsonb)
on conflict (key) do nothing;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'teles_fx_app') then
    execute 'grant select, insert, update, delete on owner_panel_sessions, panel_messages to teles_fx_app';
  end if;
end $$;
