-- Schedule POST /api/jobs/tick every minute.
-- The CRON_SECRET lives in Vault under the name teles_fx_cron_secret.
-- This migration never stores the secret value.
-- Local PGlite skips this block because pg_cron, pg_net, and Vault are absent.

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_available_extensions where name = 'pg_net')
     or not exists (select 1 from pg_namespace where nspname = 'vault') then
    raise notice 'skipping pg_cron market tick schedule: required extensions are unavailable';
    return;
  end if;

  create extension if not exists pg_cron;
  create extension if not exists pg_net with schema extensions;

  execute $fn$
    create or replace function public.invoke_market_tick()
    returns bigint
    language plpgsql
    security definer
    set search_path = ''
    as $body$
    declare
      secret text;
      request_id bigint;
    begin
      select decrypted_secret
        into secret
        from vault.decrypted_secrets
       where name = 'teles_fx_cron_secret';

      if secret is null or length(btrim(secret)) = 0 then
        raise exception 'vault secret teles_fx_cron_secret is not set';
      end if;

      select net.http_post(
        url := 'https://teles-fx-v3.vercel.app/api/jobs/tick',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || secret
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000
      )
        into request_id;

      return request_id;
    end;
    $body$;
  $fn$;

  revoke all on function public.invoke_market_tick() from public;
  revoke all on function public.invoke_market_tick() from anon, authenticated;

  if exists (select 1 from cron.job where jobname = 'teles-fx-market-tick') then
    perform cron.unschedule('teles-fx-market-tick');
  end if;

  perform cron.schedule(
    'teles-fx-market-tick',
    '* * * * *',
    'select public.invoke_market_tick()'
  );
end $$;
