-- Telegram token bootstrap: rate limits and encrypted fallback storage.
-- The bot token itself is never stored in plaintext.

create table if not exists bootstrap_attempts (
  id bigint generated always as identity primary key,
  ip text not null,
  attempted_at timestamptz not null default now(),
  outcome text not null
);

create index if not exists bootstrap_attempts_ip_idx on bootstrap_attempts (ip, attempted_at desc);

create table if not exists encrypted_secrets (
  name text primary key,
  ciphertext text not null,
  iv text not null,
  tag text not null,
  updated_at timestamptz not null default now()
);

alter table bootstrap_attempts enable row level security;
alter table encrypted_secrets enable row level security;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'vault') then
    execute $fn$
      create or replace function public.store_telegram_bot_token(secret text)
      returns void
      language plpgsql
      security definer
      set search_path = public, vault
      as $body$
      declare
        existing uuid;
      begin
        if secret is null or length(secret) < 20 then
          raise exception 'invalid secret';
        end if;
        select id into existing from vault.secrets where name = 'telegram_bot_token';
        if existing is null then
          perform vault.create_secret(secret, 'telegram_bot_token', 'Telegram bot token', null);
        else
          perform vault.update_secret(existing, secret, 'telegram_bot_token', 'Telegram bot token', null);
        end if;
      end;
      $body$;
    $fn$;

    execute $fn$
      create or replace function public.read_telegram_bot_token()
      returns text
      language sql
      security definer
      set search_path = public, vault
      as $body$
        select decrypted_secret from vault.decrypted_secrets where name = 'telegram_bot_token' limit 1;
      $body$;
    $fn$;

    execute 'revoke all on function public.store_telegram_bot_token(text) from public';
    execute 'revoke all on function public.read_telegram_bot_token() from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke all on function public.store_telegram_bot_token(text) from anon, authenticated';
      execute 'revoke all on function public.read_telegram_bot_token() from anon, authenticated';
    end if;

    if exists (select 1 from pg_roles where rolname = 'teles_fx_app') then
      execute 'grant execute on function public.store_telegram_bot_token(text) to teles_fx_app';
      execute 'grant execute on function public.read_telegram_bot_token() to teles_fx_app';
    end if;
  end if;

  if exists (select 1 from pg_roles where rolname = 'teles_fx_app') then
    execute 'grant select, insert, update, delete on bootstrap_attempts to teles_fx_app';
    execute 'grant select, insert, update, delete on encrypted_secrets to teles_fx_app';
    execute 'grant usage, select on all sequences in schema public to teles_fx_app';
  end if;
end $$;
