alter table public.nutrition_preferences
  add column if not exists include_snack boolean not null default false;

alter table public.nutrition_preferences
  drop constraint if exists nutrition_preferences_avoided_ingredients_check;

update public.nutrition_preferences
set avoided_ingredients = array_remove(avoided_ingredients, 'mustard')
where 'mustard' = any(avoided_ingredients);

alter table public.nutrition_preferences
  add constraint nutrition_preferences_avoided_ingredients_check
    check (avoided_ingredients <@ array[
      'alcohol','beef','caffeine','celery','chicken','chili','cilantro','crustaceans',
      'egg','eggplant','fish','garlic','gluten','milk','molluscs','mushroom','nuts',
      'onion','pork','seafood','sesame','shrimp','soy','tofu'
    ]::text[]);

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
  v_special_diets text[];
  v_avoided_ingredients text[];
  v_monthly_budget_vnd bigint;
  v_include_snack boolean := false;
  v_invalid_key_count integer;
begin
  if v_user is null then raise exception using errcode = '28000', message = 'AUTHENTICATION_REQUIRED'; end if;
  if p_preferences is null or jsonb_typeof(p_preferences) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'INVALID_NUTRITION_PREFERENCES';
  end if;
  select count(*) into v_invalid_key_count
    from jsonb_object_keys(p_preferences) as key_name
    where key_name not in (
      'dietaryVariety', 'foodPreferences', 'allergyReminder', 'trackConfirmedTargets',
      'monthlyBudgetVnd', 'includeSnack', 'specialDiets', 'avoidedIngredients'
    );
  if v_invalid_key_count > 0
    or not (p_preferences ?& array['dietaryVariety','foodPreferences','allergyReminder','trackConfirmedTargets']) then
    raise exception using errcode = '22023', message = 'INVALID_NUTRITION_PREFERENCES';
  end if;
  if p_preferences->>'dietaryVariety' is null or p_preferences->>'dietaryVariety' not in ('simple', 'balanced', 'varied')
    or jsonb_typeof(p_preferences->'foodPreferences') is distinct from 'array'
    or jsonb_typeof(p_preferences->'allergyReminder') is distinct from 'boolean'
    or jsonb_typeof(p_preferences->'trackConfirmedTargets') is distinct from 'boolean' then
    raise exception using errcode = '22023', message = 'INVALID_NUTRITION_PREFERENCES';
  end if;
  if p_preferences ? 'includeSnack' then
    if jsonb_typeof(p_preferences->'includeSnack') is distinct from 'boolean' then
      raise exception using errcode = '22023', message = 'INVALID_INCLUDE_SNACK';
    end if;
    v_include_snack := (p_preferences->>'includeSnack')::boolean;
  end if;
  if p_preferences ? 'monthlyBudgetVnd' then
    if jsonb_typeof(p_preferences->'monthlyBudgetVnd') not in ('number', 'null') then
      raise exception using errcode = '22023', message = 'INVALID_MONTHLY_BUDGET';
    end if;
    if jsonb_typeof(p_preferences->'monthlyBudgetVnd') = 'number' then
      if (p_preferences->>'monthlyBudgetVnd')::numeric <> trunc((p_preferences->>'monthlyBudgetVnd')::numeric)
        or (p_preferences->>'monthlyBudgetVnd')::numeric < 100000 then
        raise exception using errcode = '22023', message = 'INVALID_MONTHLY_BUDGET';
      end if;
      v_monthly_budget_vnd := (p_preferences->>'monthlyBudgetVnd')::bigint;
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

  if p_preferences ? 'specialDiets' then
    if jsonb_typeof(p_preferences->'specialDiets') is distinct from 'array'
      or jsonb_array_length(p_preferences->'specialDiets') > 1
      or exists (select 1 from jsonb_array_elements(p_preferences->'specialDiets') as choice(value)
        where jsonb_typeof(choice.value) is distinct from 'string'
          or choice.value #>> '{}' not in ('dairy_free', 'gluten_free', 'vegan', 'vegetarian')) then
      raise exception using errcode = '22023', message = 'INVALID_SPECIAL_DIETS';
    end if;
    select coalesce(array_agg(choice.value), '{}'::text[]) into v_special_diets
      from (select distinct choice.value #>> '{}' as value from jsonb_array_elements(p_preferences->'specialDiets') as choice(value)) choice;
    if cardinality(v_special_diets) <> jsonb_array_length(p_preferences->'specialDiets') then
      raise exception using errcode = '22023', message = 'DUPLICATE_SPECIAL_DIET';
    end if;
  else
    v_special_diets := '{}'::text[];
  end if;

  if p_preferences ? 'avoidedIngredients' then
    if jsonb_typeof(p_preferences->'avoidedIngredients') is distinct from 'array'
      or jsonb_array_length(p_preferences->'avoidedIngredients') > 24
      or exists (select 1 from jsonb_array_elements(p_preferences->'avoidedIngredients') as choice(value)
        where jsonb_typeof(choice.value) is distinct from 'string'
          or choice.value #>> '{}' not in (
            'alcohol','beef','caffeine','celery','chicken','chili','cilantro','crustaceans',
            'egg','eggplant','fish','garlic','gluten','milk','molluscs','mushroom','nuts',
            'onion','pork','seafood','sesame','shrimp','soy','tofu'
          )) then
      raise exception using errcode = '22023', message = 'INVALID_AVOIDED_INGREDIENTS';
    end if;
    select coalesce(array_agg(choice.value), '{}'::text[]) into v_avoided_ingredients
      from (select distinct choice.value #>> '{}' as value from jsonb_array_elements(p_preferences->'avoidedIngredients') as choice(value)) choice;
    if cardinality(v_avoided_ingredients) <> jsonb_array_length(p_preferences->'avoidedIngredients') then
      raise exception using errcode = '22023', message = 'DUPLICATE_AVOIDED_INGREDIENT';
    end if;
  else
    v_avoided_ingredients := '{}'::text[];
  end if;

  insert into public.nutrition_preferences (
    user_id, dietary_variety, food_preferences, allergy_reminder, track_confirmed_targets,
    monthly_budget_vnd, include_snack, special_diets, avoided_ingredients
  )
  values (
    v_user, p_preferences->>'dietaryVariety', v_food_preferences,
    (p_preferences->>'allergyReminder')::boolean, (p_preferences->>'trackConfirmedTargets')::boolean,
    v_monthly_budget_vnd, v_include_snack, v_special_diets, v_avoided_ingredients
  )
  on conflict (user_id) do update set
    dietary_variety = excluded.dietary_variety,
    food_preferences = excluded.food_preferences,
    allergy_reminder = excluded.allergy_reminder,
    track_confirmed_targets = excluded.track_confirmed_targets,
    monthly_budget_vnd = case when p_preferences ? 'monthlyBudgetVnd' then excluded.monthly_budget_vnd else nutrition_preferences.monthly_budget_vnd end,
    include_snack = case when p_preferences ? 'includeSnack' then excluded.include_snack else nutrition_preferences.include_snack end,
    special_diets = case when p_preferences ? 'specialDiets' then excluded.special_diets else nutrition_preferences.special_diets end,
    avoided_ingredients = case when p_preferences ? 'avoidedIngredients' then excluded.avoided_ingredients else nutrition_preferences.avoided_ingredients end,
    updated_at = now()
  returning * into v_preferences;

  return jsonb_build_object(
    'dietaryVariety', v_preferences.dietary_variety,
    'foodPreferences', to_jsonb(v_preferences.food_preferences),
    'allergyReminder', v_preferences.allergy_reminder,
    'trackConfirmedTargets', v_preferences.track_confirmed_targets,
    'monthlyBudgetVnd', v_preferences.monthly_budget_vnd,
    'includeSnack', v_preferences.include_snack,
    'specialDiets', to_jsonb(v_preferences.special_diets),
    'avoidedIngredients', to_jsonb(v_preferences.avoided_ingredients),
    'updatedAt', v_preferences.updated_at
  );
end;
$$;

revoke all on function public.save_nutrition_preferences(jsonb) from public, anon;
grant execute on function public.save_nutrition_preferences(jsonb) to authenticated;
