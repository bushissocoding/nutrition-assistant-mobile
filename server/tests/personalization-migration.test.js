const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('personalization migration keeps settings owner-scoped and writes through auth-bound validation', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/202611240010_personalization_preferences.sql'), 'utf8');
  assert.match(sql, /alter table public\.nutrition_preferences enable row level security/i);
  assert.match(sql, /nutrition_preferences_select_own[\s\S]*user_id = \(select auth\.uid\(\)\)/i);
  assert.match(sql, /grant select on public\.nutrition_preferences to authenticated/i);
  assert.match(sql, /save_nutrition_preferences\(p_preferences jsonb\)[\s\S]*auth\.uid\(\)/i);
  assert.match(sql, /unique|distinct/i);
  assert.match(sql, /vegetarian.*low_sugar.*low_salt.*mild.*Vietnamese.*easy_cook/i);
  assert.doesNotMatch(sql, /grant (insert|update|delete) on public\.nutrition_preferences/i);
  assert.match(sql, /allergy_reminder boolean not null default true/i);
  assert.match(sql, /jsonb_typeof\(choice\.value\) is distinct from 'string'/i);
});

test('monthly budget migration validates and persists an optional positive VND amount', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/202612050002_personalization_monthly_budget.sql'), 'utf8');
  assert.match(sql, /monthly_budget_vnd integer check \(monthly_budget_vnd is null or monthly_budget_vnd between 100000 and 280000000\)/i);
  assert.match(sql, /p_preferences \? 'monthlyBudgetVnd'/i);
  assert.match(sql, /monthly_budget_vnd = case when p_preferences \? 'monthlyBudgetVnd'/i);
  assert.match(sql, /'monthlyBudgetVnd', v_preferences.monthly_budget_vnd/i);
  assert.match(sql, /auth.uid()/i);
});

test('current personalization RPC counts JSON object keys with PostgreSQL-supported functions', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/202612050003_fix_personalization_jsonb_key_count.sql'), 'utf8');
  assert.match(sql, /select count\(\*\) into v_key_count from jsonb_object_keys\(p_preferences\)/i);
  assert.match(sql, /v_key_count not in \(4, 5\)/i);
  assert.doesNotMatch(sql, /jsonb_object_length/i);
});

test('special diets and avoided ingredients migration validates finite enums and preserves owner RLS', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/202612060001_personalization_diets_and_avoided.sql'), 'utf8');
  assert.match(sql, /monthly_budget_vnd type bigint/i);
  assert.match(sql, /monthly_budget_vnd >= 100000/i);
  assert.match(sql, /cardinality\(special_diets\) <= 1/i);
  assert.match(sql, /special_diets text\[\] not null default '\{\}'::text\[\]/i);
  assert.match(sql, /avoided_ingredients text\[\] not null default '\{\}'::text\[\]/i);
  assert.match(sql, /dairy_free.*gluten_free.*vegan.*vegetarian/i);
  assert.match(sql, /p_preferences \? 'specialDiets'/i);
  assert.match(sql, /p_preferences \? 'avoidedIngredients'/i);
  assert.match(sql, /auth\.uid\(\)/i);
  assert.match(sql, /grant execute on function public\.save_nutrition_preferences\(jsonb\) to authenticated/i);
});

test('follow-up personalization migration persists snack preference and removes unavailable mustard choice', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/202612070001_personalization_snack_and_ingredient_options.sql'), 'utf8');
  assert.match(sql, /add column if not exists include_snack boolean not null default false/i);
  assert.match(sql, /array_remove\(avoided_ingredients, 'mustard'\)/i);
  assert.match(sql, /'includeSnack'/);
  assert.doesNotMatch(sql.match(/add constraint nutrition_preferences_avoided_ingredients_check([\s\S]*?);/i)?.[1] || '', /'mustard'/);
});
