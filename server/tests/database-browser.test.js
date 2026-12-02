const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { loadDatabaseBrowser, mapSnapshotNutrition, parseCsv, buildRatingSummaries } = require('../src/services/database-browser');
const { createDatabaseBrowserRouter, parseListQuery } = require('../src/routes/database-browser');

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

test('local browser indexes all supplied tables and searches without returning rating user IDs', () => {
  const browser = loadDatabaseBrowser();
  assert.deepEqual(browser.index.counts, { nutrition: 1024, recipes: 4000, ratings: 182678, prices: 2150, priceCategories: 49 });

  const food = browser.searchNutrition('chuối khô')[0];
  assert.equal(food.name, 'Chuối khô');
  assert.equal(food.components[0].unit, 'Kcal');
  assert.equal(food.source.id, 'vietnam-nin-lookup-scrape');

  const recipe = browser.searchRecipes('mực ống hấp củ đậu')[0];
  assert.equal(recipe.sourceRecordId, '0');
  assert.ok(recipe.ratingSummary.count > 0);
  assert.equal(Object.hasOwn(recipe, 'userId'), false);
  assert.equal(JSON.stringify(recipe).includes('userId'), false);

  const product = browser.searchPrices('meiji')[0];
  assert.equal(product.effectivePriceVnd, 92000);
  assert.equal(product.source.id, 'winmart-price-scrape');
  assert.ok(browser.index.sources.every(source => /^[a-f0-9]{64}$/.test(source.snapshot)));
});

test('rating aggregation contains only validated per-food sums and counts', () => {
  const summary = buildRatingSummaries([
    { userId: 'private-a', foodId: 'food-a', rating: '2.5' },
    { userId: 'private-b', foodId: 'food-a', rating: '4.5' },
    { userId: 'private-c', foodId: 'food-a', rating: 'not-a-number' },
    { userId: 'private-d', foodId: 'food-b', rating: '6' },
  ]);
  assert.deepEqual(summary.get('food-a'), { total: 7, count: 2 });
  assert.equal(summary.has('food-b'), false);
  assert.equal(JSON.stringify([...summary]), '[["food-a",{"total":7,"count":2}]]');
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
  assert.equal((await manifest.json()).counts.recipes, 4000);

  const nutrition = await fetch(`${base}/nutrition?q=${encodeURIComponent('chuối khô')}&limit=1&offset=0`);
  const nutritionBody = await nutrition.json();
  assert.equal(nutrition.status, 200);
  assert.equal(nutritionBody.items.length, 1);
  assert.equal(nutritionBody.pagination.total, 1);

  const recipes = await fetch(`${base}/recipes?q=${encodeURIComponent('mực ống hấp củ đậu')}&limit=1`);
  assert.equal((await recipes.json()).items[0].sourceRecordId, '0');

  const prices = await fetch(`${base}/prices?q=meiji&limit=1`);
  assert.equal((await prices.json()).items[0].effectivePriceVnd, 92000);

  const invalid = await fetch(`${base}/nutrition?q=x`);
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).code, 'INVALID_DATASET_QUERY');
});
