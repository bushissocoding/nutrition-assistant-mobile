begin;

select plan(22);

insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data)
values
  ('22220000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'diary-sync-a@example.test', '{}'::jsonb, '{"username":"diary-sync-a"}'::jsonb),
  ('22220000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'diary-sync-b@example.test', '{}'::jsonb, '{"username":"diary-sync-b"}'::jsonb);

insert into public.profiles (id, username, mode, gender, age, height_cm, weight_kg, activity_level, condition_type)
values
  ('22220000-0000-4000-8000-000000000001', 'diary-sync-a', 'healthy', 'unspecified', 30, 170, 65, 'moderate', 'unspecified'),
  ('22220000-0000-4000-8000-000000000002', 'diary-sync-b', 'healthy', 'unspecified', 32, 168, 60, 'low', 'unspecified');

set local role authenticated;
select set_config('request.jwt.claim.sub', '22220000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"22220000-0000-4000-8000-000000000001","role":"authenticated"}', true);

-- 1. User-entered nutrition label meal entry insert with spending metadata
select lives_ok($query$
  insert into public.meal_entries (
    user_id, request_key, intent_hash, food_id, food_name, portion_grams, meal_type,
    food_price_vnd, meal_source, consumed_at, time_zone, notes, nutrients, source,
    food_snapshot, catalog_version
  ) values (
    '22220000-0000-4000-8000-000000000001',
    'label-pgtap-001',
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'user-label:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'Bánh gạo lứt rong biển',
    60,
    'SNACK',
    32000,
    'eat_out',
    '2026-12-05T08:00:00Z',
    'Asia/Ho_Chi_Minh',
    'Synthetic label test',
    '{"energyKcal":252,"proteinG":4.5,"carbohydrateG":40.9,"fatG":7.4,"fiberG":2.3,"sodiumMg":168}'::jsonb,
    '{"id":"user-entered-label","label":"Nhãn dinh dưỡng do người dùng nhập, chưa xác minh","edition":"user-confirmed-unverified","recordId":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}'::jsonb,
    '{"ingredients":"Gạo lứt, rong biển, muối","netWeightG":200,"labelNutrition":{"basis":{"amount":100,"unit":"g"}}}'::jsonb,
    'user-entered-label-v1'
  )
$query$, 'meal_entries accepts user-label foodId, user-entered-label source, and spending metadata');

-- 2-6. meal_entries CHECK and UNIQUE constraints
select throws_ok($query$
  insert into public.meal_entries (
    user_id, request_key, intent_hash, food_id, food_name, portion_grams, meal_type,
    consumed_at, time_zone, nutrients, source, food_snapshot, catalog_version
  ) values (
    '22220000-0000-4000-8000-000000000001', 'label-pgtap-bad-zero',
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'user-label:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'Bánh gạo', 0, 'SNACK', '2026-12-05T08:00:00Z', 'Asia/Ho_Chi_Minh',
    '{}'::jsonb, '{"id":"user-entered-label"}'::jsonb, '{}'::jsonb, 'user-entered-label-v1'
  )
$query$, '23514', null, 'meal_entries rejects portion_grams <= 0');

select throws_ok($query$
  insert into public.meal_entries (
    user_id, request_key, intent_hash, food_id, food_name, portion_grams, meal_type,
    consumed_at, time_zone, nutrients, source, food_snapshot, catalog_version
  ) values (
    '22220000-0000-4000-8000-000000000001', 'label-pgtap-bad-max',
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'user-label:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'Bánh gạo', 5000.001, 'SNACK', '2026-12-05T08:00:00Z', 'Asia/Ho_Chi_Minh',
    '{}'::jsonb, '{"id":"user-entered-label"}'::jsonb, '{}'::jsonb, 'user-entered-label-v1'
  )
$query$, '23514', null, 'meal_entries rejects portion_grams > 5000');

select throws_ok($query$
  insert into public.meal_entries (
    user_id, request_key, intent_hash, food_id, food_name, portion_grams, meal_type,
    food_price_vnd, consumed_at, time_zone, nutrients, source, food_snapshot, catalog_version
  ) values (
    '22220000-0000-4000-8000-000000000001', 'label-pgtap-bad-price',
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'user-label:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'Bánh gạo', 100, 'SNACK', -1, '2026-12-05T08:00:00Z', 'Asia/Ho_Chi_Minh',
    '{}'::jsonb, '{"id":"user-entered-label"}'::jsonb, '{}'::jsonb, 'user-entered-label-v1'
  )
$query$, '23514', null, 'meal_entries rejects negative food_price_vnd');

select throws_ok($query$
  insert into public.meal_entries (
    user_id, request_key, intent_hash, food_id, food_name, portion_grams, meal_type,
    meal_source, consumed_at, time_zone, nutrients, source, food_snapshot, catalog_version
  ) values (
    '22220000-0000-4000-8000-000000000001', 'label-pgtap-bad-source',
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'user-label:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'Bánh gạo', 100, 'SNACK', 'takeaway', '2026-12-05T08:00:00Z', 'Asia/Ho_Chi_Minh',
    '{}'::jsonb, '{"id":"user-entered-label"}'::jsonb, '{}'::jsonb, 'user-entered-label-v1'
  )
$query$, '23514', null, 'meal_entries rejects unsupported meal_source');

select throws_ok($query$
  insert into public.meal_entries (
    user_id, request_key, intent_hash, food_id, food_name, portion_grams, meal_type,
    consumed_at, time_zone, nutrients, source, food_snapshot, catalog_version
  ) values (
    '22220000-0000-4000-8000-000000000001', 'label-pgtap-001',
    'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
    'user-label:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'Duplicate key', 100, 'SNACK', '2026-12-05T08:00:00Z', 'Asia/Ho_Chi_Minh',
    '{}'::jsonb, '{"id":"user-entered-label"}'::jsonb, '{}'::jsonb, 'user-entered-label-v1'
  )
$query$, '23505', null, 'meal_entries enforces unique (user_id, request_key) idempotency');

-- 7-8. Update & soft-delete on meal_entries
update public.meal_entries
set food_price_vnd = 28000, meal_source = 'home_cooked', portion_grams = 90
where request_key = 'label-pgtap-001';
select is(
  (select food_price_vnd from public.meal_entries where request_key = 'label-pgtap-001'),
  28000,
  'owner can update meal_entries spending and portion fields'
);

update public.meal_entries
set deleted_at = now()
where request_key = 'label-pgtap-001';
select is(
  (select count(*)::integer from public.meal_entries where deleted_at is null),
  0,
  'owner can soft-delete meal_entries while preserving idempotency key row'
);

-- 9-10. profiles.hospital_diet_code validation
update public.profiles
set hospital_diet_code = 'PED-TN10-X'
where id = '22220000-0000-4000-8000-000000000001';
select is(
  (select hospital_diet_code from public.profiles where id = '22220000-0000-4000-8000-000000000001'),
  'PED-TN10-X',
  'profiles accepts valid uppercase hospital_diet_code values'
);

select throws_ok($query$
  update public.profiles
  set hospital_diet_code = 'bt01-x'
  where id = '22220000-0000-4000-8000-000000000001'
$query$, '23514', null, 'profiles rejects lowercase hospital_diet_code values');

-- 11-19. sync_purchased_shopping_items_to_pantry RPC atomic merging, custom items, and conflict detection
insert into public.pantry_items (user_id, food_id, name, amount, unit, source, catalog_version)
values
  ('22220000-0000-4000-8000-000000000001', 'vietnam-nin:VPF-000013-420', 'Cơm sườn', 500, 'g', '{"id":"vietnam-nin","recordId":"VPF-000013-420"}'::jsonb, 'local-v1'),
  ('22220000-0000-4000-8000-000000000001', 'vietnam-nin:VPF-000300-1', 'Nước mía', 250, 'ml', '{"id":"vietnam-nin","recordId":"VPF-000300-1"}'::jsonb, 'local-v1'),
  ('22220000-0000-4000-8000-000000000001', 'vietnam-nin:VPF-000174-259', 'Rau cải', 200, 'g', '{"id":"vietnam-nin","recordId":"VPF-000174-259"}'::jsonb, 'local-v1');

do $$
begin
  perform public.ensure_current_shopping_list();
end $$;

insert into public.shopping_list_items (list_id, food_id, name, amount, unit, purchased, source, catalog_version)
values
  (public.ensure_current_shopping_list(), 'vietnam-nin:VPF-000013-420', 'Cơm sườn', 1, 'kg', true, '{"id":"vietnam-nin","recordId":"VPF-000013-420"}'::jsonb, 'local-v1'),
  (public.ensure_current_shopping_list(), 'vietnam-nin:VPF-000300-1', 'Nước mía', 1, 'l', true, '{"id":"vietnam-nin","recordId":"VPF-000300-1"}'::jsonb, 'local-v1'),
  (public.ensure_current_shopping_list(), 'custom:abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789', 'Hành lá', 50, 'g', true, '{"id":"USER-ENTERED"}'::jsonb, 'user-entered-v1'),
  (public.ensure_current_shopping_list(), 'vietnam-nin:VPF-000174-259', 'Rau cải', 2, 'bunch', true, '{"id":"vietnam-nin","recordId":"VPF-000174-259"}'::jsonb, 'local-v1'),
  (public.ensure_current_shopping_list(), 'vietnam-nin:VPF-000428-5', 'Chuối khô', 100, 'g', false, '{"id":"vietnam-nin","recordId":"VPF-000428-5"}'::jsonb, 'local-v1');

select is(
  (public.sync_purchased_shopping_items_to_pantry(false)->>'syncedCount')::integer,
  3,
  'sync_purchased_shopping_items_to_pantry(false) merges compatible metric items and moves custom items'
);

select is(
  (select amount from public.pantry_items where food_id = 'vietnam-nin:VPF-000013-420'),
  1.500::numeric(13, 3),
  'g + kg pantry sync converts and merges accurately into kg'
);

select is(
  (select unit from public.pantry_items where food_id = 'vietnam-nin:VPF-000013-420'),
  'kg',
  'g + kg pantry sync upgrades unit to kg'
);

select is(
  (select amount from public.pantry_items where food_id = 'vietnam-nin:VPF-000300-1'),
  1.250::numeric(13, 3),
  'ml + l pantry sync converts and merges accurately into l'
);

select is(
  (select source->>'id' from public.pantry_items where food_id = 'custom:abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789'),
  'USER-ENTERED',
  'purchased custom shopping item transfers to pantry with USER-ENTERED source'
);

select is(
  (select count(*)::integer from public.shopping_list_items where food_id = 'vietnam-nin:VPF-000428-5'),
  1,
  'unpurchased shopping item remains in shopping list after sync'
);

select is(
  jsonb_array_length(public.sync_purchased_shopping_items_to_pantry(false)->'skippedConflicts'),
  1,
  'incompatible unit item stays skipped in skippedConflicts when overwrite is false'
);

select is(
  (public.sync_purchased_shopping_items_to_pantry(true)->>'syncedCount')::integer,
  1,
  'sync_purchased_shopping_items_to_pantry(true) overwrites incompatible unit conflicts'
);

select is(
  (select unit || ':' || amount::text from public.pantry_items where food_id = 'vietnam-nin:VPF-000174-259'),
  'bunch:2.000',
  'overwritten incompatible pantry item adopts the shopping list unit and amount'
);

-- 20-22. Cross-account RLS isolation for meal_entries and grocery sync
reset role;
select set_config('request.jwt.claim.sub', '22220000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"22220000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;

select is(
  (select count(*)::integer from public.meal_entries),
  0,
  'account B cannot read account A meal_entries under RLS'
);

select throws_ok($query$
  insert into public.meal_entries (
    user_id, request_key, intent_hash, food_id, food_name, portion_grams, meal_type,
    consumed_at, time_zone, nutrients, source, food_snapshot, catalog_version
  ) values (
    '22220000-0000-4000-8000-000000000001', 'stolen-entry-key',
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'user-label:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'Stolen', 100, 'SNACK', '2026-12-05T08:00:00Z', 'Asia/Ho_Chi_Minh',
    '{}'::jsonb, '{"id":"user-entered-label"}'::jsonb, '{}'::jsonb, 'user-entered-label-v1'
  )
$query$, '42501', null, 'account B cannot insert meal_entries owned by account A');

select is(
  (public.sync_purchased_shopping_items_to_pantry(false)->>'syncedCount')::integer,
  0,
  'account B sync_purchased_shopping_items_to_pantry does not touch account A grocery data'
);

select * from finish();
rollback;
