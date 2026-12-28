-- AI usage, cache, and owner-review drafts. Additive.

create table if not exists ai_usage_logs (
  id bigint generated always as identity primary key,
  task text not null,
  provider text not null,
  model text not null,
  status text not null,
  latency_ms integer,
  prompt_tokens integer,
  completion_tokens integer,
  cache_hit boolean not null default false,
  error text,
  created_at timestamptz not null default now()
);

create index if not exists ai_usage_logs_created_idx on ai_usage_logs (created_at desc);

create table if not exists ai_response_cache (
  cache_key text primary key,
  task text not null,
  provider text not null,
  model text not null,
  response text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists ai_drafts (
  id bigint generated always as identity primary key,
  kind text not null,
  status text not null default 'pending_owner',
  body text not null,
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table ai_usage_logs enable row level security;
alter table ai_response_cache enable row level security;
alter table ai_drafts enable row level security;
