-- Premium fuller screens: strip user-visible TEST plan labels and mark the
-- redesigned copy situations so ensureCopyVariantsSeeded refreshes owner-editable
-- rows from content/copy/variants.en.json.

update subscription_plans
   set name = trim(regexp_replace(name, '\s*\(TEST default\)\s*', ' ', 'gi'))
 where name ~* 'TEST default';

update copy_variants
   set enabled = false,
       updated_at = now()
 where variant_id ~ '^r[0-9]+$'
   and situation in (
     'home',
     'hub.signals',
     'hub.market',
     'hub.vip',
     'hub.me',
     'academy',
     'academy.lesson',
     'support',
     'signals.today',
     'signals.results',
     'signals.empty',
     'summary.performance',
     'summary.daily',
     'market.price',
     'market.charts',
     'market.chart',
     'market.calendar',
     'market.mood',
     'vip.plans',
     'me.profile',
     'me.stats'
   );
