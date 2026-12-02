-- Allow user-entered (custom) items in shopping lists and manual list creation
-- without requiring a meal-plan snapshot while keeping sourced items provenance-checked.
alter table public.shopping_list_items drop constraint if exists shopping_list_items_food_id_check;
alter table public.shopping_list_items add constraint shopping_list_items_food_id_check
  check (food_id ~ '^(custom:[a-f0-9]{64}|[a-z][a-z0-9-]{1,63}:[A-Za-z0-9._-]{1,128})$');

alter table public.shopping_list_items drop constraint if exists shopping_list_items_source_check;
alter table public.shopping_list_items add constraint shopping_list_items_source_check
  check (jsonb_typeof(source) = 'object' and (
    (food_id like 'custom:%' and source->>'id' = 'USER-ENTERED')
    or (food_id not like 'custom:%' and source->>'id' ~ '^[A-Za-z][A-Za-z0-9._-]{0,63}$')
  ));

create or replace function public.create_manual_shopping_list(p_request_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_existing_id uuid;
  v_existing_plan_id uuid;
  v_list_id uuid;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'AUTHENTICATION_REQUIRED';
  end if;
  if p_request_key is null or p_request_key !~ '^[A-Za-z0-9_.:-]{8,128}$' then
    raise exception using errcode = '22023', message = 'INVALID_IDEMPOTENCY_KEY';
  end if;

  perform 1 from auth.users users where users.id = v_owner for update;

  select list.id, list.source_plan_id into v_existing_id, v_existing_plan_id
  from public.shopping_lists list
  where list.user_id = v_owner and list.request_key = p_request_key;
  if found then
    if v_existing_plan_id is not null then
      raise exception using errcode = '23505', message = 'IDEMPOTENCY_CONFLICT';
    end if;
    return v_existing_id;
  end if;

  update public.shopping_lists set is_current = false
  where user_id = v_owner and is_current;

  insert into public.shopping_lists (user_id, source_plan_id, request_key, is_current)
  values (v_owner, null, p_request_key, true)
  returning id into v_list_id;

  return v_list_id;
end;
$$;

revoke all on function public.create_manual_shopping_list(text) from public, anon;
grant execute on function public.create_manual_shopping_list(text) to authenticated;
