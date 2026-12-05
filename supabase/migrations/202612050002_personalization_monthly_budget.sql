alter table public.nutrition_preferences
  add column monthly_budget_vnd integer check (monthly_budget_vnd is null or monthly_budget_vnd between 100000 and 280000000);

create or replace function public.save_nutrition_preferences(p_preferences jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_preferences public.nutrition_preferences%rowtype;
  v_food_preferences text[];
  v_monthly_budget_vnd integer;
begin
  if v_user is null then raise exception using errcode = '28000', message = 'AUTHENTICATION_REQUIRED'; end if;
  if p_preferences is null or jsonb_typeof(p_preferences) is distinct from 'object'
    or jsonb_object_length(p_preferences) not in (4, 5)
    or not (p_preferences ?& array['dietaryVariety','foodPreferences','allergyReminder','trackConfirmedTargets'])
    or (jsonb_object_length(p_preferences) = 5 and not (p_preferences ? 'monthlyBudgetVnd'))
    or (jsonb_object_length(p_preferences) = 4 and p_preferences ? 'monthlyBudgetVnd') then
    raise exception using errcode = '22023', message = 'INVALID_NUTRITION_PREFERENCES';
  end if;
  if p_preferences->>'dietaryVariety' is null or p_preferences->>'dietaryVariety' not in ('simple', 'balanced', 'varied')
    or jsonb_typeof(p_preferences->'foodPreferences') is distinct from 'array'
    or jsonb_typeof(p_preferences->'allergyReminder') is distinct from 'boolean'
    or jsonb_typeof(p_preferences->'trackConfirmedTargets') is distinct from 'boolean' then
    raise exception using errcode = '22023', message = 'INVALID_NUTRITION_PREFERENCES';
  end if;
  if p_preferences ? 'monthlyBudgetVnd' then
    if jsonb_typeof(p_preferences->'monthlyBudgetVnd') not in ('number', 'null') then
      raise exception using errcode = '22023', message = 'INVALID_MONTHLY_BUDGET';
    end if;
    if jsonb_typeof(p_preferences->'monthlyBudgetVnd') = 'number' then
      if (p_preferences->>'monthlyBudgetVnd')::numeric <> trunc((p_preferences->>'monthlyBudgetVnd')::numeric)
        or (p_preferences->>'monthlyBudgetVnd')::numeric not between 100000 and 280000000 then
        raise exception using errcode = '22023', message = 'INVALID_MONTHLY_BUDGET';
      end if;
      v_monthly_budget_vnd := (p_preferences->>'monthlyBudgetVnd')::integer;
    end if;
  end if;
  if jsonb_array_length(p_preferences->'foodPreferences') > 6
    or exists (select 1 from jsonb_array_elements(p_preferences->'foodPreferences') as choice(value)
      where jsonb_typeof(choice.value) is distinct from 'string'
        or choice.value #>> '{}' not in ('vegetarian', 'low_sugar', 'low_salt', 'mild', 'Vietnamese', 'easy_cook')) then
    raise exception using errcode = '22023', message = 'INVALID_NUTRITION_PREFERENCES';
  end if;
  select coalesce(array_agg(choice.value), '{}'::text[]) into v_food_preferences
    from (select distinct choice.value #>> '{}' as value from jsonb_array_elements(p_preferences->'foodPreferences') as choice(value)) choice;
  if cardinality(v_food_preferences) <> jsonb_array_length(p_preferences->'foodPreferences') then
    raise exception using errcode = '22023', message = 'DUPLICATE_NUTRITION_PREFERENCE';
  end if;
  insert into public.nutrition_preferences (user_id, dietary_variety, food_preferences, allergy_reminder, track_confirmed_targets, monthly_budget_vnd)
  values (v_user, p_preferences->>'dietaryVariety', v_food_preferences, (p_preferences->>'allergyReminder')::boolean, (p_preferences->>'trackConfirmedTargets')::boolean, v_monthly_budget_vnd)
  on conflict (user_id) do update set dietary_variety = excluded.dietary_variety, food_preferences = excluded.food_preferences,
    allergy_reminder = excluded.allergy_reminder, track_confirmed_targets = excluded.track_confirmed_targets,
    monthly_budget_vnd = case when p_preferences ? 'monthlyBudgetVnd' then excluded.monthly_budget_vnd else nutrition_preferences.monthly_budget_vnd end,
    updated_at = now()
  returning * into v_preferences;
  return jsonb_build_object('dietaryVariety', v_preferences.dietary_variety, 'foodPreferences', to_jsonb(v_preferences.food_preferences),
    'allergyReminder', v_preferences.allergy_reminder, 'trackConfirmedTargets', v_preferences.track_confirmed_targets,
    'monthlyBudgetVnd', v_preferences.monthly_budget_vnd, 'updatedAt', v_preferences.updated_at);
end;
$$;

revoke all on function public.save_nutrition_preferences(jsonb) from public, anon;
grant execute on function public.save_nutrition_preferences(jsonb) to authenticated;
