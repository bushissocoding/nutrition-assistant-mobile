begin;

select plan(8);

select ok(not exists (
  select 1 from pg_constraint
  where conrelid = 'public.pantry_items'::regclass and conname = 'pantry_items_check'
), 'legacy unnamed pantry_items_check constraint is removed');

select ok(has_function_privilege('authenticated', 'public.ensure_current_shopping_list()', 'EXECUTE'),
  'authenticated users can initialize a current manual shopping list');
select ok(not has_function_privilege('anon', 'public.ensure_current_shopping_list()', 'EXECUTE'),
  'anonymous users cannot call ensure_current_shopping_list');

insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data)
values ('11110000-0000-4000-8000-000000000091', 'authenticated', 'authenticated', 'grocery-check@example.test', '{}'::jsonb, '{"username":"grocery-check"}'::jsonb);

set local role authenticated;
select set_config('request.jwt.claim.sub', '11110000-0000-4000-8000-000000000091', true);
select set_config('request.jwt.claims', '{"sub":"11110000-0000-4000-8000-000000000091","role":"authenticated"}', true);

select lives_ok($query$
  insert into public.pantry_items (user_id, food_id, name, amount, unit, source, catalog_version)
  values (
    '11110000-0000-4000-8000-000000000091',
    'vietnam-nin:VPF-000428-5',
    'Chuối khô',
    100,
    'g',
    '{"id":"vietnam-nin","recordId":"VPF-000428-5","edition":"online lookup snapshot"}'::jsonb,
    'local-test-v1'
  )
$query$, 'authenticated owner can insert vietnam-nin sourced pantry items');

select throws_ok($query$
  insert into public.pantry_items (user_id, food_id, name, amount, unit, source, catalog_version)
  values (
    '11110000-0000-4000-8000-000000000091',
    'custom:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'Hành lá',
    50,
    'g',
    '{"id":"vietnam-nin"}'::jsonb,
    'user-entered-v1'
  )
$query$, '23514', null, 'pantry_items_source_check still rejects custom items without USER-ENTERED source');

select is(
  public.ensure_current_shopping_list(),
  public.ensure_current_shopping_list(),
  'ensure_current_shopping_list is idempotent for the active current list'
);

select lives_ok($query$
  insert into public.shopping_list_items (list_id, food_id, name, amount, unit, purchased, source, catalog_version)
  values (
    public.ensure_current_shopping_list(),
    'vietnam-nin:VPF-000013-420',
    'Cơm sườn',
    200,
    'g',
    false,
    '{"id":"vietnam-nin","recordId":"VPF-000013-420","edition":"online lookup snapshot"}'::jsonb,
    'local-test-v1'
  )
$query$, 'authenticated owner can add vietnam-nin sourced items to a manual shopping list');

select lives_ok($query$
  insert into public.shopping_list_items (list_id, food_id, name, amount, unit, purchased, source, catalog_version)
  values (
    public.ensure_current_shopping_list(),
    'custom:abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
    'Hành lá',
    50,
    'g',
    false,
    '{"id":"USER-ENTERED"}'::jsonb,
    'user-entered-v1'
  )
$query$, 'authenticated owner can add custom user-entered items to a manual shopping list');

select * from finish();
rollback;
