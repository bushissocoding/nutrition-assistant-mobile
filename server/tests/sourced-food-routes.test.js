const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createSourcedFoodRouter } = require('../src/routes/sourced-foods');
const { createPendingInstituteFoodSource } = require('../src/services/food-source');
const { loadDatabaseBrowser } = require('../src/services/database-browser');

async function withServer(router, run) {
  const app = express();
  app.use(express.json({ limit: '32kb' }));
  app.use('/api/v1', router);
  const server = await new Promise(resolve => { const value = app.listen(0, '127.0.0.1', () => resolve(value)); });
  try { await run(`http://127.0.0.1:${server.address().port}/api/v1`); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('food search validates query and page before reporting the pending dataset', async () => {
  await withServer(createSourcedFoodRouter({ foodSource: createPendingInstituteFoodSource() }), async base => {
    const invalidQuery = await fetch(`${base}/foods/search?q=x`);
    assert.equal(invalidQuery.status, 400);
    assert.equal((await invalidQuery.json()).code, 'INVALID_FOOD_QUERY');

    const invalidPage = await fetch(`${base}/foods/search?q=rau&page=101`);
    assert.equal(invalidPage.status, 400);
    assert.equal((await invalidPage.json()).code, 'INVALID_FOOD_PAGE');

    const response = await fetch(`${base}/foods/search?q=rau&page=2`);
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.code, 'FOOD_SOURCE_UNAVAILABLE');
    assert.match(body.error, /Viện Dinh dưỡng/);
    assert.match(body.error, /quyền tái phân phối/);
  });
});

test('Institute detail and nutrition calculations stay unavailable until authorized data is integrated', async () => {
  await withServer(createSourcedFoodRouter({ foodSource: createPendingInstituteFoodSource() }), async base => {
    const detail = await fetch(`${base}/foods/vietnam-nin/record-123`);
    assert.equal(detail.status, 503);
    assert.equal((await detail.json()).code, 'FOOD_SOURCE_UNAVAILABLE');

    const calculation = await fetch(`${base}/nutrition/calculate-sourced`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ foodId: 'vietnam-nin:record-123', grams: 100 }] }),
    });
    assert.equal(calculation.status, 503);
    assert.equal((await calculation.json()).code, 'FOOD_SOURCE_UNAVAILABLE');
  });
});

test('sourced calculations validate the request boundary and reject client nutrient overrides', async () => {
  await withServer(createSourcedFoodRouter({ foodSource: createPendingInstituteFoodSource() }), async base => {
    const empty = await fetch(`${base}/nutrition/calculate-sourced`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [] }),
    });
    assert.equal(empty.status, 400);

    const malformed = await fetch(`${base}/nutrition/calculate-sourced`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ foodId: 'vietnam-nin:record-123', grams: 100, nutrients: { energyKcal: 999 } }] }),
    });
    assert.equal(malformed.status, 400);
    assert.equal((await malformed.json()).code, 'INVALID_NUTRITION_REQUEST');
  });
});

test('sourced calculations reject IDs outside the registered Institute source before provider lookup', async () => {
  let providerCalls = 0;
  const foodSource = { async getFood() { providerCalls += 1; throw new Error('must not be called'); } };
  await withServer(createSourcedFoodRouter({ foodSource }), async base => {
    const response = await fetch(`${base}/nutrition/calculate-sourced`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ foodId: 'other-source:record-123', grams: 100 }] }),
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, 'INVALID_FOOD_ID');
  });
  assert.equal(providerCalls, 0);
});

test('development snapshot supports source search and deterministic calculations with missing nutrients preserved', async t => {
  const browser = loadDatabaseBrowser();
  await withServer(createSourcedFoodRouter({ foodSource: browser.createNutritionFoodSource() }), async base => {
    const search = await fetch(`${base}/foods/search?q=${encodeURIComponent('chuối khô')}`);
    const searchBody = await search.json();
    assert.equal(search.status, 200);
    const food = searchBody.items[0];
    assert.equal(food.name, 'Chuối khô');
    assert.equal(food.basis.status, 'estimated');
    assert.equal(food.basis.amount, 74);
    assert.equal(food.source.snapshot.length, 64);

    const calculation = await fetch(`${base}/nutrition/calculate-sourced`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ foodId: food.id, grams: 50 }] }),
    });
    const calculationBody = await calculation.json();
    assert.equal(calculation.status, 200);
    assert.equal(calculationBody.items[0].nutrients.energyKcal, 108.8);
    assert.equal(calculationBody.items[0].nutrients.carbohydrateG, null);
    assert.equal(calculationBody.items[0].nutritionBasis.status, 'estimated');
    assert.equal(calculationBody.items[0].massAccounting.estimatedPreparedMassGrams, 74);
    assert.match(calculationBody.disclaimer, /ước tính trong công thức demo/i);

    const catalogRes = await fetch(`${base}/foods/catalog?category=fruit&page=1&pageSize=10`);
    assert.equal(catalogRes.status, 200);
    const catalogBody = await catalogRes.json();
    assert.equal(catalogBody.totalCatalogCount, 1024);
    assert.ok(Array.isArray(catalogBody.categories) && catalogBody.categories.length > 0);
    assert.ok(catalogBody.items.length > 0 && catalogBody.items.length <= 10);
    assert.equal(catalogBody.items[0].measurement.group, 'fruit');
    assert.deepEqual(catalogBody.items[0].measurement.allowedUnits, ['kg', 'g', 'piece', 'pack']);

    const browse = await fetch(`${base}/foods/browse?page=1`);
    const browseBody = await browse.json();
    assert.equal(browse.status, 200);
    assert.equal(browseBody.items.length, 30);
    assert.ok(browseBody.items[0].recipeDraft);
    assert.ok(browseBody.items[0].priceReference);
  });

  await withServer(createSourcedFoodRouter({ foodSource: createPendingInstituteFoodSource() }), async base => {
    const browseUnavailable = await fetch(`${base}/foods/browse?page=1`);
    assert.equal(browseUnavailable.status, 503);
    assert.equal((await browseUnavailable.json()).code, 'FOOD_SOURCE_UNAVAILABLE');
  });
});

test('sourced calculation disclaimer separates verified prepared mass from input mass', async t => {
  const foodId = 'vietnam-nin:VPF-000432-1';
  const sourceReference = 'https://viendinhduong.vn/storage/app/uploads/public/test/prepared-food.webp';
  const food = {
    id: foodId,
    name: 'Synthetic prepared dish',
    nutrition: {
      basis: {
        amount: 300, unit: 'g', status: 'verified', kind: 'cooked-yield',
        sourceReference, reviewer: 'synthetic reviewer', reviewedOn: '2026-01-02',
      },
      values: {
        energyKcal: { value: 600 }, proteinG: { value: null }, carbohydrateG: { value: null },
        fatG: { value: null }, fiberG: { value: null }, sodiumMg: { value: null },
      },
    },
    source: { id: 'vietnam-nin', recordId: 'VPF-000432-1', edition: 'synthetic-test' },
    catalogVersion: 'synthetic-test-v1',
    qualityWarnings: [],
  };
  const foodSource = { async getFood(recordId) { assert.equal(recordId, 'VPF-000432-1'); return food; } };
  await withServer(createSourcedFoodRouter({ foodSource }), async base => {
    const response = await fetch(`${base}/nutrition/calculate-sourced`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ foodId, grams: 150 }] }),
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.items[0].nutrients.energyKcal, 300);
    assert.match(body.disclaimer, /tổng lượng nguyên liệu đầu vào/i);
    assert.match(body.disclaimer, /khối lượng món sau chế biến/i);
  });
});
