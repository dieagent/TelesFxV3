-- Owner panel Home automation toggle. Adds editable copy and button styles only.
-- Does not change publication_enabled, signal_publish_mode, or kill_switch.
-- Existing owner edits are preserved on re-run.

insert into system_settings (key, value)
values ('owner_panel_copy', '{
  "automation_start": "{e:play} Start automation",
  "automation_pause": "{e:pause} Pause automation",
  "automation_start_yes": "{e:play} Yes, start automation",
  "automation_pause_yes": "{e:pause} Yes, pause automation",
  "automation_running": "{e:play} <b>Automation running</b> · {since}",
  "automation_paused": "{e:pause} <b>Automation paused</b> · {since}",
  "automation_killed": "{e:pause} <b>Automation paused by the kill switch</b> · {since}",
  "automation_manual": "{e:pause} <b>Automation paused</b> · manual publishing is available · {since}",
  "automation_since": "since {time}",
  "automation_default": "default setting, no change made yet",
  "automation_no_channel": "channel awaiting setup",
  "automation_start_title": "{e:play} Start automation?",
  "automation_pause_title": "{e:pause} Pause automation?",
  "automation_start_confirm": "{e:play} Start automatic publishing to signal channel <code>{channel}</code>? Every new signal that passes the quality checks will be posted there without separate approval.",
  "automation_start_kill": "{e:warning} Starting automation will also turn off the kill switch.",
  "automation_pause_confirm": "{e:pause} Pause automatic publishing to signal channel <code>{channel}</code>? No new signals will be sent while paused. Open signals will continue to be monitored and updated.",
  "automation_log_started": "{e:play} Automation started by {actor} at {time}. Automatic signals go to channel {channel}.",
  "automation_log_paused": "{e:pause} Automation paused by {actor} at {time}. New signals to channel {channel} are stopped; open signals remain monitored.",
  "automation_log_changed": "{e:settings} Publication settings changed by {actor} at {time}. Channel {channel}: publication {publication}, mode {mode}, kill switch {kill}.",
  "automation_system": "system",
  "automation_word_running": "running",
  "automation_word_paused": "paused",
  "automation_detail": "{e:new_signal} Signal channel <code>{channel}</code>. Open signals keep being monitored either way.",
  "automation_detail_2": "{e:new_signal} Automatic signals go to channel <code>{channel}</code>. Monitoring continues while paused.",
  "automation_detail_3": "{e:new_signal} Channel <code>{channel}</code> receives new automatic signals. Existing trades are always tracked.",
  "automation_detail_4": "{e:new_signal} New automatic setups are posted to <code>{channel}</code>. Open signals still receive updates.",
  "automation_detail_5": "{e:new_signal} Your destination channel is <code>{channel}</code>. TP and SL tracking never pauses.",
  "automation_detail_6": "{e:new_signal} Controls new signals for channel <code>{channel}</code>. Live trades remain under watch.",
  "automation_detail_7": "{e:new_signal} Automatic publishing target: <code>{channel}</code>. Existing signals continue to update.",
  "automation_detail_8": "{e:new_signal} The bot posts automatic setups to <code>{channel}</code> and keeps following open trades.",
  "automation_detail_9": "{e:new_signal} Channel <code>{channel}</code> is where new automatic signals appear. Monitoring stays active.",
  "automation_detail_10": "{e:new_signal} New automatic signals are sent to <code>{channel}</code>. Open positions keep their updates."
}'::jsonb)
on conflict (key) do update
set value = excluded.value || system_settings.value,
    updated_at = now()
where exists (select 1 from jsonb_object_keys(excluded.value) k where not (system_settings.value ? k));

insert into system_settings (key, value)
values ('desk_button_style', '{"icons":{"op:auto:start":"play","op:auto:start:yes":"play","op:auto:pause":"pause","op:auto:pause:yes":"pause"},"styles":{"op:auto:start":"success","op:auto:start:yes":"success","op:auto:pause":"danger","op:auto:pause:yes":"danger"}}'::jsonb)
on conflict (key) do update
set value = system_settings.value || jsonb_build_object(
      'icons', (excluded.value -> 'icons') || coalesce(system_settings.value -> 'icons', '{}'::jsonb),
      'styles', (excluded.value -> 'styles') || coalesce(system_settings.value -> 'styles', '{}'::jsonb)
    ),
    updated_at = now()
where exists (
  select 1 from jsonb_object_keys(excluded.value -> 'icons') k
  where not (coalesce(system_settings.value -> 'icons', '{}'::jsonb) ? k)
     or not (coalesce(system_settings.value -> 'styles', '{}'::jsonb) ? k)
);

insert into emoji_map (key, custom_emoji_id, weight)
select wanted.key, picked.custom_emoji_id, 1
from (values ('play', '▶'), ('pause', '⏸')) as wanted(key, emoji)
cross join lateral (
  select l.custom_emoji_id
  from emoji_library l
  where replace(l.emoji, chr(65039), '') = wanted.emoji
  order by l.custom_emoji_id
  limit 1
) picked
where not exists (select 1 from emoji_map m where m.key = wanted.key)
on conflict (key, custom_emoji_id) do nothing;
