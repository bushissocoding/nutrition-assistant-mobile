-- Drop the legacy unnamed multi-column check constraint auto-named
-- "pantry_items_check" from 202611240004_account_grocery.sql (which restricted
-- pantry rows to fdc:*/USDA-FDC or custom:*) while retaining the generalized
-- pantry_items_food_id_check and pantry_items_source_check constraints.
alter table public.pantry_items drop constraint if exists pantry_items_check;

-- Allow authenticated users to initialize a current shopping list when adding
-- ingredients manually before generating a meal plan.
create or replace function public.ensure_current_shopping_list()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_list_id uuid;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'AUTHENTICATION_REQUIRED';
  end if;

  perform 1 from auth.users users where users.id = v_owner for update;

  select list.id into v_list_id
  from public.shopping_lists list
  where list.user_id = v_owner and list.is_current;

  if found then
    return v_list_id;
  end if;

  insert into public.shopping_lists (user_id, source_plan_id, request_key, is_current)
  values (v_owner, null, 'manual:' || gen_random_uuid()::text, true)
  returning id into v_list_id;

  return v_list_id;
end;
$$;

revoke all on function public.ensure_current_shopping_list() from public, anon;
grant execute on function public.ensure_current_shopping_list() to authenticated;
