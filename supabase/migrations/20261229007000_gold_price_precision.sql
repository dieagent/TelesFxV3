-- Gold display precision. display_timezone is already seeded by hub navigation.

update instruments
   set price_precision = 2
 where symbol = 'XAUUSD'
   and price_precision <> 2;
