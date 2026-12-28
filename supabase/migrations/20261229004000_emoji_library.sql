-- Owner-imported custom emoji packs. Ids come from Telegram, never from source.

create table if not exists emoji_packs (
  set_name text primary key,
  title text not null,
  sticker_count integer not null default 0,
  is_default boolean not null default false,
  imported_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists emoji_library (
  custom_emoji_id text primary key,
  set_name text not null references emoji_packs(set_name) on delete cascade,
  emoji text not null default '',
  position integer not null default 0,
  format text not null default 'static',
  tags text[] not null default '{}',
  updated_at timestamptz not null default now()
);

create index if not exists emoji_library_set_idx on emoji_library (set_name, position);
create index if not exists emoji_library_tags_idx on emoji_library using gin (tags);

create table if not exists emoji_key_overrides (
  key text primary key,
  custom_emoji_id text not null references emoji_library(custom_emoji_id) on delete cascade,
  updated_at timestamptz not null default now()
);

create table if not exists emoji_pending_set (
  telegram_user_id bigint primary key,
  key text not null,
  created_at timestamptz not null default now()
);

alter table emoji_packs enable row level security;
alter table emoji_library enable row level security;
alter table emoji_key_overrides enable row level security;
alter table emoji_pending_set enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'teles_fx_app') then
    execute 'grant select, insert, update, delete on emoji_packs, emoji_library, emoji_key_overrides, emoji_pending_set to teles_fx_app';
  end if;
end $$;
