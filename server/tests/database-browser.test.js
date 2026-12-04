const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { loadDatabaseBrowser, mapSnapshotNutrition, parseCsv } = require('../src/services/database-browser');
const { createDatabaseBrowserRouter, parseListQuery } = require('../src/routes/database-browser');

const DATABASE_DATA = path.resolve(__dirname, '../../database/data');

async function withServer(t, browser) {
  const app = express();
  app.use('/api/v1/datasets', createDatabaseBrowserRouter(browser));
  const server = await new Promise(resolve => { const value = app.listen(0, '127.0.0.1', () => resolve(value)); });
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  return `http://127.0.0.1:${server.address().port}/api/v1/datasets`;
}

test('CSV reader handles UTF-8 BOM, quoted commas, escaped quotes, and multiline cells', () => {
  const rows = parseCsv('\uFEFFid,text\r\n1,"one, two"\r\n2,"said ""hello""\nthere"\r\n');
  assert.deepEqual(rows, [
    { id: '1', text: 'one, two' },
    { id: '2', text: 'said "hello"\nthere' },
  ]);
  assert.throws(() => parseCsv('id,text\n1,"unfinished'), /inside a quoted field/);
});

test('local browser indexes aligned datasets and every recipe/price points to an exact nutrition record', () => {
  const browser = loadDatabaseBrowser();
  assert.deepEqual(browser.index.counts, {
    nutrition: 1024, recipes: 1024, prices: 1024, exactPriceMatches: 2, priceEstimates: 1022, priceCategories: 13,
  });

  const food = browser.searchNutrition('chuối khô')[0];
  assert.equal(food.name, 'Chuối khô');
  assert.equal(food.components[0].unit, 'Kcal');
  assert.equal(food.source.id, 'vietnam-nin-lookup-scrape');

  const nutritionIds = new Set(browser.searchNutrition('').map(item => `vietnam-nin:${item.id.replace(/^nin-/, '')}`));
  const recipe = browser.searchRecipes('Cơm gà')[0];
  assert.equal(recipe.nutritionFoodCode, 'SFF-121033');
  assert.equal(recipe.nutritionFoodId, 'vietnam-nin:SFF-121033-918');
  assert.equal(recipe.status, 'draft');
  assert.ok(nutritionIds.has(recipe.nutritionFoodId));
  for (const row of browser.searchRecipes('')) assert.ok(nutritionIds.has(row.nutritionFoodId));
  for (const row of browser.searchPrices('')) assert.ok(nutritionIds.has(row.nutritionFoodId));

  const product = browser.searchPrices('Củ đậu')[0];
  assert.equal(product.effectivePriceVnd, 29900);
  assert.equal(product.nutritionFoodCode, 'VPF-000201');
  assert.equal(product.priceKind, 'observed-exact-name-match');
  assert.equal(product.source.id, 'winmart-price-scrape');
  assert.equal(product.source.file, 'database/data/price/food_prices.json');
  const estimate = browser.searchPrices('Chuối khô')[0];
  assert.equal(estimate.priceKind, 'category-estimate');
  assert.equal(estimate.effectivePriceVnd, null);
  assert.equal(estimate.budgetEligible, false);
  assert.ok(browser.index.sources.every(source => /^[a-f0-9]{64}$/.test(source.snapshot)));
});

test('aligned dataset folders have no redundant files and preserve accurate Vietnamese categories and drafts', () => {
  assert.deepEqual(fs.readdirSync(path.join(DATABASE_DATA, 'price')).sort(), ['LICENSE.md', 'food_prices.csv', 'food_prices.json']);
  assert.deepEqual(fs.readdirSync(path.join(DATABASE_DATA, 'recipe')).sort(), ['LICENSE.md', 'food_recipes.csv', 'food_recipes.json']);

  const browser = loadDatabaseBrowser();
  const chocolate = browser.searchPrices('Kẹo sô cô la')[0];
  assert.equal(chocolate.category, 'Bánh kẹo');

  const starApple = browser.searchPrices('Vú sữa')[0];
  assert.equal(starApple.category, 'Trái cây');
  assert.equal(starApple.packageBaseUnit, 'g');

  const friedTofu = browser.searchPrices('Đậu phụ rán')[0];
  assert.equal(friedTofu.category, 'Trứng và đậu phụ');

  const cannedHerringPrice = browser.searchPrices('Cá trích hộp sốt cà chua')[0];
  assert.equal(cannedHerringPrice.category, 'Thực phẩm đóng hộp và ăn liền');
  const cannedHerringRecipe = browser.searchRecipes('Cá trích hộp sốt cà chua')[0];
  assert.equal(cannedHerringRecipe.status, 'draft');
  assert.match(cannedHerringRecipe.cookingMethod, /hâm nóng/i);
  assert.doesNotMatch(cannedHerringRecipe.cookingMethod, /Đun sôi nước rồi hấp/i);
});

test('CSV companions preserve all JSON records and encode nested values as JSON cells', () => {
  const datasets = [
    { json: 'recipe/food_recipes.json', csv: 'recipe/food_recipes.csv', nestedKey: 'ingredients' },
    { json: 'price/food_prices.json', csv: 'price/food_prices.csv', nestedKey: 'source' },
  ];
  for (const dataset of datasets) {
    const document = JSON.parse(fs.readFileSync(path.join(DATABASE_DATA, dataset.json), 'utf8'));
    const rows = parseCsv(fs.readFileSync(path.join(DATABASE_DATA, dataset.csv)));
    assert.equal(rows.length, document.records.length, dataset.csv);
    const jsonColumn = JSON.stringify(document.records[0][dataset.nestedKey]);
    assert.equal(rows[0][dataset.nestedKey], jsonColumn, dataset.csv);
    assert.equal(rows[0].nutritionFoodId, document.records[0].nutritionFoodId, dataset.csv);
  }
});

test('nutrition snapshot source maps only supported components and keeps unknown values missing', async () => {
  const browser = loadDatabaseBrowser();
  const source = browser.createNutritionFoodSource();
  const result = await source.search('chuối khô');
  const food = result.items[0];
  assert.equal(food.id, 'vietnam-nin:VPF-000428-5');
  assert.equal(food.basis.ediblePortion, true);
  assert.equal(food.nutrition.values.energyKcal.value, 161);
  assert.equal(food.nutrition.values.energyKcal.unit, 'kcal');
  assert.equal(food.nutrition.values.carbohydrateG.value, null);
  assert.equal(food.nutrition.values.carbohydrateG.status, 'missing');
  assert.equal((await source.getFood('VPF-000428-5')).id, food.id);
  assert.equal(result.environmentScope, 'development-and-test-only');

  const mapped = mapSnapshotNutrition([
    { key: 'nang-luong', amount: 140, unit_name: 'Kcal' },
    { key: 'chat-dam', amount: 120, unit_name: 'g' },
    { key: 'natri', amount: 500, unit_name: 'mg' },
  ], 'sha256:fixture#/0');
  assert.equal(mapped.values.energyKcal.value, 140);
  assert.equal(mapped.values.proteinG.value, null);
  assert.equal(mapped.values.proteinG.status, 'missing');
  assert.equal(mapped.values.sodiumMg.value, 500);
});

test('dataset list query validates bounded search, pagination, and category values', () => {
  assert.deepEqual(parseListQuery({ q: 'meiji', limit: '20', offset: '40', category: 'Sữa' }), {
    query: 'meiji', limit: 20, offset: 40, category: 'Sữa',
  });
  for (const query of [
    { q: 'x' }, { q: ['meiji', 'milk'] }, { limit: '101' }, { offset: '1000001' }, { category: ['milk'] },
  ]) assert.throws(() => parseListQuery(query));
});

test('dataset API pages the three supplied data tables and rejects malformed queries', async t => {
  const browser = loadDatabaseBrowser();
  const base = await withServer(t, browser);
  const manifest = await fetch(base);
  assert.equal(manifest.status, 200);
  const manifestBody = await manifest.json();
  assert.equal(manifestBody.counts.recipes, 1024);
  assert.equal(manifestBody.counts.priceEstimates, 1022);

  const nutrition = await fetch(`${base}/nutrition?q=${encodeURIComponent('chuối khô')}&limit=1&offset=0`);
  const nutritionBody = await nutrition.json();
  assert.equal(nutrition.status, 200);
  assert.equal(nutritionBody.items.length, 1);
  assert.equal(nutritionBody.pagination.total, 1);

  const recipes = await fetch(`${base}/recipes?q=${encodeURIComponent('Cơm gà')}&limit=1`);
  const recipeBody = await recipes.json();
  assert.equal(recipeBody.items[0].nutritionFoodCode, 'SFF-121033');
  assert.equal(recipeBody.items[0].nutritionFoodId, 'vietnam-nin:SFF-121033-918');

  const prices = await fetch(`${base}/prices?q=Củ đậu&limit=1`);
  const priceBody = await prices.json();
  assert.equal(priceBody.items[0].effectivePriceVnd, 29900);
  assert.equal(priceBody.items[0].nutritionFoodCode, 'VPF-000201');

  const invalid = await fetch(`${base}/nutrition?q=x`);
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).code, 'INVALID_DATASET_QUERY');
});

test('database browser exposes cross-linked references, browse listing, and validated 6-nutrient meal planning context', async () => {
  const browser = loadDatabaseBrowser();
  const source = browser.createNutritionFoodSource();
  const browsePage = await source.list({ page: 1 });
  assert.equal(browsePage.page, 1);
  assert.equal(browsePage.items.length, 30);
  assert.equal(browsePage.count, 1024);
  assert.ok(browsePage.items[0].recipeDraft);
  assert.ok(browsePage.items[0].priceReference);
  assert.equal(browsePage.items[0].priceReference.budgetEligible, false);

  const ref = browser.getFoodReference('vietnam-nin:VPF-000428-5');
  assert.equal(ref.nutritionFoodId, 'vietnam-nin:VPF-000428-5');
  assert.equal(ref.priceReference.priceKind, 'category-estimate');
  assert.equal(ref.recipeDraft.status, 'draft');
  assert.equal(browser.getFoodReference('custom:unknown'), null);

  const plannerContext = browser.createMealPlanningContext();
  assert.equal(plannerContext.catalog.status, 'development-snapshot');
  assert.equal(plannerContext.mealTemplates.length, 12);
  assert.ok(plannerContext.foods.every(food =>
    ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG', 'fiberG', 'sodiumMg'].every(key => Number.isFinite(food.per100g[key]))));
  assert.ok(plannerContext.mealTemplates.every(template => template.price.status === 'missing' && template.instructions.length > 0));
});
