-- Extra semantic emoji keys. Rows are created only when the imported library already holds the unicode.
-- Local tests start with an empty library, so this migration is a no-op until packs are imported.

insert into emoji_map (key, custom_emoji_id, weight)
select 'academy', custom_emoji_id, 2
  from emoji_library
 where emoji in ('💡', '📝')
on conflict (key, custom_emoji_id) do update set weight = excluded.weight;

insert into emoji_map (key, custom_emoji_id, weight)
select 'profile', custom_emoji_id, 2
  from emoji_library
 where emoji = '👤'
on conflict (key, custom_emoji_id) do update set weight = excluded.weight;

insert into emoji_map (key, custom_emoji_id, weight)
select 'alert', custom_emoji_id, 2
  from emoji_library
 where emoji = '🔔'
on conflict (key, custom_emoji_id) do update set weight = excluded.weight;

insert into emoji_map (key, custom_emoji_id, weight)
select 'info', custom_emoji_id, 1
  from emoji_library
 where emoji in ('ℹ️', 'ℹ')
on conflict (key, custom_emoji_id) do update set weight = excluded.weight;
