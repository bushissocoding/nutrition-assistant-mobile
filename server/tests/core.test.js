const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateFood, calculateTotals } = require('../src/services/nutrition');
const { dietaryVarietyPenalty, generatePlan, validateMealPlanRequest } = require('../src/services/meal-planner');
const { createSyntheticPlannerFixture } = require('./helpers/synthetic-planner-data');

const { foods, catalog } = createSyntheticPlannerFixture();
const nutrientKeys = ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG', 'fiberG', 'sodiumMg'];

function pricedFoods(sourceFoods = foods) {
  return sourceFoods.map(food => ({
    ...food,
    price: {
      valueVndPer100g: 100,
      unit: 'VND',
      basis: '100g',
      status: 'reported',
      version: 'synthetic-price-v1',
      provenance: {
        sourceId: 'synthetic-fixture',
        sourceRecordId: `synthetic-price-${food.id}`,
        edition: 'synthetic-price-v1',
        method: 'Synthetic test-only price per 100 g.',
      },
    },
  }));
}

test('nutrition calculation scales a food from 100g to the requested portion', () => {
  const rice = foods.find(food => food.id === 'rice-steamed');
  assert.equal(calculateFood(rice, 100).energyKcal, 100);
  assert.equal(calculateFood(rice, 50).energyKcal, 50);
  assert.equal(calculateTotals([{ foodId: rice.id, grams: 100 }], foods).sodiumMg, 10);
});

test('MILP planner selects foods directly and reports traceable gram portions for three meals', async () => {
  const result = await generatePlan({ foods, catalog });
  assert.equal(result.status, 'feasible');
  assert.equal(result.planFeasible, true);
  assert.deepEqual(result.plan.map(meal => meal.slot), ['Bữa sáng', 'Bữa trưa', 'Bữa tối']);
  assert.equal(result.metadata.algorithmVersion, 'meal-planner-milp-v22');
  assert.equal(result.metadata.solver, 'HiGHS');
  assert.equal(result.metadata.solverStatus, 'Optimal');
  assert.equal(result.metadata.catalogVersion, catalog.version);
  assert.equal(result.metadata.nutrientUnits.sodiumMg, 'mg');
  assert.equal(result.estimatedCostVnd, null);
  assert.ok(result.warnings.some(warning => warning.code === 'PRICE_DATA_UNAVAILABLE'));
  assert.ok(result.plan.flatMap(meal => meal.portions).every(portion => Number.isInteger(portion.grams) && portion.grams >= 20 && portion.grams <= 500));
  assert.ok(result.plan.flatMap(meal => meal.portions).every(portion => portion.provenance.foodVersion && portion.provenance.sourceId && portion.provenance.edition));

  const foodById = new Map(foods.map(food => [food.id, food]));
  const summedPortions = Object.fromEntries(nutrientKeys.map(key => [key,
    Math.round(result.plan.flatMap(meal => meal.portions).reduce((sum, portion) =>
      sum + foodById.get(portion.foodId).per100g[key] * portion.grams / 100, 0) * 10) / 10]));
  assert.deepEqual(result.dailyTotals, summedPortions);
  assert.equal(result.grocery.length > 0, true);
});

test('MILP uses integer grams and can meet exact 70 g and 37 g nutrient-derived portions', async () => {
  const exactFoods = foods.map(food => ({
    ...food,
    per100g: { ...food.per100g, energyKcal: food.id === 'rice-steamed' ? 100 : 0 },
  }));
  const targets = Object.fromEntries(nutrientKeys.map(key => [key, { min: 0 }]));

  for (const grams of [70, 37]) {
    const result = await generatePlan({
      foods: exactFoods,
      catalog,
      targets,
      hardLimits: { energyKcal: { min: grams, max: grams } },
    });
    assert.equal(result.status, 'feasible');
    assert.equal(result.dailyTotals.energyKcal, grams);
    assert.equal(result.plan.flatMap(meal => meal.portions)
      .filter(portion => portion.foodId === 'rice-steamed')
      .reduce((sum, portion) => sum + portion.grams, 0), grams);
  }
});

test('planner keeps hard limits strict and returns no partial plan when they cannot be met', async () => {
  const result = await generatePlan({ foods, catalog, hardLimits: { sodiumMg: { max: 0 } } });
  assert.equal(result.status, 'infeasible');
  assert.equal(result.infeasibility.code, 'HARD_LIMITS_UNSATISFIABLE');
  assert.deepEqual(result.plan, []);
  assert.equal(result.planFeasible, false);
});

test('soft targets can be missed only with a warning', async () => {
  const allTargets = Object.fromEntries(nutrientKeys.map(key => [key, { min: 0 }]));
  const reached = await generatePlan({ foods, catalog, targets: allTargets });
  assert.equal(reached.status, 'feasible');
  assert.equal(reached.warnings.some(warning => warning.code === 'SOFT_TARGET_UNMET'), false);

  const unmet = await generatePlan({ foods, catalog, targets: { fiberG: { min: 5000, unit: 'g' } } });
  assert.equal(unmet.status, 'feasible');
  assert.ok(unmet.warnings.some(warning => warning.code === 'SOFT_TARGET_UNMET' && warning.nutrient === 'fiberG'));
  assert.ok(unmet.dailyTotals.fiberG < 5000);
});

test('planner strictly excludes declared allergens and fails closed for unsupported or missing evidence', async () => {
  const safe = await generatePlan({ foods, catalog, allergies: ['CÁ'] });
  assert.equal(safe.status, 'feasible');
  assert.ok(safe.constraintsApplied.excludedFoodIds.includes('tilapia'));
  assert.ok(safe.plan.every(meal => meal.portions.every(portion => portion.foodId !== 'tilapia')));

  const unsupported = await generatePlan({ foods, catalog, allergies: ['lupin'] });
  assert.equal(unsupported.status, 'unavailable');
  assert.equal(unsupported.unavailability.code, 'ALLERGEN_NOT_COVERED');
  assert.deepEqual(unsupported.plan, []);

  const unknownFoods = foods.map(food => food.id === 'rice-steamed'
    ? { ...food, allergenEvidence: { status: 'unknown', crossContactStatus: 'unknown', coveredAllergens: [], contains: [], mayContain: [], crossContactRisks: [] } }
    : food);
  const unknown = await generatePlan({ foods: unknownFoods, catalog, allergies: ['cá'] });
  assert.equal(unknown.constraintsApplied.excludedFoodIds.includes('rice-steamed'), true);
  assert.ok(unknown.plan.every(meal => meal.portions.every(portion => portion.foodId !== 'rice-steamed')));
});

test('may-contain and cross-contact evidence are hard exclusions', async () => {
  for (const riskField of ['mayContain', 'crossContactRisks']) {
    const riskFoods = foods.map(food => food.id === 'pumpkin'
      ? { ...food, allergenEvidence: { ...food.allergenEvidence, [riskField]: ['peanuts'] } }
      : food);
    const result = await generatePlan({ foods: riskFoods, catalog, allergies: ['peanuts'] });
    assert.equal(result.status, 'feasible');
    assert.ok(result.constraintsApplied.excludedFoodIds.includes('pumpkin'));
    assert.ok(result.plan.every(meal => meal.portions.every(portion => portion.foodId !== 'pumpkin')));
  }
});

test('budgets require registered per-food prices and remain hard constraints', async () => {
  const missingPrice = await generatePlan({ foods, catalog, budgetVnd: 120000 });
  assert.equal(missingPrice.status, 'unavailable');
  assert.equal(missingPrice.unavailability.code, 'PRICE_DATA_UNAVAILABLE');

  const testCatalog = { ...catalog, status: 'synthetic-fixture' };
  const priced = pricedFoods();
  const underBudget = await generatePlan({ foods: priced, catalog: testCatalog, budgetVnd: 1000 });
  assert.equal(underBudget.status, 'feasible');
  assert.ok(underBudget.estimatedCostVnd <= 1000);

  const tooLow = await generatePlan({ foods: priced, catalog: testCatalog, budgetVnd: 0 });
  assert.equal(tooLow.status, 'infeasible');
  assert.equal(tooLow.infeasibility.code, 'BUDGET_TOO_LOW');
  assert.ok(tooLow.infeasibility.details[0].minimumSourcedCostVnd > 0);
});

test('planner does not turn missing nutrients or source provenance into zero values', async () => {
  const incompleteFoods = foods.map(food => ({ ...food, per100g: { ...food.per100g, fiberG: undefined } }));
  const incomplete = await generatePlan({ foods: incompleteFoods, catalog });
  assert.equal(incomplete.status, 'unavailable');
  assert.equal(incomplete.unavailability.code, 'NUTRIENT_DATA_UNAVAILABLE');
  assert.deepEqual(incomplete.plan, []);

  const untraceableFoods = foods.map(food => ({ ...food, provenance: { groups: {} } }));
  const untraceable = await generatePlan({ foods: untraceableFoods, catalog });
  assert.equal(untraceable.status, 'unavailable');
  assert.equal(untraceable.unavailability.code, 'NUTRIENT_PROVENANCE_UNAVAILABLE');
  assert.deepEqual(untraceable.plan, []);
});

test('request validation rejects wrong types, unsupported units, incomplete ranges, and non-finite values', () => {
  const invalidRequests = [
    [{ budgetVnd: '1000' }, 'budgetVnd'],
    [{ budgetVnd: -1 }, 'budgetVnd'],
    [{ budgetVnd: Infinity }, 'budgetVnd'],
    [{ allergies: 'cá' }, 'allergies'],
    [{ excludedFoodIds: [3] }, 'excludedFoodIds[0]'],
    [{ preferences: 5 }, 'preferences'],
    [{ targets: { fiberG: {} } }, 'targets.fiberG'],
    [{ targets: { fiberG: { min: 1, unit: 'mg' } } }, 'targets.fiberG.unit'],
    [{ hardLimits: [] }, 'hardLimits'],
    [{ hardLimits: { sodiumMg: { max: NaN } } }, 'hardLimits.sodiumMg.max'],
    [{ extra: true }, 'extra'],
  ];
  for (const [input, expectedPath] of invalidRequests) {
    assert.throws(() => validateMealPlanRequest(input), error => {
      assert.equal(error.code, 'INVALID_MEAL_PLAN_REQUEST');
      assert.equal(error.issues[0].path, expectedPath);
      assert.ok(error.issues[0].code);
      return true;
    });
  }
  assert.throws(() => validateMealPlanRequest(undefined), error => error.issues[0].path === '$');
  assert.equal(validateMealPlanRequest({}).budgetVnd, undefined);
});

test('planner ranking still reflects simple versus varied preferences', () => {
  const simplePlan = [{ portions: [{ foodId: 'rice' }, { foodId: 'rice' }, { foodId: 'egg' }] }];
  const variedPlan = [{ portions: [{ foodId: 'rice' }, { foodId: 'egg' }, { foodId: 'cabbage' }] }];
  assert.ok(dietaryVarietyPenalty(simplePlan, 'simple') < dietaryVarietyPenalty(variedPlan, 'simple'));
  assert.ok(dietaryVarietyPenalty(variedPlan, 'varied') < dietaryVarietyPenalty(simplePlan, 'varied'));
  assert.equal(validateMealPlanRequest({ dietaryVariety: 'varied' }).dietaryVariety, 'varied');
  assert.throws(() => validateMealPlanRequest({ dietaryVariety: 'medical' }), error => error.issues[0].path === 'dietaryVariety');
  assert.equal(catalog.status, 'prototype');
  assert.ok(foods.every(food => food.source.id === 'synthetic-fixture'));
});
