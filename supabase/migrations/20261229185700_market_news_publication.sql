-- News posting is separate from trading signal publication. Default off.
insert into system_settings (key, value, updated_at)
values ('news_publication_enabled', 'false'::jsonb, now())
on conflict (key) do nothing;

-- Persistent per-channel poll throttle and at-most-once delivery reservations.
-- No copies of articles or personal member data are retained.
create table if not exists public.market_news_poll_state (
  chat_id bigint primary key,
  last_polled_at timestamptz not null
);

create table if not exists public.market_news_alerts (
  chat_id bigint not null,
  dedupe_key text not null,
  link_hash text,
  kind text not null check (kind in ('news', 'calendar')),
  status text not null default 'reserved' check (status in ('reserved', 'sent', 'failed')),
  created_at timestamptz not null default now(),
  message_id bigint,
  sent_at timestamptz,
  primary key (chat_id, dedupe_key)
);

create unique index if not exists market_news_alert_link_uq
  on public.market_news_alerts (chat_id, link_hash) where link_hash is not null;
create index if not exists market_news_alerts_rate_idx
  on public.market_news_alerts (chat_id, kind, created_at);

alter table public.market_news_poll_state enable row level security;
alter table public.market_news_alerts enable row level security;
revoke all on public.market_news_poll_state, public.market_news_alerts from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname='anon') then
    execute 'revoke all on public.market_news_poll_state, public.market_news_alerts from anon';
  end if;
  if exists (select 1 from pg_roles where rolname='authenticated') then
    execute 'revoke all on public.market_news_poll_state, public.market_news_alerts from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname='teles_fx_app') then
    execute 'grant select, insert, update on public.market_news_poll_state, public.market_news_alerts to teles_fx_app';
    if exists (select 1 from pg_roles where rolname='teles_fx_app' and not rolbypassrls) then
      if not exists (select 1 from pg_policies where schemaname='public' and tablename='market_news_poll_state' and policyname='market_news_poll_app_only') then
        execute 'create policy market_news_poll_app_only on public.market_news_poll_state for all to teles_fx_app using (true) with check (true)';
      end if;
      if not exists (select 1 from pg_policies where schemaname='public' and tablename='market_news_alerts' and policyname='market_news_alerts_app_only') then
        execute 'create policy market_news_alerts_app_only on public.market_news_alerts for all to teles_fx_app using (true) with check (true)';
      end if;
    end if;
  end if;
end $$;
