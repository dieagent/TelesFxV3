create table if not exists chat_nav_state (
  chat_id bigint primary key,
  last_bot_message_id bigint,
  last_screen text,
  history text[] not null default '{}',
  prefs jsonb not null default '{}'::jsonb,
  reply_keyboard_cleared boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists chat_cleanup (
  id bigint generated always as identity primary key,
  chat_id bigint not null,
  message_id bigint not null,
  delete_after timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists user_desk_prefs (
  user_id bigint primary key references users(id) on delete cascade,
  timezone text not null default 'Asia/Kolkata',
  notify_new_signal boolean not null default true,
  notify_tp_sl boolean not null default true,
  notify_market_open boolean not null default true,
  notify_vip_expiry boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists signal_views (
  user_id bigint not null references users(id) on delete cascade,
  signal_id bigint not null references signals(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (user_id, signal_id)
);

alter table chat_nav_state enable row level security;
alter table chat_cleanup enable row level security;
alter table user_desk_prefs enable row level security;
alter table signal_views enable row level security;

insert into system_settings (key, value)
values
  ('display_timezone', '"Asia/Kolkata"'::jsonb),
  ('menu_config', '{
    "chartTimeframes": ["M5","M15","M30","H1","H4","D1"],
    "home": {
      "hubs": [
        {"id":"signals","label":"Signals","emoji":"new_signal","callback":"hub:sig","enabled":true},
        {"id":"market","label":"Market","emoji":"chart_up","callback":"hub:mkt","enabled":true},
        {"id":"vip","label":"VIP","emoji":"vip","callback":"hub:vip","enabled":true},
        {"id":"me","label":"Me","emoji":"welcome","callback":"hub:me","enabled":true}
      ],
      "footer": [
        {"id":"academy","label":"Academy","emoji":"analysis","callback":"hub:aca","enabled":true},
        {"id":"support","label":"Support","emoji":"support","callback":"hub:sup","enabled":true}
      ],
      "cta": {
        "new": {"label":"See today''s setup","callback":"sig:today"},
        "free": {"label":"Unlock VIP","callback":"vip:plans"},
        "vip": {"label":"Today''s signals","callback":"sig:today"},
        "expiring": {"label":"Renew VIP","callback":"vip:renew"},
        "closed": {"label":"Market mood","callback":"mkt:mood"},
        "active": {"label":"Open active signal","callback":"sig:today"}
      }
    }
  }'::jsonb)
on conflict (key) do nothing;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'teles_fx_app') then
    execute 'grant select, insert, update, delete on chat_nav_state, chat_cleanup, user_desk_prefs, signal_views to teles_fx_app';
    execute 'grant usage, select on all sequences in schema public to teles_fx_app';
  end if;
end $$;
