-- AI stays off until the owner enables it.
insert into system_settings (key, value)
values ('ai_enabled', 'false'::jsonb)
on conflict (key) do nothing;
