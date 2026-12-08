const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createMealPlanRouter, parsePlanInput, parseWeekInput } = require('../src/routes/meal-plans');

const profile = { id: 'synthetic-user-a', username: 'patient_a', mode: 'healthy', allergies: [], red_flags: [], hard_limits: {}, updated_at: '2026-11-24T00:00:00.000Z' };
const food = { id: 'rice-steamed', name: 'Cơm', category: 'Grain', tags: [], preparation: { description: 'Source query: rice, white, long-grain, regular, cooked.' } };
const catalog = { version: 'synthetic-test-v1', status: 'licensed', sources: [{ id: 'recipe-source', kind: 'internal', name: 'Recipes', url: null }, { id: 'synthetic-test-source', kind: 'external', name: 'Synthetic test provider', url: null, rights: { redistributionStatus: 'permitted' } }], nutrientUnits: {} };
const routableFoods = [
  { id: 'rice-steamed', recordId: '12345', name: 'Rice, white, long-grain, regular, cooked', nutrients: { energyKcal: 130, proteinG: 2.7, carbohydrateG: 28, fatG: 0.3, fiberG: 0.4, sodiumMg: 1 } },
  { id: 'chicken-thigh', recordId: '12346', name: 'Chicken thigh with skin, cooked', nutrients: { energyKcal: 229, proteinG: 25, carbohydrateG: 0, fatG: 15, fiberG: 0, sodiumMg: 90 } },
  { id: 'lentils-cooked', recordId: '12347', name: 'Lentils, cooked', nutrients: { energyKcal: 116, proteinG: 9, carbohydrateG: 20, fatG: 0.4, fiberG: 8, sodiumMg: 2 } },
  { id: 'canola-oil', recordId: '12348', name: 'Canola oil', nutrients: { energyKcal: 884, proteinG: 0, carbohydrateG: 0, fatG: 100, fiberG: 0, sodiumMg: 0 } },
];

function sourcedNutrients(values) {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, {
    value,
    unit: key === 'energyKcal' ? 'kcal' : key === 'sodiumMg' ? 'mg' : 'g',
  }]));
}

test('meal plan parser accepts only a bounded daily VND budget', () => {
  assert.deepEqual(parsePlanInput({ contractVersion: 1, budgetVnd: 100000 }), { contractVersion: 1, preferences: '', dietaryVariety: 'balanced', budgetVnd: 100000 });
  assert.equal(parsePlanInput({ contractVersion: 1, budgetVnd: 10000001 }), null);
  assert.equal(parsePlanInput({ contractVersion: 1, budgetVnd: 100000.5 }), null);
});

test('daily and weekly plan parsers accept a boolean optional snack choice and reject other values', () => {
  assert.equal(parsePlanInput({ includeSnack: true }).includeSnack, true);
  assert.equal(parsePlanInput({ includeSnack: false }).includeSnack, false);
  assert.equal(parsePlanInput({ includeSnack: 'yes' }), null);
  assert.equal(parseWeekInput({ weekStart: '2026-12-07', includeSnack: true }).includeSnack, true);
  assert.deepEqual(parsePlanInput({ recentMealSignatures: [{ slot: 'Bữa phụ sáng', foodIds: ['fruit'] }] }).recentMealSignatures, [
    { slot: 'Bữa phụ', foodIds: ['fruit'] },
  ]);
});

test('daily parser validates retained meal portions and same-day exclusions', () => {
  assert.ok(parsePlanInput({ fixedMeals: [{ slot: 'Bữa trưa', portions: [{ foodId: 'office-lunch', grams: 688 }] }] }));
  assert.equal(parsePlanInput({ fixedMeals: [{ slot: 'Bữa trưa', portions: [{ foodId: 'office-lunch', grams: 10001 }] }] }), null);
  const parsed = parsePlanInput({
    contractVersion: 1,
    fixedMeals: [{ slot: 'Bữa trưa', portions: [{ foodId: 'food-1', grams: 320 }] }],
    excludedMealSignatures: [{ slot: 'Bữa sáng', foodIds: ['deleted-food'] }],
  });
  assert.deepEqual(parsed.fixedMeals, [{ slot: 'Bữa trưa', portions: [{ foodId: 'food-1', grams: 320 }] }]);
  assert.deepEqual(parsed.excludedMealSignatures, [{ slot: 'Bữa sáng', foodIds: ['deleted-food'] }]);
  assert.equal(parsePlanInput({ fixedMeals: [{ slot: 'Bữa trưa', portions: [{ foodId: 'food-1', grams: 10 }] }] }), null);
  assert.equal(parsePlanInput({ fixedMeals: [{ slot: 'Bữa trưa', portions: [{ foodId: 'food-1', grams: 320, nutrient: 400 }] }] }), null);
});

test('weekly meal-plan parser requires a Monday start and accepts two dated history buckets', () => {
  const parsed = parseWeekInput({
    contractVersion: 1,
    weekStart: '2026-12-07',
    recentDays: [
      { date: '2026-12-05', meals: [] },
      { date: '2026-12-06', meals: [{ slot: 'Bữa sáng', foodIds: ['food-1'] }] },
    ],
  });
  assert.equal(parsed.weekStart, '2026-12-07');
  assert.equal(parsed.recentDays[1].meals[0].foodIds[0], 'food-1');
  assert.equal(parseWeekInput({ weekStart: '2026-12-08' }), null);
  assert.equal(parseWeekInput({ weekStart: '2026-02-30' }), null);
});

async function withServer(router, run) {
  const app = express(); app.use(express.json()); app.use('/api/v1/me/meal-plans', router);
  const server = await new Promise(resolve => { const value = app.listen(0, '127.0.0.1', () => resolve(value)); });
  try { await run(`http://127.0.0.1:${server.address().port}/api/v1/me/meal-plans`); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

function requestContext() {
  const sourceRecords = routableFoods.map(record => ({
    id: `synthetic-test-source:${record.recordId}`,
    recordId: record.recordId,
    name: record.name,
    nutrients: sourcedNutrients(record.nutrients),
  }));
  const db = { from(table) {
    assert.equal(table, 'profiles');
    return { select: () => ({ eq: (_key, owner) => ({ maybeSingle: async () => ({ data: owner === profile.id ? profile : null, error: null }) }) }) };
  } };
  const foodSource = {
    async search() { return { items: sourceRecords.map(record => ({ ...record, source: { id: 'synthetic-test-source', recordId: record.recordId } })) }; },
    async getFood(recordId) {
      const record = sourceRecords.find(candidate => candidate.recordId === recordId);
      assert.ok(record);
      return {
        ...record,
        catalogVersion: 'synthetic-test-v1',
        source: { id: 'synthetic-test-source', recordId, edition: '2025-01-01' },
        nutrition: { basis: { amount: 100, unit: 'g', ediblePortion: true }, values: record.nutrients },
        provenance: { groups: { nutrition: { sourceReference: 'https://example.test/synthetic-food-row' } } },
        review: { status: 'approved', reviewedBy: 'synthetic-test-reviewer', reviewedOn: '2026-01-02' },
      };
    },
  };
  return { db, foodSource };
}

function testConsent(db) {
  return (req, _res, next) => { req.auth = { user: { id: profile.id } }; req.userDatabase = db; next(); };
}

test('meal-plan route stores only feasible account-owned sourced snapshots with server profile constraints', async () => {
  const { db, foodSource } = requestContext();
  let stored;
  const repository = {
    async replay() { return null; },
    async create(input) { stored = input; return { replayed: false, record: { id: 'saved-plan-1', plan: input.plan, createdAt: '2026-11-24T00:00:00.000Z', catalogVersion: input.catalogVersion, profileUpdatedAt: input.profileUpdatedAt } }; },
  };
  const candidates = routableFoods.map(record => ({
    ...food,
    id: record.id,
    name: record.name,
    sourceSearchTerm: record.name,
    // This route fixture models synthetic complete dishes; composition is tested separately.
    mealRoles: { completeMeal: true, staple: true, protein: true, vegetable: true },
  }));
  const router = createMealPlanRouter({ foods: candidates, catalog, foodSource, repository, requireCurrentConsent: testConsent(db) });
  await withServer(router, async base => {
    const response = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'plan-intent-001' }, body: JSON.stringify({ contractVersion: 1, preferences: 'rice' }) });
    const body = await response.json();
    assert.equal(response.status, 201, JSON.stringify(body));
    assert.equal(body.status, 'feasible');
    assert.equal(body.savedPlan.id, 'saved-plan-1');
    assert.equal(stored.userId, profile.id);
    assert.deepEqual(stored.input, { contractVersion: 1, preferences: 'rice', dietaryVariety: 'balanced' });
    const selectedPortions = stored.plan.plan.flatMap(meal => meal.portions);
    assert.ok(selectedPortions.some(portion => portion.foodId === 'synthetic-test-source:12345'));
    assert.equal(new Set(selectedPortions.map(portion => portion.foodId)).size, selectedPortions.length);
  });
});

test('meal-plan route forwards retained meals and persists same-day exclusions', async () => {
  const { db } = requestContext();
  let stored;
  let generatedInput;
  const repository = {
    async replay() { return null; },
    async create(input) {
      stored = input;
      return { replayed: false, record: { id: 'saved-replacement', plan: input.plan, createdAt: '2026-12-01T00:00:00.000Z', catalogVersion: input.catalogVersion, profileUpdatedAt: input.profileUpdatedAt } };
    },
  };
  const router = createMealPlanRouter({
    repository,
    requireCurrentConsent: testConsent(db),
    planGenerator: async ({ input }) => {
      generatedInput = input;
      return { status: 'feasible', planFeasible: true, plan: [], metadata: { catalogVersion: 'synthetic-test-v1' } };
    },
  });

  await withServer(router, async base => {
    const response = await fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'replacement-intent-01' },
      body: JSON.stringify({
        contractVersion: 1,
        scheduledDate: '2026-12-07',
        fixedMeals: [{ slot: 'Bữa trưa', portions: [{ foodId: 'rice-steamed', grams: 320 }] }],
        excludedMealSignatures: [{ slot: 'Bữa sáng', foodIds: ['deleted-food'] }],
      }),
    });
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.deepEqual(generatedInput.fixedMeals, [{ slot: 'Bữa trưa', portions: [{ foodId: 'rice-steamed', grams: 320 }] }]);
    assert.deepEqual(stored.plan.metadata.excludedMealSignatures, [{ slot: 'Bữa sáng', foodIds: ['deleted-food'] }]);
    assert.deepEqual(result.metadata.excludedMealSignatures, [{ slot: 'Bữa sáng', foodIds: ['deleted-food'] }]);
  });
});

test('daily route supports previewOnly without saving to the repository', async () => {
  const { db } = requestContext();
  let createCalls = 0;
  let replayCalls = 0;
  const repository = {
    async replay() { replayCalls += 1; return null; },
    async create() { createCalls += 1; throw new Error('Should not persist previewOnly'); },
  };
  const router = createMealPlanRouter({
    repository,
    requireCurrentConsent: testConsent(db),
    planGenerator: async () => ({
      status: 'feasible',
      planFeasible: true,
      plan: [{ slot: 'Bữa trưa', name: 'Bún bò', portions: [] }],
      metadata: { catalogVersion: 'synthetic-test-v1' },
    }),
  });

  await withServer(router, async base => {
    const response = await fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'preview-intent-001' },
      body: JSON.stringify({
        contractVersion: 1,
        previewOnly: true,
        scheduledDate: '2026-12-07',
        excludedMealSignatures: [{ slot: 'Bữa trưa', foodIds: ['com-te'] }],
      }),
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.planFeasible, true);
    assert.equal(result.savedPlan, undefined);
    assert.equal(createCalls, 0);
    assert.equal(replayCalls, 0);
  });

  assert.equal(parseWeekInput({ weekStart: '2026-12-07', previewOnly: true }), null);
  assert.ok(parsePlanInput({
    previewOnly: true,
    recentDaySignatures: [{
      meals: [
        { slot: 'Bữa sáng', foodIds: ['f1'] },
        { slot: 'Bữa trưa', foodIds: ['f2'] },
        { slot: 'Bữa tối', foodIds: ['f3'] },
        { slot: 'Bữa phụ', foodIds: ['f4'] },
      ],
    }],
  }));
});

test('weekly route generates seven dated plans with a two-day meal cooldown', async () => {
  const { db } = requestContext();
  const stored = [];
  const generated = [];
  const repository = {
    async replay() { return null; },
    async create(input) {
      stored.push(input);
      return { replayed: false, record: { id: `saved-${stored.length}`, plan: input.plan, createdAt: '2026-12-01T00:00:00.000Z', catalogVersion: input.catalogVersion, profileUpdatedAt: input.profileUpdatedAt } };
    },
  };
  const planGenerator = async ({ input }) => {
    generated.push(input);
    return {
      status: 'feasible',
      planFeasible: true,
      plan: ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].map((slot, index) => ({
        id: `meal-${index}`,
        slot,
        portions: [{ foodId: `${input.scheduledDate}-food-${index}` }],
      })),
      metadata: { catalogVersion: 'synthetic-test-v1', scheduledDate: input.scheduledDate },
    };
  };
  const router = createMealPlanRouter({ repository, planGenerator, requireCurrentConsent: testConsent(db) });

  await withServer(router, async base => {
    const response = await fetch(`${base}/week`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'week-intent-001' },
      body: JSON.stringify({
        contractVersion: 1,
        weekStart: '2026-12-07',
        includeSnack: true,
        recentDays: [
          { date: '2026-12-05', meals: ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].map((slot, index) => ({ slot, foodIds: [`sat-${index}`] })) },
          { date: '2026-12-06', meals: ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].map((slot, index) => ({ slot, foodIds: [`sun-${index}`] })) },
        ],
      }),
    });
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.equal(result.days.length, 7);
    assert.equal(result.days[0].date, '2026-12-07');
    assert.equal(result.days[6].date, '2026-12-13');
    assert.equal(generated.length, 7);
    assert.equal(generated[0].includeSnack, true);
    assert.equal(stored.length, 7);
    assert.deepEqual(generated[0].recentMealSignatures.map(item => item.foodIds[0]), [
      'sat-0', 'sat-1', 'sat-2', 'sun-0', 'sun-1', 'sun-2',
    ]);
    assert.deepEqual(generated[1].recentMealSignatures.map(item => item.foodIds[0]), [
      'sun-0', 'sun-1', 'sun-2',
      '2026-12-07-food-0', '2026-12-07-food-1', '2026-12-07-food-2',
    ]);
    assert.deepEqual(generated[2].recentMealSignatures.map(item => item.foodIds[0]), [
      '2026-12-07-food-0', '2026-12-07-food-1', '2026-12-07-food-2',
      '2026-12-08-food-0', '2026-12-08-food-1', '2026-12-08-food-2',
    ]);
    assert.deepEqual(generated[3].recentMealSignatures.map(item => item.foodIds[0]), [
      '2026-12-08-food-0', '2026-12-08-food-1', '2026-12-08-food-2',
      '2026-12-09-food-0', '2026-12-09-food-1', '2026-12-09-food-2',
    ]);
    assert.equal(generated[0].recentDaySignatures.length, 2);
    assert.equal(generated[2].recentDaySignatures.length, 4);
  });
});

test('weekly route fills missing client history from the account saved plans', async () => {
  const { db } = requestContext();
  const generated = [];
  const repository = {
    async replay() { return null; },
    async list() {
      return { items: [{ plan: {
        metadata: { scheduledDate: '2026-12-06' },
        plan: ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].map((slot, index) => ({
          slot,
          portions: [{ foodId: `saved-previous-${index}` }],
        })),
      } }] };
    },
    async create(input) {
      return { replayed: false, record: { id: `saved-${generated.length}`, plan: input.plan, createdAt: '2026-12-01T00:00:00.000Z', catalogVersion: input.catalogVersion, profileUpdatedAt: input.profileUpdatedAt } };
    },
  };
  const planGenerator = async ({ input }) => {
    generated.push(input);
    return {
      status: 'feasible',
      planFeasible: true,
      plan: ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].map((slot, index) => ({
        slot,
        portions: [{ foodId: `${input.scheduledDate}-food-${index}` }],
      })),
      metadata: { catalogVersion: 'synthetic-test-v1', scheduledDate: input.scheduledDate },
    };
  };
  const router = createMealPlanRouter({ repository, planGenerator, requireCurrentConsent: testConsent(db) });

  await withServer(router, async base => {
    const response = await fetch(`${base}/week`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'week-history-001' },
      body: JSON.stringify({ contractVersion: 1, weekStart: '2026-12-07' }),
    });
    assert.equal(response.status, 201);
    assert.equal(generated.length, 7);
    assert.deepEqual(generated[0].recentMealSignatures.map(item => item.foodIds[0]), [
      'saved-previous-0', 'saved-previous-1', 'saved-previous-2',
    ]);
    assert.deepEqual(generated[1].recentMealSignatures.map(item => item.foodIds[0]), [
      'saved-previous-0', 'saved-previous-1', 'saved-previous-2',
      '2026-12-07-food-0', '2026-12-07-food-1', '2026-12-07-food-2',
    ]);
  });
});

test('weekly route returns saved days with a retriable infeasible result', async () => {
  const { db } = requestContext();
  const stored = [];
  let generationIndex = 0;
  const repository = {
    async replay() { return null; },
    async create(input) {
      stored.push(input);
      return { replayed: false, record: { id: `saved-${stored.length}`, plan: input.plan, createdAt: '2026-12-01T00:00:00.000Z', catalogVersion: input.catalogVersion, profileUpdatedAt: input.profileUpdatedAt } };
    },
  };
  const planGenerator = async ({ input }) => {
    generationIndex += 1;
    if (generationIndex === 3) {
      return { status: 'infeasible', planFeasible: false, plan: [], infeasibility: { code: 'NO_FEASIBLE_PLAN', message: 'No plan for this date.' } };
    }
    return {
      status: 'feasible',
      planFeasible: true,
      plan: ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].map((slot, index) => ({
        id: `meal-${index}`,
        slot,
        portions: [{ foodId: `${input.scheduledDate}-food-${index}` }],
      })),
      metadata: { catalogVersion: 'synthetic-test-v1', scheduledDate: input.scheduledDate },
    };
  };
  const router = createMealPlanRouter({ repository, planGenerator, requireCurrentConsent: testConsent(db) });

  await withServer(router, async base => {
    const response = await fetch(`${base}/week`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'week-intent-partial' },
      body: JSON.stringify({ contractVersion: 1, weekStart: '2026-12-07' }),
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.status, 'infeasible');
    assert.equal(result.failedDate, '2026-12-09');
    assert.equal(result.completedDays.length, 2);
    assert.equal(stored.length, 2);
  });
});

test('meal-plan API rejects client-provided allergies or hard limits and requires idempotency', async () => {
  const { db, foodSource } = requestContext();
  let createCalls = 0;
  const repository = { async replay() { return null; }, async create() { createCalls += 1; } };
  const router = createMealPlanRouter({ foods: [food], catalog, foodSource, repository, requireCurrentConsent: testConsent(db) });
  await withServer(router, async base => {
    const tampered = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'plan-intent-001' }, body: JSON.stringify({ contractVersion: 1, allergies: [], hardLimits: {} }) });
    assert.equal(tampered.status, 400);
    assert.equal((await tampered.json()).code, 'INVALID_MEAL_PLAN_REQUEST');
    const missingKey = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contractVersion: 1 }) });
    assert.equal(missingKey.status, 400);
    assert.equal((await missingKey.json()).code, 'INVALID_IDEMPOTENCY_KEY');
  });
  assert.equal(createCalls, 0);
});

test('daily meal budget is evaluated only when the plan has sourced prices', async () => {
  const { db, foodSource } = requestContext();
  let createCalls = 0;
  const router = createMealPlanRouter({ foods: [food], catalog, foodSource, repository: { async replay() { return null; }, async create() { createCalls += 1; } }, requireCurrentConsent: testConsent(db) });
  await withServer(router, async base => {
    const response = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'plan-budget-001' }, body: JSON.stringify({ contractVersion: 1, budgetVnd: 100000 }) });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.status, 'unavailable');
    assert.equal(result.unavailability.code, 'PRICE_DATA_UNAVAILABLE');
  });
  assert.equal(createCalls, 0);
});

test('saved plan retries replay before contacting the food provider', async () => {
  const { db } = requestContext();
  let providerCalls = 0;
  const saved = { id: 'saved-plan-1', plan: { status: 'feasible', planFeasible: true, plan: [] }, createdAt: '2026-11-24T00:00:00.000Z', catalogVersion: 'synthetic-test-v1', profileUpdatedAt: profile.updated_at };
  const repository = {
    async replay(input) { assert.equal(input.userId, profile.id); return { record: saved, replayed: true }; },
    async create() { assert.fail('a replay must not insert again'); },
  };
  const router = createMealPlanRouter({ foods: [food], catalog, foodSource: { async search() { providerCalls += 1; throw new Error('offline'); } }, repository, requireCurrentConsent: testConsent(db) });
  await withServer(router, async base => {
    const response = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'plan-intent-001' }, body: JSON.stringify({ contractVersion: 1, preferences: 'rice' }) });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).savedPlan.id, 'saved-plan-1');
  });
  assert.equal(providerCalls, 0);
});

test('meal-plan history delegates bounded pagination to owner-scoped repository', async () => {
  let listed;
  const { db } = requestContext();
  const router = createMealPlanRouter({ repository: { async list(value) { listed = value; return { items: [], ...value, total: 0 }; } }, requireCurrentConsent: testConsent(db) });
  await withServer(router, async base => {
    const response = await fetch(`${base}?limit=10&offset=20`);
    assert.equal(response.status, 200);
    assert.equal(listed.userId, profile.id);
    assert.deepEqual({ limit: listed.limit, offset: listed.offset }, { limit: 10, offset: 20 });
    assert.equal((await fetch(`${base}?limit=100`)).status, 400);
  });
});
