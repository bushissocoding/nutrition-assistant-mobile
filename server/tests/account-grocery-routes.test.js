const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createAccountGroceryRouter, createCustomPantryFoodId } = require('../src/routes/account-grocery');

const user = { id: '7f35a680-01cf-4db5-b92c-ea734130c17c' };
const savedPlanId = '82b4fefe-81fd-44f1-8be0-905e33f10b16';
const consent = (_req, _res, next) => next();

async function withServer(router, run) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.auth = { user }; req.userDatabase = { scoped: true }; next(); });
  app.use('/api/v1/me/grocery', router);
  const server = await new Promise(resolve => { const value = app.listen(0, '127.0.0.1', () => resolve(value)); });
  try { await run(`http://127.0.0.1:${server.address().port}/api/v1/me/grocery`); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('grocery endpoints derive lists from owned saved plans and pass only the request key', async () => {
  const calls = [];
  const list = { id: 'list-1', items: [] };
  const repository = {
    async getCurrent(input) { calls.push(['get', input]); return list; },
    async createFromPlan(input) { calls.push(['create', input]); return { list, replayed: false }; },
  };
  await withServer(createAccountGroceryRouter({ repository, foodSource: { getFood() {} }, requireCurrentConsent: consent }), async base => {
    const get = await fetch(`${base}/shopping-list`);
    assert.deepEqual(await get.json(), { list });
    const invalid = await fetch(`${base}/shopping-list`, { method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': 'grocery-intent-1' }, body: JSON.stringify({ savedPlanId, items: [{ foodId: 'synthetic-test-source:1' }] }) });
    assert.equal(invalid.status, 400);
    assert.equal(calls.some(([name]) => name === 'create'), false);
    const created = await fetch(`${base}/shopping-list`, { method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': 'grocery-intent-1' }, body: JSON.stringify({ savedPlanId }) });
    assert.equal(created.status, 201);
    assert.deepEqual(await created.json(), { list, replayed: false });
  });
  assert.deepEqual(calls[0], ['get', { db: { scoped: true }, userId: user.id }]);
  assert.deepEqual(calls[1], ['create', { db: { scoped: true }, userId: user.id, savedPlanId, requestKey: 'grocery-intent-1' }]);
});

test('pantry writes use a verified nguồn thử nghiệm detail record instead of client supplied names or sources', async () => {
  let createCall;
  let shoppingCall;
  let providerCalls = 0;
  const food = { id: 'synthetic-test-source:12345', name: 'Oats', source: { id: 'synthetic-test-source', recordId: '12345', edition: '2025-04-01' }, catalogVersion: 'synthetic-test-v1' };
  const repository = {
    async createPantryItem(input) { createCall = input; return { replayed: false, item: { id: 'pantry-1', foodId: input.item.foodId, name: input.item.name, amount: input.item.amount, unit: input.item.unit, source: input.item.source, catalogVersion: input.item.catalogVersion } }; },
    async addShoppingItem(input) { shoppingCall = input; return { id: 'item-1', foodId: input.item.foodId, name: input.item.name, amount: input.item.amount, unit: input.item.unit, purchased: false, source: input.item.source, catalogVersion: input.item.catalogVersion }; },
  };
  await withServer(createAccountGroceryRouter({ repository, foodSource: { async getFood(id) { providerCalls += 1; assert.equal(id, '12345'); return food; } }, requireCurrentConsent: consent }), async base => {
    const invalid = await fetch(`${base}/pantry`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ foodId: food.id, name: 'Fake', amount: 100, unit: 'g', source: { id: 'fake' } }) });
    assert.equal(invalid.status, 400);
    assert.equal(providerCalls, 0);
    const saved = await fetch(`${base}/pantry`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ foodId: food.id, amount: 100, unit: 'g' }) });
    assert.equal(saved.status, 201);
    assert.equal((await saved.json()).item.name, 'Oats');
    const shopping = await fetch(`${base}/shopping-list/items`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ foodId: food.id, amount: 250, unit: 'g' }) });
    assert.equal(shopping.status, 201);
    assert.equal((await shopping.json()).item.name, 'Oats');
  });
  assert.equal(providerCalls, 2);
  assert.equal(createCall.userId, user.id);
  assert.deepEqual(createCall.item.source, { id: 'synthetic-test-source', recordId: '12345', edition: '2025-04-01' });
  assert.equal(createCall.item.catalogVersion, 'synthetic-test-v1');
  assert.equal(shoppingCall.userId, user.id);
  assert.equal(shoppingCall.item.amount, 250);
  assert.deepEqual(shoppingCall.item.source, createCall.item.source);
});

test('custom free-text pantry names are rejected in favor of catalog foods', async () => {
  let providerCalls = 0;
  const repository = { async createPantryItem() { throw new Error('must not be called'); } };
  await withServer(createAccountGroceryRouter({ repository, foodSource: { async getFood() { providerCalls += 1; } }, requireCurrentConsent: consent }), async base => {
    const rejected = await fetch(`${base}/pantry`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ customName: 'Rau muống tự nhập', amount: 2, unit: 'bunch' }),
    });
    assert.equal(rejected.status, 400);
    assert.equal((await rejected.json()).code, 'VALIDATION_ERROR');

    const rejectedGrams = await fetch(`${base}/pantry`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ customName: 'Hành lá', amount: 50, unit: 'g' }),
    });
    assert.equal(rejectedGrams.status, 400);
    assert.equal((await rejectedGrams.json()).code, 'VALIDATION_ERROR');
  });
  assert.equal(providerCalls, 0);
});

test('recipe ingredient catalog items use their own source metadata and reject units from another measurement family', async () => {
  const { loadDatabaseBrowser } = require('../src/services/database-browser');
  const databaseBrowser = loadDatabaseBrowser();
  const rice = databaseBrowser.searchIngredients('Bánh gạo')[0];
  const saved = [];
  const repository = {
    async createPantryItem(input) {
      saved.push(input.item);
      return { replayed: false, item: { id: 'pantry-rice', ...input.item } };
    },
    async addShoppingItem(input) {
      saved.push(input.item);
      return { id: 'shopping-rice', ...input.item, purchased: false };
    },
  };
  let nutritionCalls = 0;
  await withServer(createAccountGroceryRouter({
    repository,
    databaseBrowser,
    foodSource: { async getFood() { nutritionCalls += 1; throw new Error('ingredient IDs must not use the nutrition lookup'); } },
    requireCurrentConsent: consent,
  }), async base => {
    const invalid = await fetch(`${base}/pantry`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ foodId: rice.id, amount: 1, unit: 'l' }),
    });
    assert.equal(invalid.status, 400);

    const pantry = await fetch(`${base}/pantry`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ foodId: rice.id, amount: 1, unit: 'kg' }),
    });
    assert.equal(pantry.status, 201);
    const pantryItem = (await pantry.json()).item;
    assert.equal(pantryItem.source.id, 'project-recipe-drafts');
    assert.deepEqual(pantryItem.measurement.allowedUnits, ['g', 'kg']);
    assert.equal(pantryItem.ingredientDraft, true);

    const shopping = await fetch(`${base}/shopping-list/items`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ foodId: rice.id, amount: 250, unit: 'g' }),
    });
    assert.equal(shopping.status, 201);
    assert.equal((await shopping.json()).item.source.id, 'project-recipe-drafts');
  });
  assert.equal(nutritionCalls, 0);
  assert.equal(saved.length, 2);
  assert.ok(saved.every(item => item.source.measurement.allowedUnits.includes(item.unit)));
});

test('shopping mutations constrain owner and parent identifiers and allow only supported patch fields', async () => {
  const calls = [];
  const repository = {
    async updateShoppingItem(input) { calls.push(input); return { id: input.itemId, name: 'Oats', amount: input.patch.amount || 100, unit: input.patch.unit || 'g', purchased: input.patch.purchased ?? false }; },
    async deletePantryItem(input) { calls.push(input); return true; },
  };
  await withServer(createAccountGroceryRouter({ repository, foodSource: { getFood() {} }, requireCurrentConsent: consent }), async base => {
    const bad = await fetch(`${base}/shopping-list/items/not-a-uuid`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Other' }) });
    assert.equal(bad.status, 404);
    const updated = await fetch(`${base}/shopping-list/items/82b4fefe-81fd-44f1-8be0-905e33f10b16`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ purchased: true }) });
    assert.equal(updated.status, 200);
    assert.deepEqual(calls[0], { db: { scoped: true }, userId: user.id, itemId: '82b4fefe-81fd-44f1-8be0-905e33f10b16', patch: { purchased: true } });
    const removed = await fetch(`${base}/pantry/82b4fefe-81fd-44f1-8be0-905e33f10b16`, { method: 'DELETE' });
    assert.equal(removed.status, 204);
  });
  assert.deepEqual(calls[1], { db: { scoped: true }, userId: user.id, itemId: '82b4fefe-81fd-44f1-8be0-905e33f10b16' });
});

test('pantry pages are bounded, report total rows and preserve account filters for detail reads', async () => {
  const calls = [];
  const item = { id: '82b4fefe-81fd-44f1-8be0-905e33f10b16', foodId: 'synthetic-test-source:12345', name: 'Oats', amount: 100, unit: 'g' };
  const repository = {
    async listPantry(input) { calls.push(['list', input]); return { items: [item], total: 101, limit: input.limit, offset: input.offset }; },
    async getPantryItem(input) { calls.push(['get', input]); return item; },
    async getPantryItemByFoodId(input) { calls.push(['food', input]); return item; },
  };
  await withServer(createAccountGroceryRouter({ repository, foodSource: { getFood() {} }, requireCurrentConsent: consent }), async base => {
    const page = await fetch(`${base}/pantry?limit=100&offset=100`);
    assert.deepEqual(await page.json(), { items: [item], pagination: { limit: 100, offset: 100, total: 101, hasMore: false } });
    const invalid = await fetch(`${base}/pantry?limit=1001`);
    assert.equal(invalid.status, 400);
    assert.equal((await (await fetch(`${base}/pantry/${item.id}`)).json()).item.id, item.id);
    assert.equal((await (await fetch(`${base}/pantry/food/synthetic-test-source%3A12345`)).json()).item.id, item.id);
  });
  assert.deepEqual(calls, [
    ['list', { db: { scoped: true }, userId: user.id, limit: 100, offset: 100 }],
    ['get', { db: { scoped: true }, userId: user.id, itemId: item.id }],
    ['food', { db: { scoped: true }, userId: user.id, foodId: 'synthetic-test-source:12345' }],
  ]);
});

test('grocery routes attach reference price metadata when databaseBrowser is supplied', async () => {
  const { loadDatabaseBrowser } = require('../src/services/database-browser');
  const databaseBrowser = loadDatabaseBrowser();
  const shoppingItem = {
    id: '82b4fefe-81fd-44f1-8be0-905e33f10b16',
    foodId: 'vietnam-nin:VPF-000428-5',
    name: 'Chuối khô',
    amount: 200,
    unit: 'g',
    purchased: false,
  };
  const repository = {
    async getCurrent() { return { id: 'list-1', items: [shoppingItem] }; },
    async listPantry() { return { items: [shoppingItem], total: 1, limit: 100, offset: 0 }; },
    async upsertShoppingItems() { return { items: [shoppingItem], conflicts: [], list: { id: 'list-1', items: [shoppingItem] } }; },
    async markAllShoppingItems() { return { list: { id: 'list-1', items: [{ ...shoppingItem, purchased: true }] } }; },
    async syncPurchasedToPantry() {
      return {
        syncedCount: 1,
        skippedConflicts: [],
        list: { id: 'list-1', items: [shoppingItem] },
        pantry: { items: [shoppingItem], total: 1, limit: 100, offset: 0 },
      };
    },
  };
  await withServer(createAccountGroceryRouter({ repository, foodSource: databaseBrowser.createNutritionFoodSource(), databaseBrowser, requireCurrentConsent: consent }), async base => {
    const listBody = await (await fetch(`${base}/shopping-list`)).json();
    assert.equal(listBody.list.items[0].priceReference.priceKind, 'category-estimate');
    assert.equal(listBody.list.items[0].priceReference.budgetEligible, true);
    assert.ok(Number.isSafeInteger(listBody.list.items[0].priceReference.budgetPriceVnd));
    const pantryBody = await (await fetch(`${base}/pantry`)).json();
    assert.equal(pantryBody.items[0].priceReference.priceKind, 'category-estimate');
    assert.ok(pantryBody.items[0].category);

    const batchBody = await (await fetch(`${base}/shopping-list/items/batch`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ items: [{ foodId: shoppingItem.foodId, amount: 200, unit: 'g' }] }),
    })).json();
    assert.equal(batchBody.items[0].priceReference.priceKind, 'category-estimate');
    assert.equal(batchBody.list.items[0].priceReference.priceKind, 'category-estimate');

    const markAllBody = await (await fetch(`${base}/shopping-list/mark-all`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ purchased: true }),
    })).json();
    assert.equal(markAllBody.list.items[0].priceReference.priceKind, 'category-estimate');

    const syncBody = await (await fetch(`${base}/shopping-list/sync-purchased`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })).json();
    assert.equal(syncBody.list.items[0].priceReference.priceKind, 'category-estimate');
    assert.equal(syncBody.pantry.items[0].priceReference.priceKind, 'category-estimate');
  });
});

test('shopping list item creation accepts user-entered custom ingredients alongside sourced items', async () => {
  let shoppingCall;
  let providerCalls = 0;
  const repository = {
    async addShoppingItem(input) {
      shoppingCall = input;
      return { id: 'item-custom', ...input.item };
    },
  };
  await withServer(createAccountGroceryRouter({ repository, foodSource: { async getFood() { providerCalls += 1; } }, requireCurrentConsent: consent }), async base => {
    const response = await fetch(`${base}/shopping-list/items`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ customName: '  Hành   lá ', amount: 50, unit: 'g' }),
    });
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.equal(body.item.name, 'Hành lá');
    assert.equal(body.item.source.id, 'USER-ENTERED');
    assert.equal(body.item.catalogVersion, 'user-entered-v1');
  });
  assert.equal(providerCalls, 0);
  assert.equal(shoppingCall.item.foodId, createCustomPantryFoodId('Hành lá'));
});

test('manual shopping lists require catalog foods and enforce food measurement units on create and patch', async () => {
  const calls = [];
  const manualList = { id: 'list-manual', sourcePlanId: null, isCurrent: true, items: [{ id: '82b4fefe-81fd-44f1-8be0-905e33f10b16', foodId: 'vietnam-nin:VEG-1', name: 'Rau muống', amount: 2, unit: 'bunch', purchased: false }] };
  const spinach = {
    id: 'vietnam-nin:VEG-1',
    name: 'Rau muống',
    measurement: { group: 'leafy_vegetable', categoryLabel: 'Rau lá', defaultUnit: 'bunch', allowedUnits: ['bunch', 'g', 'kg', 'pack'] },
    source: { id: 'vietnam-nin', recordId: 'VEG-1', edition: 'online lookup snapshot' },
    catalogVersion: 'local-1',
  };
  const repository = {
    async createManual(input) { calls.push(['createManual', input]); return { list: { ...manualList, items: [] }, replayed: false }; },
    async addShoppingItem(input) { calls.push(['addShoppingItem', input]); return { id: 'item-spinach', ...input.item }; },
    async getCurrent() { return manualList; },
    async updateShoppingItem(input) { calls.push(['updateShoppingItem', input]); return { ...manualList.items[0], ...input.patch }; },
  };
  let lookupCalls = 0;
  let sourceUnavailable = false;
  await withServer(createAccountGroceryRouter({ repository, foodSource: { async getFood() { lookupCalls += 1; if (sourceUnavailable) throw new Error('source unavailable'); return spinach; } }, requireCurrentConsent: consent }), async base => {
    const badMode = await fetch(`${base}/shopping-list`, { method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': 'grocery-manual-1' }, body: JSON.stringify({ mode: 'other' }) });
    assert.equal(badMode.status, 400);
    const created = await fetch(`${base}/shopping-list`, { method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': 'grocery-manual-1' }, body: JSON.stringify({ mode: 'manual' }) });
    assert.equal(created.status, 201);
    assert.deepEqual(await created.json(), { list: { ...manualList, items: [] }, replayed: false });

    const rejectedCustom = await fetch(`${base}/shopping-list/items`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ customName: 'Món tự nhập', amount: 1, unit: 'piece' }) });
    assert.equal(rejectedCustom.status, 400);

    const badUnit = await fetch(`${base}/shopping-list/items`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ foodId: spinach.id, amount: 250, unit: 'ml' }) });
    assert.equal(badUnit.status, 400);
    assert.equal((await badUnit.json()).code, 'INVALID_MEASUREMENT_UNIT');

    const itemRes = await fetch(`${base}/shopping-list/items`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ foodId: spinach.id, amount: 2, unit: 'bunch' }) });
    assert.equal(itemRes.status, 201);
    const itemBody = await itemRes.json();
    assert.equal(itemBody.item.name, 'Rau muống');
    assert.equal(itemBody.item.unit, 'bunch');
    assert.equal(itemBody.item.purchased, false);
    assert.equal(itemBody.item.source.id, 'vietnam-nin');
    assert.deepEqual(itemBody.item.source.measurement.allowedUnits, ['bunch', 'g', 'kg', 'pack']);
    sourceUnavailable = true;

    const badPatchUnit = await fetch(`${base}/shopping-list/items/82b4fefe-81fd-44f1-8be0-905e33f10b16`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount: 1, unit: 'l' }) });
    assert.equal(badPatchUnit.status, 400);
    assert.equal((await badPatchUnit.json()).code, 'INVALID_MEASUREMENT_UNIT');

    const validPatchUnit = await fetch(`${base}/shopping-list/items/82b4fefe-81fd-44f1-8be0-905e33f10b16`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount: 250, unit: 'g' }) });
    assert.equal(validPatchUnit.status, 200);

  });
  assert.deepEqual(calls[0], ['createManual', { db: { scoped: true }, userId: user.id, requestKey: 'grocery-manual-1' }]);
  assert.equal(calls.find(call => call[0] === 'addShoppingItem')[1].item.foodId, spinach.id);
  assert.equal(lookupCalls, 2, 'only item creation should consult the source');
});

test('batch item upsert, mark-all, and atomic sync-purchased routes validate payloads and forward owner-scoped calls', async () => {
  const calls = [];
  const spinach = {
    id: 'vietnam-nin:VEG-1',
    name: 'Rau muống',
    measurement: { group: 'leafy_vegetable', categoryLabel: 'Rau lá', defaultUnit: 'bunch', allowedUnits: ['bunch', 'g', 'kg', 'pack'] },
    source: { id: 'vietnam-nin', recordId: 'VEG-1', edition: 'online lookup snapshot' },
    catalogVersion: 'local-1',
  };
  const updatedList = { id: 'list-1', sourcePlanId: null, isCurrent: true, items: [{ id: 'item-1', foodId: spinach.id, name: 'Rau muống', amount: 3, unit: 'bunch', purchased: true }] };
  const repository = {
    async upsertShoppingItems(input) { calls.push(['upsert', input]); return { items: updatedList.items, conflicts: [], list: updatedList }; },
    async markAllShoppingItems(input) { calls.push(['markAll', input]); return { list: updatedList }; },
    async syncPurchasedToPantry(input) { calls.push(['sync', input]); return { syncedCount: 1, skippedConflicts: [], list: { ...updatedList, items: [] }, pantry: { items: [], total: 0, limit: 100, offset: 0 } }; },
  };
  await withServer(createAccountGroceryRouter({ repository, foodSource: { async getFood() { return spinach; } }, requireCurrentConsent: consent }), async base => {
    const badBatch = await fetch(`${base}/shopping-list/items/batch`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: [] }) });
    assert.equal(badBatch.status, 400);

    const batchRes = await fetch(`${base}/shopping-list/items/batch`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ items: [{ foodId: spinach.id, amount: 2, unit: 'bunch' }] }),
    });
    assert.equal(batchRes.status, 200);
    assert.equal((await batchRes.json()).list.items.length, 1);

    const badMark = await fetch(`${base}/shopping-list/mark-all`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ purchased: 'true' }) });
    assert.equal(badMark.status, 400);

    const markRes = await fetch(`${base}/shopping-list/mark-all`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ purchased: true }) });
    assert.equal(markRes.status, 200);

    const syncRes = await fetch(`${base}/shopping-list/sync-purchased`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ overwriteIncompatible: true }) });
    assert.equal(syncRes.status, 200);
    assert.equal((await syncRes.json()).syncedCount, 1);
  });

  assert.equal(calls[0][0], 'upsert');
  assert.equal(calls[0][1].userId, user.id);
  assert.deepEqual(calls[1], ['markAll', { db: { scoped: true }, userId: user.id, purchased: true }]);
  assert.deepEqual(calls[2], ['sync', { db: { scoped: true }, userId: user.id, overwriteIncompatible: true }]);
});
