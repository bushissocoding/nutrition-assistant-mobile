-- Atomic transactional sync of purchased shopping list items into pantry,
-- avoiding cross-unit overwrites on incompatible units unless explicitly requested.
create or replace function public.sync_purchased_shopping_items_to_pantry(
  p_overwrite_incompatible boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_list_id uuid;
  v_item record;
  v_pantry record;
  v_synced_count integer := 0;
  v_conflicts jsonb := '[]'::jsonb;
  v_next_amount numeric(13, 3);
  v_next_unit text;
  v_is_mass boolean;
  v_is_volume boolean;
  v_first numeric;
  v_second numeric;
begin
  if v_owner is null then
    raise exception using errcode = '28000', message = 'AUTHENTICATION_REQUIRED';
  end if;

  perform 1 from auth.users users where users.id = v_owner for update;

  select list.id into v_list_id
  from public.shopping_lists list
  where list.user_id = v_owner and list.is_current
  for update;

  if not found then
    return jsonb_build_object('syncedCount', 0, 'skippedConflicts', '[]'::jsonb);
  end if;

  for v_item in
    select item.id, item.food_id, item.name, item.amount, item.unit, item.source, item.catalog_version
    from public.shopping_list_items item
    where item.list_id = v_list_id and item.purchased = true
    order by item.created_at asc, item.id asc
    for update
  loop
    select pantry.id, pantry.amount, pantry.unit
    into v_pantry
    from public.pantry_items pantry
    where pantry.user_id = v_owner and pantry.food_id = v_item.food_id
    for update;

    if not found then
      insert into public.pantry_items (user_id, food_id, name, amount, unit, source, catalog_version)
      values (v_owner, v_item.food_id, v_item.name, v_item.amount, v_item.unit, v_item.source, v_item.catalog_version);

      delete from public.shopping_list_items where id = v_item.id;
      v_synced_count := v_synced_count + 1;
    else
      v_is_mass := (v_pantry.unit in ('g', 'kg') and v_item.unit in ('g', 'kg'));
      v_is_volume := (v_pantry.unit in ('ml', 'l') and v_item.unit in ('ml', 'l'));

      if v_pantry.unit = v_item.unit then
        v_next_unit := v_pantry.unit;
        v_next_amount := least(1000000::numeric, greatest(0.001::numeric, round(v_pantry.amount + v_item.amount, 3)));
      elsif v_is_mass or v_is_volume then
        if v_is_mass then
          v_next_unit := case when v_pantry.unit = 'kg' or v_item.unit = 'kg' then 'kg' else 'g' end;
          v_first := case when v_pantry.unit = 'kg' and v_next_unit = 'g' then v_pantry.amount * 1000
                          when v_pantry.unit = 'g' and v_next_unit = 'kg' then v_pantry.amount / 1000
                          else v_pantry.amount end;
          v_second := case when v_item.unit = 'kg' and v_next_unit = 'g' then v_item.amount * 1000
                           when v_item.unit = 'g' and v_next_unit = 'kg' then v_item.amount / 1000
                           else v_item.amount end;
        else
          v_next_unit := case when v_pantry.unit = 'l' or v_item.unit = 'l' then 'l' else 'ml' end;
          v_first := case when v_pantry.unit = 'l' and v_next_unit = 'ml' then v_pantry.amount * 1000
                          when v_pantry.unit = 'ml' and v_next_unit = 'l' then v_pantry.amount / 1000
                          else v_pantry.amount end;
          v_second := case when v_item.unit = 'l' and v_next_unit = 'ml' then v_item.amount * 1000
                           when v_item.unit = 'ml' and v_next_unit = 'l' then v_item.amount / 1000
                           else v_item.amount end;
        end if;
        v_next_amount := least(1000000::numeric, greatest(0.001::numeric, round(v_first + v_second, 3)));
      elsif coalesce(p_overwrite_incompatible, false) then
        v_next_unit := v_item.unit;
        v_next_amount := v_item.amount;
      else
        v_conflicts := v_conflicts || jsonb_build_array(jsonb_build_object(
          'itemId', v_item.id,
          'foodId', v_item.food_id,
          'name', v_item.name,
          'shoppingAmount', v_item.amount,
          'shoppingUnit', v_item.unit,
          'pantryAmount', v_pantry.amount,
          'pantryUnit', v_pantry.unit
        ));
        continue;
      end if;

      update public.pantry_items
      set amount = v_next_amount, unit = v_next_unit
      where id = v_pantry.id;

      delete from public.shopping_list_items where id = v_item.id;
      v_synced_count := v_synced_count + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'syncedCount', v_synced_count,
    'skippedConflicts', v_conflicts
  );
end;
$$;

revoke all on function public.sync_purchased_shopping_items_to_pantry(boolean) from public, anon;
grant execute on function public.sync_purchased_shopping_items_to_pantry(boolean) to authenticated;
