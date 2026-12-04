-- 202611240004_account_grocery.sql created this source check without a name,
-- so PostgreSQL assigned `pantry_items_check`. The source migration later added
-- `pantry_items_source_check` but left the old FDC-only check in place.
alter table public.pantry_items drop constraint if exists pantry_items_check;
