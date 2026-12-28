create table if not exists emoji_map (
  key text not null,
  custom_emoji_id text not null references emoji_library(custom_emoji_id) on delete cascade,
  weight integer not null default 1,
  primary key (key, custom_emoji_id)
);

create table if not exists copy_variants (
  situation text not null,
  variant_id text not null,
  body text not null,
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (situation, variant_id)
);

create table if not exists copy_rotation (
  chat_id text not null,
  situation text not null,
  recent text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (chat_id, situation)
);

alter table emoji_map enable row level security;
alter table copy_variants enable row level security;
alter table copy_rotation enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'teles_fx_app') then
    execute 'grant select, insert, update, delete on emoji_map, copy_variants, copy_rotation to teles_fx_app';
  end if;
end $$;
