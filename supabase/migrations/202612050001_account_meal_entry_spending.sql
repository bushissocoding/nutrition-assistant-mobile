alter table public.meal_entries
  add column food_price_vnd integer check (food_price_vnd is null or food_price_vnd between 0 and 100000000),
  add column meal_source text check (meal_source is null or meal_source in ('eat_out', 'home_cooked'));

grant insert (food_price_vnd, meal_source) on public.meal_entries to authenticated;
grant update (food_price_vnd, meal_source) on public.meal_entries to authenticated;
