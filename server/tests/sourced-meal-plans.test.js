const test = require('node:test');
const assert = require('node:assert/strict');
const { createSourcedMealPlan, toPlannerFood } = require('../src/services/sourced-meal-plans');
const { loadDatabaseBrowser } = require('../src/services/database-browser');
const { isValidImageCrop } = require('../src/services/food-image-crop');
const { createSyntheticPlannerFixture } = require('./helpers/synthetic-planner-data');
const { evaluateMealPersonalization } = require('../../shared/domain/personalization.cjs');
const { classifyMealPolicy } = require('../../shared/domain/meal-roles.cjs');

const profile = { mode: 'healthy', allergies: [], red_flags: [], hard_limits: {}, updated_at: '2026-11-24T00:00:00.000Z' };

function createSyntheticPricedSnapshotPlanner() {
  const fixture = createSyntheticPlannerFixture();
  const priceSource = {
    id: 'project-price-estimates', name: 'Synthetic test price estimates', kind: 'internal', url: null,
  };
  const foods = fixture.foods.map((food, index) => {
    const id = `vietnam-nin:synthetic-${food.id}`;
    const priceRecordId = `synthetic-price-${index + 1}`;
    return {
      ...food,
      id,
      price: {
        valueVndPer100g: 2000, unit: 'VND', basis: '100g', status: 'estimated',
        version: 'synthetic-price-v1', estimateType: 'category-range-midpoint', budgetEligible: true,
        provenance: {
          sourceId: priceSource.id, sourceName: priceSource.name, sourceUrl: null,
          sourceRecordId: priceRecordId, edition: 'synthetic-price-v1', method: 'Synthetic test-only estimate.',
        },
      },
      priceReference: {
        id: priceRecordId, priceKind: 'category-estimate', budgetEligible: true,
        packageAmount: 100, packageBaseUnit: 'g', budgetPriceVnd: 2000,
        priceEstimateRangeVnd: { lowVnd: 1500, typicalVnd: 2000, highVnd: 2500 },
      },
    };
  });
  const catalog = {
    ...fixture.catalog,
    version: 'synthetic-priced-snapshot-v1',
    status: 'development-snapshot',
    sources: [...fixture.catalog.sources, priceSource],
  };
  const foodById = new Map(foods.map(food => [food.id, food]));
  return {
    foods,
    catalog,
    enrichMeal(meal) {
      const price = meal.portions.reduce((total, portion) => {
        const food = foodById.get(portion.foodId);
        return total + food.priceReference.budgetPriceVnd * portion.grams / 100;
      }, 0);
      return {
        ...meal,
        instructions: ['Synthetic test instructions.'],
        preparationTimeMinutes: 15,
        referencePriceSummary: {
          lowVnd: Math.round(price * 0.75), midpointVnd: Math.round(price), highVnd: Math.round(price * 1.25),
          unit: 'VND', budgetEligible: true, estimateType: 'category-range-midpoint',
        },
      };
    },
  };
}

test('maps approved source nutrients from a prepared yield basis to planner per-100-g coefficients', () => {
  const sourceValues = {
    energyKcal: { value: 198, unit: 'kcal' },
    proteinG: { value: 19, unit: 'g' },
    carbohydrateG: { value: 3, unit: 'g' },
    fatG: { value: 12.2, unit: 'g' },
    fiberG: { value: null, unit: 'g' },
    sodiumMg: { value: 605, unit: 'mg' },
  };
  const image = 'https://viendinhduong.vn/storage/app/uploads/public/test/canned-fish.webp';
  const sourceDetail = {
    id: 'vietnam-nin:synthetic-row',
    name: 'Synthetic canned fish',
    catalogVersion: 'catalog-v1',
    nutrition: {
      basis: { amount: 200, unit: 'g', kind: 'cooked-yield', ediblePortion: false },
      values: sourceValues,
    },
    source: { id: 'vietnam-nin', recordId: 'synthetic-row', edition: 'online-snapshot' },
    provenance: { groups: { nutrition: { sourceReference: image } } },
    review: { status: 'approved', reviewedBy: 'synthetic-reviewer', reviewedOn: '2026-01-02' },
  };

  const plannerFood = toPlannerFood({ category: 'synthetic', tags: [], preparation: {} }, sourceDetail);
  assert.equal(plannerFood.nutrition.basis.amount, 200);
  assert.equal(plannerFood.nutrition.values.energyKcal.value, 198);
  assert.equal(plannerFood.serving.amount, 100);
  assert.equal(plannerFood.per100g.energyKcal, 99);
  assert.equal(plannerFood.per100g.proteinG, 9.5);
  assert.equal(plannerFood.per100g.fiberG, null);
  assert.equal(plannerFood.review.status, 'approved');
  assert.deepEqual(toPlannerFood({ category: 'synthetic', aliases: ['Tôm'] }, sourceDetail).aliases, ['Tôm']);
  assert.equal(sourceDetail.nutrition.values.energyKcal.value, 198);

  assert.equal(toPlannerFood({ category: 'synthetic' }, {
    ...sourceDetail,
    review: { status: 'needs-source-verification' },
  }), null);
  assert.equal(toPlannerFood({ category: 'synthetic' }, {
    ...sourceDetail,
    nutrition: { ...sourceDetail.nutrition, basis: { amount: 200, unit: 'g', status: 'candidate', kind: 'cooked-yield' } },
  }), null);
  const rawInputPlannerFood = toPlannerFood({ category: 'synthetic' }, {
    ...sourceDetail,
    nutrition: { ...sourceDetail.nutrition, basis: { amount: 155, unit: 'g', status: 'verified', kind: 'source-listed-input-total' } },
  });
  assert.equal(rawInputPlannerFood.per100g.energyKcal, 127.742);

  const estimatedBasis = {
    amount: 200,
    unit: 'g',
    status: 'estimated',
    kind: 'estimated-prepared-mass',
    method: 'recipe-ingredient-mass-with-class-specific-water-v1',
    confidence: 'low',
    environmentScope: 'development-and-test-only',
  };
  const estimatedPlannerFood = toPlannerFood({ category: 'synthetic', tags: [], preparation: {} }, {
    ...sourceDetail,
    nutrition: { basis: estimatedBasis, values: sourceValues },
    review: { status: 'demo-estimate' },
  });
  assert.equal(estimatedPlannerFood.nutrition.basis.status, 'estimated');
  assert.equal(estimatedPlannerFood.per100g.energyKcal, 99);
  assert.equal(estimatedPlannerFood.review.status, 'demo-estimate');
  assert.equal(estimatedPlannerFood.provenance.groups.serving.method.includes('low-confidence'), true);
});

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

test('meal planning generates three core meals with optional snacks from estimated masses and preserves constraints', async () => {
  const browser = loadDatabaseBrowser();
  const estimatedSnapshot = browser.createMealPlanningContext();
  const estimatedPlan = await createSourcedMealPlan({
    foods: [], catalog: estimatedSnapshot.catalog, profile, snapshotPlanner: estimatedSnapshot,
    input: { contractVersion: 1, preferences: '' },
  });
  assert.equal(estimatedPlan.status, 'feasible');
  assert.equal(estimatedPlan.planFeasible, true);
  assert.equal(estimatedPlan.plan.filter(meal => ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].includes(meal.slot)).length, 3);
  assert.ok(estimatedPlan.plan.length <= 5);
  assert.equal(estimatedPlan.metadata.nutritionMassBasis, 'low-confidence-demo-estimate');
  assert.ok(estimatedPlan.warnings.some(warning => warning.code === 'MASS_BASIS_DEMO_ESTIMATE'));
  assert.ok(estimatedPlan.plan.every(meal => meal.portions.length > 0));
  assert.ok(estimatedPlan.plan.every(meal => meal.portions.every(portion => portion.provenance.reviewStatus === 'demo-estimate')));
  assert.ok(estimatedPlan.plan.every(meal => typeof meal.imageUrl === 'string' && meal.imageUrl.startsWith('https://viendinhduong.vn/storage/app/uploads/public/')));
  assert.ok(estimatedPlan.plan.every(meal => isValidImageCrop(meal.imageCrop)));
  assert.ok(estimatedPlan.plan.every(meal => meal.portions.every(portion => typeof portion.imageUrl === 'string' && isValidImageCrop(portion.imageCrop))));
  const estimatedPlanDishNames = estimatedPlan.plan.flatMap(meal => meal.portions.map(portion =>
    portion.food.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('vi').trim()));
  assert.equal(new Set(estimatedPlanDishNames).size, estimatedPlanDishNames.length, 'one dish must not appear in multiple slots on the same day');
  const mainMealSlots = new Set(['Bữa sáng', 'Bữa trưa', 'Bữa tối']);
  const estimatedFoodsById = new Map(estimatedSnapshot.foods.map(food => [food.id, food]));
  for (const meal of estimatedPlan.plan.filter(item => mainMealSlots.has(item.slot))) {
    assert.ok(meal.portions.every(portion => {
      const food = estimatedFoodsById.get(portion.foodId);
      return food?.mealRoles?.dessert !== true && food?.mealRoles?.snack !== true;
    }), 'desserts and fruit stay in optional snack slots');
    if (meal.mealRoles.completeMeal) {
      assert.equal(meal.portions.length, 1, 'a prepared single-dish meal is served by itself');
      const portion = meal.portions[0];
      const sourceMass = estimatedFoodsById.get(portion.foodId).nutrition.basis.amount;
      assert.equal(portion.portionMode, 'fixed');
      assert.equal(portion.grams, sourceMass, 'prepared restaurant mass remains unchanged');
    } else {
      assert.ok(meal.portions.length <= 3, 'home-style meals contain at most three dishes');
      assert.equal(meal.mealRoles.staple, true);
      assert.equal(meal.mealRoles.protein, true);
      if (meal.slot === 'Bữa sáng') assert.ok(meal.portions.length <= 2);
      else assert.ok(meal.mealRoles.vegetable || meal.mealRoles.soup);
      assert.ok(meal.portions.reduce((sum, portion) => sum + portion.grams, 0) <= 650);
      for (const portion of meal.portions) {
        const policy = classifyMealPolicy(estimatedFoodsById.get(portion.foodId));
        assert.ok(portion.grams >= policy.minGrams && portion.grams <= policy.maxGrams);
      }
    }
    if (meal.slot === 'Bữa sáng') {
      assert.equal(meal.mealRoles.protein, true, 'breakfast includes a protein source');
      if (meal.mealRoles.completeMeal) assert.equal(meal.portions.length, 1, 'a complete breakfast dish is served alone');
      else {
        assert.equal(meal.portions.length, 2, 'a simple breakfast combination has two dishes');
        assert.equal(meal.mealRoles.staple, true);
      }
    }
    if (/Cơm suất văn phòng/i.test(meal.name)) assert.equal(meal.slot, 'Bữa trưa');
  }

  const breakfastStaple = estimatedSnapshot.foods.find(food => food.name === 'Xôi ngô');
  const breakfastProtein = estimatedSnapshot.foods.find(food => food.name === 'Trứng gà ngải cứu');
  assert.ok(breakfastStaple);
  assert.ok(breakfastProtein);
  const breakfastCombo = await createSourcedMealPlan({
    foods: [],
    catalog: estimatedSnapshot.catalog,
    profile,
    snapshotPlanner: estimatedSnapshot,
    input: {
      contractVersion: 1,
      fixedMeals: [{
        slot: 'Bữa sáng',
        portions: [
          { foodId: breakfastStaple.id, grams: classifyMealPolicy(breakfastStaple).fixedGrams },
          { foodId: breakfastProtein.id, grams: 80 },
        ],
      }],
    },
  });
  assert.equal(breakfastCombo.status, 'feasible');
  const preparedBreakfast = breakfastCombo.plan.find(meal => meal.slot === 'Bữa sáng');
  assert.equal(preparedBreakfast.mealRoles.completeMeal, false, 'a protein-light prepared breakfast can pair with a protein source');
  assert.equal(preparedBreakfast.portions.length, 2);
  assert.equal(preparedBreakfast.mealRoles.staple, true);
  assert.equal(preparedBreakfast.mealRoles.protein, true);
  assert.equal(preparedBreakfast.portions.find(portion => portion.foodId === breakfastStaple.id).grams,
    breakfastStaple.nutrition.basis.amount, 'the prepared sticky-rice serving remains fixed');

  const snapshotPlanner = createSyntheticPricedSnapshotPlanner();

  const balanced = await createSourcedMealPlan({
    foods: [],
    catalog: { version: 'synthetic-pending-v1', status: 'pending', sources: [] },
    profile,
    snapshotPlanner,
    input: { contractVersion: 1, dietaryVariety: 'balanced', preferences: 'món Việt; dễ nấu' },
  });
  assert.equal(balanced.status, 'feasible');
  assert.equal(balanced.planFeasible, true);
  assert.equal(balanced.plan.filter(meal => ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].includes(meal.slot)).length, 3);
  assert.ok(balanced.plan.length <= 5);
  assert.ok(Number.isSafeInteger(balanced.estimatedCostVnd) && balanced.estimatedCostVnd > 0);
  assert.equal(balanced.metadata.catalogVersion, snapshotPlanner.catalog.version);
  assert.equal(balanced.metadata.environmentScope, 'development-and-test-only');
  assert.ok(balanced.plan.every(meal => meal.portions.every(portion => portion.foodId.startsWith('vietnam-nin:synthetic-'))));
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
    profile: { ...profile, allergies: ['cá'] },
    snapshotPlanner,
    input: { contractVersion: 1, preferences: '' },
  });
  assert.equal(withAllergy.status, 'feasible');
  assert.equal(withAllergy.planFeasible, true);
  assert.ok(withAllergy.plan.every(meal => meal.portions.every(portion =>
    !snapshotPlanner.foods.find(food => food.id === portion.foodId).allergens.includes('cá'))));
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

  const veganPlan = await createSourcedMealPlan({
    profile,
    snapshotPlanner,
    input: { contractVersion: 1, dietaryVariety: 'balanced', specialDiets: ['vegan'] },
  });
  assert.equal(veganPlan.status, 'feasible');
  assert.deepEqual(veganPlan.constraintsApplied.specialDiets, ['vegan']);
  assert.ok(veganPlan.plan.every(meal => evaluateMealPersonalization(meal, { specialDiets: ['vegan'] }).compatible));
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

test('generated daily meals avoid one slot dominating the menu energy estimate', async () => {
  const snapshot = loadDatabaseBrowser().createMealPlanningContext();
  const foodById = new Map(snapshot.foods.map(food => [food.id, food]));
  let recentMealSignatures = [];
  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    const result = await createSourcedMealPlan({
      foods: [], catalog: snapshot.catalog, snapshotPlanner: snapshot, profile,
      input: {
        contractVersion: 1,
        includeSnack: true,
        specialDiets: ['dairy_free'],
        avoidedIngredients: ['fish'],
        recentMealSignatures,
      },
    });

    assert.equal(result.status, 'feasible', `week day ${dayIndex + 1} should have a feasible plan`);
    const referenceEnergy = result.goals.energyKcal.min;
    for (const meal of result.plan) {
      const energy = meal.nutrients.energyKcal;
      if (['Bữa sáng', 'Bữa trưa', 'Bữa tối'].includes(meal.slot)) {
        assert.ok(energy >= referenceEnergy * 0.15, `day ${dayIndex + 1} ${meal.slot} should be a full meal (${energy} kcal)`);
        assert.ok(energy <= referenceEnergy * 0.45, `day ${dayIndex + 1} ${meal.slot} should not dominate the day (${energy} kcal)`);
      } else {
        assert.ok(energy <= referenceEnergy * 0.2, `day ${dayIndex + 1} snack should remain smaller than a main meal (${energy} kcal)`);
      }
      const mealFoods = meal.portions.map(portion => foodById.get(portion.foodId));
      if (['Bữa sáng', 'Bữa trưa', 'Bữa tối'].includes(meal.slot)
        && !mealFoods.some(food => food.mealRoles?.completeMeal === true)) {
        const stapleGrams = meal.portions.reduce((total, portion) =>
          total + (foodById.get(portion.foodId)?.mealRoles?.staple ? portion.grams : 0), 0);
        assert.ok(stapleGrams >= 80, `day ${dayIndex + 1} ${meal.slot} should have a substantial staple portion (${stapleGrams} g)`);
      }
    }
    const noodleMeals = result.plan.filter(meal => ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].includes(meal.slot)
      && meal.portions.some(portion => foodById.get(portion.foodId)?.mealRoles?.noodleBased));
    assert.ok(noodleMeals.length <= 1, `day ${dayIndex + 1} should serve at most one noodle-based main meal`);
    recentMealSignatures.push(...result.plan.map(meal => ({ slot: meal.slot, foodIds: meal.portions.map(portion => portion.foodId) })));
  }
});

test('keeps a no-snack week feasible and gives breakfast a protein source', async () => {
  const snapshotPlanner = loadDatabaseBrowser().createMealPlanningContext();
  const foodById = new Map(snapshotPlanner.foods.map(food => [food.id, food]));
  const savedDays = [];

  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    const recentMealSignatures = savedDays.slice(-2).flatMap(day => day.plan.map(meal => ({
      slot: meal.slot,
      foodIds: meal.portions.map(portion => portion.foodId),
    })));
    const recentDaySignatures = savedDays.map(day => ({
      meals: day.plan.filter(meal => ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].includes(meal.slot)).map(meal => ({
        slot: meal.slot,
        foodIds: meal.portions.map(portion => portion.foodId),
      })),
    }));
    const result = await createSourcedMealPlan({
      foods: [],
      catalog: snapshotPlanner.catalog,
      profile,
      snapshotPlanner,
      input: { contractVersion: 1, includeSnack: false, recentMealSignatures, recentDaySignatures },
    });

    assert.equal(result.status, 'feasible', `day ${dayIndex + 1} should remain feasible`);
    assert.deepEqual(result.plan.map(meal => meal.slot).sort(), ['Bữa sáng', 'Bữa tối', 'Bữa trưa'].sort());
    const breakfast = result.plan.find(meal => meal.slot === 'Bữa sáng');
    assert.equal(breakfast.mealRoles.protein, true, `day ${dayIndex + 1} breakfast should include protein`);
    assert.ok(breakfast.portions.some(portion => foodById.get(portion.foodId)?.mealRoles?.protein === true));
    assert.ok(!/nộm|gỏi/i.test(breakfast.name), `day ${dayIndex + 1} should not serve a salad as the breakfast main`);
    for (const meal of result.plan.filter(item => ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].includes(item.slot))) {
      assert.equal(meal.mealRoles.protein, true, `day ${dayIndex + 1} ${meal.slot} should include a protein source`);
      const completeMealCount = meal.portions.filter(portion => foodById.get(portion.foodId)?.mealRoles?.completeMeal === true
        && (meal.slot !== 'Bữa sáng' || foodById.get(portion.foodId)?.mealRoles?.protein === true
          || foodById.get(portion.foodId)?.mealRoles?.noodleBased === true)).length;
      if (completeMealCount) assert.equal(meal.portions.length, 1, `day ${dayIndex + 1} ${meal.slot} should not add a side dish to a complete bowl/plate`);
    }
    savedDays.push(result);
  }
});

test('keeps a budgeted single-day plan feasible when optional snacks are turned off', async () => {
  const snapshotPlanner = loadDatabaseBrowser().createMealPlanningContext();
  const result = await createSourcedMealPlan({
    foods: [], catalog: snapshotPlanner.catalog, profile, snapshotPlanner,
    input: { contractVersion: 1, includeSnack: false, budgetVnd: 161290 },
  });

  assert.equal(result.status, 'feasible');
  assert.deepEqual(result.plan.map(meal => meal.slot).sort(), ['Bữa sáng', 'Bữa tối', 'Bữa trưa'].sort());
  assert.ok(result.estimatedCostVnd <= 161290);
  assert.ok(result.plan.every(meal => meal.mealRoles.protein));
});

test('budgeted vegan plans exclude source-confirmed pork and shrimp recipes', async () => {
  const snapshotPlanner = loadDatabaseBrowser().createMealPlanningContext();
  const result = await createSourcedMealPlan({
    foods: [], catalog: snapshotPlanner.catalog, snapshotPlanner, profile,
    input: { contractVersion: 1, includeSnack: false, budgetVnd: 166667, specialDiets: ['vegan'] },
  });

  assert.equal(result.status, 'feasible');
  assert.equal(result.warnings.some(warning => warning.code === 'SPECIAL_DIET_UNMET'), false);
  assert.ok(result.plan.every(meal => evaluateMealPersonalization(meal, { specialDiets: ['vegan'] }).compatible));
  assert.ok(result.plan.every(meal => !/xôi lạp xưởng|bánh bột lọc/i.test(meal.name)));
});

test('low-budget vegan and vegetarian plans do not classify meat dishes as compatible', async () => {
  const snapshotPlanner = loadDatabaseBrowser().createMealPlanningContext();
  const scenarios = [
    { diet: 'vegan', budgetVnd: 100000, includeSnack: false },
    { diet: 'vegetarian', budgetVnd: 166667, includeSnack: true },
  ];

  for (const scenario of scenarios) {
    const result = await createSourcedMealPlan({
      foods: [], catalog: snapshotPlanner.catalog, snapshotPlanner, profile,
      input: { contractVersion: 1, includeSnack: scenario.includeSnack, budgetVnd: scenario.budgetVnd, specialDiets: [scenario.diet] },
    });
    if (scenario.diet === 'vegan' && result.status === 'infeasible') {
      assert.equal(result.infeasibility.code, 'BUDGET_TOO_LOW');
      assert.deepEqual(result.plan, []);
      assert.equal(result.warnings.some(warning => warning.code === 'SPECIAL_DIET_UNMET'), false);
      continue;
    }
    assert.equal(result.status, 'feasible', `${scenario.diet} plan should fit its budget`);
    assert.ok(result.estimatedCostVnd <= scenario.budgetVnd);
    assert.equal(result.warnings.some(warning => warning.code === 'SPECIAL_DIET_UNMET'), false);
    assert.ok(result.plan.every(meal => evaluateMealPersonalization(meal, { specialDiets: [scenario.diet] }).compatible));
    assert.ok(result.plan.every(meal => !/sốt vang|kẹp chả|chim câu|xôi bánh khúc|xôi lạp xưởng/i.test(meal.name)));
  }
});

test('vegetarian plans remain feasible without snacks at ordinary budgets', async () => {
  const snapshotPlanner = loadDatabaseBrowser().createMealPlanningContext();
  for (const budgetVnd of [166667, 258064]) {
    const result = await createSourcedMealPlan({
      foods: [], catalog: snapshotPlanner.catalog, snapshotPlanner, profile,
      input: { contractVersion: 1, includeSnack: false, budgetVnd, specialDiets: ['vegetarian'] },
    });
    assert.equal(result.status, 'feasible', `vegetarian plan should fit ${budgetVnd} VND/day`);
    assert.deepEqual(result.plan.map(meal => meal.slot).sort(), ['Bữa sáng', 'Bữa tối', 'Bữa trưa'].sort());
    assert.ok(result.plan.every(meal => evaluateMealPersonalization(meal, { specialDiets: ['vegetarian'] }).compatible));
    assert.ok(result.estimatedCostVnd <= budgetVnd);
  }
});

test('avoided fish may be relaxed with a warning but a fish allergy stays hard', async () => {
  const snapshotPlanner = loadDatabaseBrowser().createMealPlanningContext();
  const fishNoodle = snapshotPlanner.foods.find(food => food.name === 'Bún cá');
  assert.ok(fishNoodle);
  const fishServingGrams = classifyMealPolicy(fishNoodle).fixedGrams;
  const fixedDinner = [{ slot: 'Bữa tối', portions: [{ foodId: fishNoodle.id, grams: fishServingGrams }] }];

  const preferencePlan = await createSourcedMealPlan({
    foods: [], catalog: snapshotPlanner.catalog, snapshotPlanner, profile,
    input: { contractVersion: 1, fixedMeals: fixedDinner, avoidedIngredients: ['fish'] },
  });
  assert.equal(preferencePlan.status, 'feasible');
  assert.ok(preferencePlan.plan.find(meal => meal.slot === 'Bữa tối').name.includes('Bún cá'));
  assert.ok(preferencePlan.warnings.some(warning => warning.code === 'SOFT_PREFERENCES_RELAXED'));
  assert.ok(preferencePlan.warnings.some(warning => warning.code === 'AVOIDED_INGREDIENT_UNMET'));

  const allergyPlan = await createSourcedMealPlan({
    foods: [], catalog: snapshotPlanner.catalog, snapshotPlanner,
    profile: { ...profile, allergies: ['fish'] },
    input: { contractVersion: 1, fixedMeals: fixedDinner, avoidedIngredients: ['fish'] },
  });
  assert.equal(allergyPlan.status, 'feasible');
  assert.equal(allergyPlan.metadata.replacementMode, 'full-day-fallback');
  assert.ok(allergyPlan.plan.every(meal => meal.portions.every(portion => {
    const food = snapshotPlanner.foods.find(candidate => candidate.id === portion.foodId);
    return !food.allergens.includes('fish');
  })), 'the fallback still honors the hard fish allergy');
  assert.equal(allergyPlan.warnings.some(warning => warning.code === 'SOFT_PREFERENCES_RELAXED'), false);
});

test('hard pork allergy is not relaxed when vegetarian preference is applied', async () => {
  const snapshotPlanner = loadDatabaseBrowser().createMealPlanningContext();
  const foodById = new Map(snapshotPlanner.foods.map(food => [food.id, food]));
  const result = await createSourcedMealPlan({
    foods: [], catalog: snapshotPlanner.catalog, snapshotPlanner,
    profile: { ...profile, allergies: ['pork'] },
    input: { contractVersion: 1, includeSnack: false, budgetVnd: 166667, specialDiets: ['vegetarian'] },
  });

  assert.equal(result.status, 'feasible');
  assert.ok(result.plan.every(meal => meal.portions.every(portion => !foodById.get(portion.foodId).allergens.includes('pork'))));
  assert.ok(result.plan.every(meal => !/xôi bánh khúc|xôi lạp xưởng|xôi chả|kẹp chả/i.test(meal.name)));
});

test('a special diet remains a hard constraint when no compatible foods exist', async () => {
  const snapshotPlanner = loadDatabaseBrowser().createMealPlanningContext();
  const meatOnlySnapshot = {
    ...snapshotPlanner,
    foods: snapshotPlanner.foods.filter(food => !evaluateMealPersonalization({
      name: food.name,
      tags: food.tags,
      portions: [{ food: food.name, aliases: food.aliases || [], recipeIngredients: food.recipeIngredients || [] }],
    }, { specialDiets: ['vegan'] }).compatible),
  };
  const result = await createSourcedMealPlan({
    foods: [], catalog: snapshotPlanner.catalog, snapshotPlanner: meatOnlySnapshot, profile,
    input: { contractVersion: 1, includeSnack: false, specialDiets: ['vegan'] },
  });

  assert.equal(result.status, 'infeasible');
  assert.deepEqual(result.plan, []);
  assert.equal(result.infeasibility.code, 'SPECIAL_DIET_UNSATISFIABLE');
  assert.equal(result.warnings.some(warning => warning.code === 'SPECIAL_DIET_UNMET'), false);
});

test('recent composite meals block each dish individually during the two-day cooldown', async () => {
  const snapshotPlanner = createSyntheticPricedSnapshotPlanner();
  const recentlyServedIds = snapshotPlanner.foods.slice(0, 2).map(food => food.id);
  const result = await createSourcedMealPlan({
    foods: [],
    catalog: snapshotPlanner.catalog,
    profile,
    snapshotPlanner,
    input: {
      contractVersion: 1,
      preferences: '',
      recentMealSignatures: [{ slot: 'Bữa trưa', foodIds: recentlyServedIds }],
    },
  });

  assert.equal(result.status, 'feasible');
  assert.equal(result.plan.length, 3);
  assert.ok(result.plan.every(meal => meal.portions.every(portion => !recentlyServedIds.includes(portion.foodId))));
});
