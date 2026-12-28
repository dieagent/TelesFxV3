-- Disable the earlier thin copy variants. The rich-block library is seeded from
-- content/copy/variants.en.json by ensureCopyVariantsSeeded so local tests stay fast
-- and production still stores owner-editable rows in copy_variants.

update copy_variants
   set enabled = false,
       updated_at = now()
 where variant_id ~ '^[vwt][0-9]{2}$';
