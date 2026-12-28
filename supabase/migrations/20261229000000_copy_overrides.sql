-- Owner-editable copy overrides on top of content/copy/messages.en.json.

create table if not exists copy_overrides (
  locale text not null default 'en',
  key text not null,
  body text,
  buttons jsonb,
  rich jsonb,
  updated_by bigint,
  updated_at timestamptz not null default now(),
  primary key (locale, key)
);

create table if not exists copy_override_drafts (
  locale text not null default 'en',
  key text not null,
  body text,
  buttons jsonb,
  rich jsonb,
  updated_by bigint,
  updated_at timestamptz not null default now(),
  primary key (locale, key)
);

alter table copy_overrides enable row level security;
alter table copy_override_drafts enable row level security;
