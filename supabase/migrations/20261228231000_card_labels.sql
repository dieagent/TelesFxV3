-- Friendlier default labels. Owners can still edit these in the bot.
update card_templates
set template = jsonb_set(template, '{copy}', (template->'copy') || '{
  "symbol":"SYMBOL",
  "mid":"MID",
  "changeLabel":"CHANGE",
  "bid":"BID",
  "ask":"ASK",
  "source":"SOURCE",
  "timestamp":"QUOTE TIME",
  "period":"PERIOD",
  "headline":"LAST MID",
  "note":"NOTE"
}'::jsonb),
updated_at = now()
where kind in ('price', 'performance');
