const test = require('node:test');
const assert = require('node:assert/strict');
const { createSourcedMealPlan } = require('../src/services/sourced-meal-plans');
const { loadDatabaseBrowser } = require('../src/services/database-browser');

const profile = { mode: 'healthy', allergies: [], red_flags: [], hard_limits: {}, updated_at: '2026-11-24T00:00:00.000Z' };

test('does not query a provider or create a plan while the Institute catalog is pending', async () => {
  let calls = 0;
  const result = await createSourcedMealPlan({
    foods: [],
    mealTemplates: [],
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
    mealTemplates: [],
    catalog: { version: 'vietnam-nin-pending-v1', status: 'pending', sources: [] },
    profile,
    snapshotPlanner,
    input: { contractVersion: 1, dietaryVariety: 'balanced', preferences: 'món Việt; dễ nấu' },
  });
  assert.equal(balanced.status, 'feasible');
  assert.equal(balanced.planFeasible, true);
  assert.equal(balanced.plan.length, 3);
  assert.equal(balanced.estimatedCostVnd, null);
  assert.equal(balanced.metadata.catalogVersion, browser.index.version);
  assert.equal(balanced.metadata.environmentScope, 'development-and-test-only');
  assert.ok(balanced.plan.every(meal => meal.portions.every(portion => portion.foodId.startsWith('vietnam-nin:'))));
  assert.ok(balanced.plan.every(meal => Number.isFinite(meal.preparationTimeMinutes) && meal.instructions.length > 0));
  assert.ok(balanced.plan.every(meal => meal.referencePriceSummary?.budgetEligible === false && Number.isFinite(meal.referencePriceSummary?.lowVnd)));

  const withAllergy = await createSourcedMealPlan({
    profile: { ...profile, allergies: ['hải sản'] },
    snapshotPlanner,
    input: { contractVersion: 1, preferences: '' },
  });
  assert.equal(withAllergy.status, 'unavailable');
  assert.equal(withAllergy.unavailability.code, 'ALLERGEN_COVERAGE_UNAVAILABLE');
  assert.deepEqual(withAllergy.plan, []);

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
    profile: { ...profile, mode: 'patient', hard_limits: { energyKcal: { max: 200, unit: 'kcal' } } },
    snapshotPlanner,
    input: { contractVersion: 1, preferences: '' },
  });
  assert.equal(patientImpossible.status, 'infeasible');
  assert.equal(patientImpossible.infeasibility.code, 'HARD_LIMITS_UNSATISFIABLE');
  assert.deepEqual(patientImpossible.plan, []);

  const veganPlan = await createSourcedMealPlan({
    profile,
    snapshotPlanner,
    input: { contractVersion: 1, dietaryVariety: 'balanced', specialDiets: ['vegan'] },
  });
  assert.equal(veganPlan.status, 'feasible');
  assert.deepEqual(veganPlan.constraintsApplied.specialDiets, ['vegan']);
  assert.ok(veganPlan.plan.every(meal => /chay|xôi ngô/i.test(meal.name)));
  assert.equal(veganPlan.warnings.some(warning => warning.code === 'SPECIAL_DIET_UNMET'), false);

  const avoidedPlan = await createSourcedMealPlan({
    profile,
    snapshotPlanner,
    input: { contractVersion: 1, dietaryVariety: 'balanced', avoidedIngredients: ['beef', 'shrimp', 'egg', 'mushroom'] },
  });
  assert.equal(avoidedPlan.status, 'feasible');
  assert.deepEqual(avoidedPlan.constraintsApplied.avoidedIngredients, ['beef', 'shrimp', 'egg', 'mushroom']);
  assert.equal(avoidedPlan.warnings.some(warning => warning.code === 'AVOIDED_INGREDIENT_UNMET'), false);
  assert.ok(avoidedPlan.plan.every(meal => !/bò|tôm|ốp la|trứng|nấm/i.test(meal.name)));
});
