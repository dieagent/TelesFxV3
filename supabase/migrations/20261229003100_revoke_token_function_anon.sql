-- The token functions must not be callable by anonymous or signed-in API roles.

do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'read_telegram_bot_token'
  ) then
    execute 'revoke all on function public.read_telegram_bot_token() from public';
    execute 'revoke all on function public.store_telegram_bot_token(text) from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke all on function public.read_telegram_bot_token() from anon, authenticated';
      execute 'revoke all on function public.store_telegram_bot_token(text) from anon, authenticated';
    end if;
    if exists (select 1 from pg_roles where rolname = 'teles_fx_app') then
      execute 'grant execute on function public.read_telegram_bot_token() to teles_fx_app';
      execute 'grant execute on function public.store_telegram_bot_token(text) to teles_fx_app';
    end if;
  end if;
end $$;
