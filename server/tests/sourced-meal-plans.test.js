const test = require('node:test');
const assert = require('node:assert/strict');
const { createSourcedMealPlan } = require('../src/services/sourced-meal-plans');
const { loadDatabaseBrowser } = require('../src/services/database-browser');

const profile = { mode: 'healthy', allergies: [], red_flags: [], hard_limits: {}, updated_at: '2026-11-24T00:00:00.000Z' };

test('does not query a provider or create a plan while the Institute catalog is pending', async () => {
  let calls = 0;
  const result = await createSourcedMealPlan({
    foods: [],
    catalog: { version: 'vietnam-nin-pending-v1', status: 'pending', sources: [] },
    profile,
    foodSource: {
      async search() { calls += 1; return { items: [] }; },
      async getFood() { calls += 1; return null; },
    },
    input: { contractVersion: 1, preferences: '' },
  });

  assert.equal(result.status, 'unavailable');
  assert.equal(result.unavailability.code, 'FOOD_SOURCE_UNAVAILABLE');
  assert.match(result.unavailability.message, /Viện Dinh dưỡng/);
  assert.equal(result.metadata.catalogVersion, 'vietnam-nin-pending-v1');
  assert.deepEqual(result.plan, []);
  assert.equal(calls, 0);
});

test('development snapshot planner generates feasible Vietnamese plans while keeping allergies, red flags, hard limits, and prices strict', async () => {
  const browser = loadDatabaseBrowser();
  const snapshotPlanner = browser.createMealPlanningContext();

  const balanced = await createSourcedMealPlan({
    foods: [],
    catalog: { version: 'vietnam-nin-pending-v1', status: 'pending', sources: [] },
    profile,
    snapshotPlanner,
    input: { contractVersion: 1, dietaryVariety: 'balanced', preferences: 'món Việt; dễ nấu' },
  });
  assert.equal(balanced.status, 'feasible');
  assert.equal(balanced.planFeasible, true);
  assert.equal(balanced.plan.length, 3);
  assert.ok(Number.isSafeInteger(balanced.estimatedCostVnd) && balanced.estimatedCostVnd > 0);
  assert.equal(balanced.metadata.catalogVersion, browser.index.version);
  assert.equal(balanced.metadata.environmentScope, 'development-and-test-only');
  assert.ok(balanced.plan.every(meal => meal.portions.every(portion => portion.foodId.startsWith('vietnam-nin:'))));
  assert.ok(balanced.plan.every(meal => Number.isFinite(meal.preparationTimeMinutes) && meal.instructions.length > 0));
  const foodById = new Map(snapshotPlanner.foods.map(food => [food.id, food]));
  for (const meal of balanced.plan) {
    assert.equal(meal.name, meal.portions.map(portion => portion.food).join(' · '));
    for (const nutrient of ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG', 'fiberG', 'sodiumMg']) {
      const expected = meal.portions.reduce((total, portion) =>
        total + foodById.get(portion.foodId).per100g[nutrient] * portion.grams / 100, 0);
      assert.equal(meal.nutrients[nutrient], Math.round(expected * 10) / 10);
    }
    const expectedCost = meal.portions.reduce((total, portion) =>
      total + foodById.get(portion.foodId).price.valueVndPer100g * portion.grams / 100, 0);
    assert.equal(meal.estimatedCostVnd, Math.round(expectedCost));
  }
  assert.ok(balanced.plan.every(meal => meal.price?.status === 'estimated'
    && meal.price.budgetEligible === true
    && meal.priceEstimateType === 'category-range-midpoint'
    && meal.referencePriceSummary?.budgetEligible === true
    && Number.isFinite(meal.referencePriceSummary?.midpointVnd)));
  assert.ok(balanced.warnings.some(warning => warning.code === 'BUDGET_USES_ESTIMATES'));

  const budgetFeasible = await createSourcedMealPlan({
    snapshotPlanner,
    profile,
    input: { contractVersion: 1, budgetVnd: 100000, preferences: '' },
  });
  assert.equal(budgetFeasible.status, 'feasible');
  assert.ok(budgetFeasible.estimatedCostVnd <= 100000);

  const budgetTooLow = await createSourcedMealPlan({
    snapshotPlanner,
    profile,
    input: { contractVersion: 1, budgetVnd: 0, preferences: '' },
  });
  assert.equal(budgetTooLow.status, 'infeasible');
  assert.equal(budgetTooLow.infeasibility.code, 'BUDGET_TOO_LOW');
  assert.ok(budgetTooLow.infeasibility.details[0].minimumSourcedCostVnd > 0);

  const withAllergy = await createSourcedMealPlan({
    profile: { ...profile, allergies: ['hải sản'] },
    snapshotPlanner,
    input: { contractVersion: 1, preferences: '' },
  });
  assert.equal(withAllergy.status, 'feasible');
  assert.equal(withAllergy.planFeasible, true);
  assert.ok(withAllergy.plan.every(meal => meal.portions.every(portion =>
    !['VPF-000008-425', 'VPF-000080-353', 'VPF-000110-323', 'VPF-000254-179'].some(recordId => portion.foodId.endsWith(recordId))
  )));
  assert.ok(withAllergy.warnings.some(warning => warning.code === 'ALLERGEN_EVIDENCE_SYNTHETIC'));
  assert.equal(withAllergy.metadata.allergenEvidenceMode, 'synthetic-demo');
  assert.ok(withAllergy.limitations.some(limitation => limitation.includes('không xác nhận an toàn khi ăn')));

  const unsupportedAllergy = await createSourcedMealPlan({
    profile: { ...profile, allergies: ['phấn hoa'] },
    snapshotPlanner,
    input: { contractVersion: 1, preferences: '' },
  });
  assert.equal(unsupportedAllergy.status, 'unavailable');
  assert.equal(unsupportedAllergy.unavailability.code, 'ALLERGEN_NOT_COVERED');
  assert.deepEqual(unsupportedAllergy.plan, []);

  const withRedFlag = await createSourcedMealPlan({
    profile: { ...profile, red_flags: ['chest_pain'] },
    snapshotPlanner,
    input: { contractVersion: 1, preferences: '' },
  });
  assert.equal(withRedFlag.status, 'unavailable');
  assert.equal(withRedFlag.unavailability.code, 'HEALTH_REVIEW_REQUIRED');

  const patientFeasible = await createSourcedMealPlan({
    profile: { ...profile, mode: 'patient', hard_limits: { sodiumMg: { max: 1100, unit: 'mg' } } },
    snapshotPlanner,
    input: { contractVersion: 1, preferences: '' },
  });
  assert.equal(patientFeasible.status, 'feasible');
  assert.ok(patientFeasible.dailyTotals.sodiumMg <= 1100);

  const patientImpossible = await createSourcedMealPlan({
    profile: { ...profile, mode: 'patient', hard_limits: { energyKcal: { max: 0, unit: 'kcal' } } },
    snapshotPlanner,
    input: { contractVersion: 1, preferences: '' },
  });
  assert.equal(patientImpossible.status, 'infeasible');
  assert.equal(patientImpossible.infeasibility.code, 'HARD_LIMITS_UNSATISFIABLE');
  assert.deepEqual(patientImpossible.plan, []);
});
