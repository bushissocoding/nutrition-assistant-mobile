const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateMealPersonalization } = require('../../shared/domain/personalization.cjs');
const { classifyRecipeRoles } = require('../../shared/domain/meal-roles.cjs');
const { generatePlan, generatePlanWithRetainedMeals } = require('../src/services/meal-planner');
const { createSyntheticPlannerFixture } = require('./helpers/synthetic-planner-data');

const { foods, catalog } = createSyntheticPlannerFixture();

test('MILP planner builds three meals directly from foods without meal templates', async () => {
  const result = await generatePlan({ foods, catalog });

  assert.equal(result.status, 'feasible');
  assert.equal(result.plan.length, 3);
  assert.deepEqual(result.plan.map(meal => meal.slot), ['Bữa sáng', 'Bữa trưa', 'Bữa tối']);
  for (const meal of result.plan) {
    assert.equal(meal.name, meal.portions.map(portion => portion.food).join(' · '));
  }
  assert.equal(result.metadata.algorithmVersion, 'meal-planner-milp-v25');
  assert.equal(result.metadata.solver, 'HiGHS');
  assert.ok(result.plan.flatMap(meal => meal.portions).every(portion => Number.isInteger(portion.grams)));
  assert.ok(result.plan.flatMap(meal => meal.portions).some(portion => portion.grams !== 100));
});

test('relaxes a soft fish preference only when required to fill the day', async () => {
  const mealRoles = { staple: true, protein: true, vegetable: true, soup: false, completeMeal: true, dessert: false, snack: false };
  const preferenceFoods = [
    { ...foods[2], id: 'preference-tofu', name: 'Đậu phụ hấp', aliases: [], tags: [], mealRoles },
    { ...foods[5], id: 'preference-chicken', name: 'Thịt gà luộc', aliases: [], tags: [], mealRoles },
    { ...foods[6], id: 'preference-fish', name: 'Cá rô phi nướng', aliases: [], tags: [], mealRoles },
  ];
  const result = await generatePlan({ foods: preferenceFoods, catalog, avoidedIngredients: ['fish'] });

  assert.equal(result.status, 'feasible');
  assert.ok(result.plan.flatMap(meal => meal.portions).some(portion => portion.foodId === 'preference-fish'));
  assert.equal(result.metadata.softPreferencesRelaxed, true);
  assert.ok(result.warnings.some(warning => warning.code === 'SOFT_PREFERENCES_RELAXED'));
  assert.ok(result.warnings.some(warning => warning.code === 'AVOIDED_INGREDIENT_UNMET'));
});

test('never relaxes an allergy even when it prevents a complete meal plan', async () => {
  const mealRoles = { staple: true, protein: true, vegetable: true, soup: false, completeMeal: true, dessert: false, snack: false };
  const foodsWithOneAllergenDish = [
    { ...foods[2], id: 'allergy-tofu', name: 'Đậu phụ hấp', aliases: [], tags: [], mealRoles },
    { ...foods[5], id: 'allergy-chicken', name: 'Thịt gà luộc', aliases: [], tags: [], mealRoles },
    { ...foods[6], id: 'allergy-fish', name: 'Cá rô phi nướng', aliases: [], tags: [], mealRoles },
  ];
  const result = await generatePlan({
    foods: foodsWithOneAllergenDish,
    catalog,
    allergies: ['fish'],
    avoidedIngredients: ['fish'],
  });

  assert.notEqual(result.status, 'feasible');
  assert.deepEqual(result.plan, []);
  assert.deepEqual(result.constraintsApplied.allergies, ['fish']);
  assert.equal(result.warnings.some(warning => warning.code === 'SOFT_PREFERENCES_RELAXED'), false);
});

test('enables exactly one optional snack only when requested', async () => {
  const snackFood = {
    ...foods[3],
    id: 'snack-dessert',
    name: 'Synthetic fruit snack',
    mealRoles: { snack: true, staple: false, protein: false, vegetable: false, soup: false, completeMeal: false, dessert: true },
  };
  const foodsWithSnack = [...foods, snackFood];
  const result = await generatePlan({ foods: foodsWithSnack, catalog, includeSnack: true }, {
    solve: async options => {
      const snackIndex = options.foods.findIndex(food => food.id === 'snack-dessert');
      const coreIndexes = options.foods.map((food, index) => ({ food, index }))
        .filter(item => item.food.id !== 'snack-dessert')
        .slice(0, 3)
        .map(item => item.index);
      const selectedIndexes = [...coreIndexes, snackIndex];
      return { status: 'Optimal', result: { Columns: Object.fromEntries(selectedIndexes.map((foodIndex, mealIndex) => [
        `g_${foodIndex}_${mealIndex}`,
        { Primal: 100 },
      ])) } };
    },
  });

  assert.equal(result.status, 'feasible');
  assert.deepEqual(result.plan.map(meal => meal.slot), ['Bữa sáng', 'Bữa trưa', 'Bữa tối', 'Bữa phụ']);
  assert.equal(result.plan.at(-1).portions[0].foodId, 'snack-dessert');
  assert.deepEqual(result.plan.at(-1).portions[0].nutrients, {
    energyKcal: 133,
    proteinG: 26,
    carbohydrateG: 27,
    fatG: 28,
    fiberG: 29,
    sodiumMg: 19,
  });

  const withoutSnack = await generatePlan({ foods: foodsWithSnack, catalog }, {
    solve: async options => {
      const coreIndexes = options.foods.map((food, index) => ({ food, index }))
        .filter(item => item.food.id !== 'snack-dessert')
        .slice(0, 3)
        .map(item => item.index);
      return { status: 'Optimal', result: { Columns: Object.fromEntries(coreIndexes.map((foodIndex, mealIndex) => [
        `g_${foodIndex}_${mealIndex}`,
        { Primal: 100 },
      ])) } };
    },
  });
  assert.equal(withoutSnack.status, 'feasible');
  assert.deepEqual(withoutSnack.plan.map(meal => meal.slot), ['Bữa sáng', 'Bữa trưa', 'Bữa tối']);
});

test('does not repeat one dish under duplicate catalog IDs to fill multiple core meals', async () => {
  const template = foods[0];
  const duplicateNameFoods = ['rice-combo-copy-a', 'rice-combo-copy-b'].map(id => ({
    ...template,
    id,
    name: 'Cơm gà đủ món',
    aliases: [],
    mealRoles: {
      staple: true,
      protein: true,
      vegetable: true,
      soup: false,
      completeMeal: true,
      dessert: false,
      snack: false,
    },
  }));

  const result = await generatePlan({ foods: duplicateNameFoods, catalog });

  assert.equal(result.status, 'infeasible');
});

test('MILP planner preserves the selected meal and its saved gram portions', async () => {
  const fixedMeal = { slot: 'Bữa sáng', portions: [{ foodId: 'rice-steamed', grams: 320 }] };
  const result = await generatePlan({ foods, catalog, fixedMeals: [fixedMeal] });

  assert.equal(result.status, 'feasible');
  assert.deepEqual(result.plan[0].portions.map(({ foodId, grams }) => ({ foodId, grams })), fixedMeal.portions);
});

test('daily hard limits are checked after summing unrounded meal nutrients', async () => {
  const foodsWithFractionalFat = foods.slice(0, 3).map(food => ({
    ...food,
    per100g: { ...food.per100g, fatG: 0.06 },
  }));
  const result = await generatePlan({
    foods: foodsWithFractionalFat,
    catalog,
    hardLimits: { fatG: { max: 0.2, unit: 'g' } },
  }, {
    solve: async () => ({
      status: 'Optimal',
      result: { Columns: Object.fromEntries([0, 1, 2].map(mealIndex => [
        `g_${mealIndex}_${mealIndex}`,
        { Primal: 100 },
      ])) },
    }),
  });

  assert.equal(result.status, 'feasible');
  assert.equal(result.dailyTotals.fatG, 0.2);
  assert.deepEqual(result.plan.map(meal => meal.nutrients.fatG), [0.1, 0.1, 0.1]);
});

test('MILP replans the full day only when retained meals cannot meet hard limits', async () => {
  const result = await generatePlanWithRetainedMeals({
    foods,
    catalog,
    fixedMeals: [{ slot: 'Bữa sáng', portions: [{ foodId: 'chicken-breast', grams: 500 }] }],
    recentMealSignatures: [{ slot: 'Bữa sáng', foodIds: ['chicken-breast'] }],
    hardLimits: { energyKcal: { max: 700, unit: 'kcal' } },
  });

  assert.equal(result.status, 'feasible');
  assert.equal(result.metadata.replacementMode, 'full-day-fallback');
  assert.ok(result.plan.every(meal => meal.slot !== 'Bữa sáng' || !meal.portions.some(portion => portion.foodId === 'chicken-breast')));
});

test('MILP planner avoids previous meal signatures in their original meal slots', async () => {
  const first = await generatePlan({ foods, catalog });
  const recentMealSignatures = first.plan.map(meal => ({
    slot: meal.slot,
    foodIds: meal.portions.map(portion => portion.foodId),
  }));
  let model;
  const second = await generatePlan({ foods, catalog, recentMealSignatures }, {
    solve: async options => {
      model = options;
      const recentFoodIds = new Set(recentMealSignatures.flatMap(signature => signature.foodIds));
      const otherFoodIndexes = options.foods.map((food, index) => ({ food, index }))
        .filter(({ food }) => !recentFoodIds.has(food.id))
        .slice(0, 3)
        .map(({ index }) => index);
      return {
        status: 'Optimal',
        result: { Columns: Object.fromEntries(otherFoodIndexes.map((foodIndex, mealIndex) => [
          `g_${foodIndex}_${mealIndex}`,
          { Primal: 100 },
        ])) },
      };
    },
  });

  assert.equal(second.status, 'feasible');
  assert.deepEqual(model.request.recentMealSignatures, recentMealSignatures);
  assert.ok(model);
  for (const signature of recentMealSignatures) {
    const meal = second.plan.find(candidate => candidate.slot === signature.slot);
    const selectedIds = new Set(meal.portions.map(portion => portion.foodId));
    assert.equal(signature.foodIds.every(foodId => selectedIds.has(foodId)), false);
  }
});

test('MILP planner prevents a dish from repeating in a different meal slot within two days', async () => {
  const result = await generatePlan({
    foods,
    catalog,
    recentMealSignatures: [{ slot: 'Bữa sáng', foodIds: [foods[0].id] }],
  }, {
    solve: async options => {
      const repeatedFoodIndex = options.foods.findIndex(food => food.id === foods[0].id);
      const alternativeFoodIndex = options.foods.findIndex(food => food.id !== foods[0].id);
      return ({
        status: 'Optimal',
        result: { Columns: {
          [`g_${alternativeFoodIndex}_0`]: { Primal: 100 },
          [`g_${repeatedFoodIndex}_1`]: { Primal: 100 },
          [`g_${alternativeFoodIndex}_2`]: { Primal: 100 },
        } },
      });
    },
  });

  assert.notEqual(result.status, 'feasible');
});

test('MILP solver excludes a recent dish from every meal slot', async () => {
  const repeatedFoodId = foods[0].id;
  const result = await generatePlan({
    foods,
    catalog,
    recentMealSignatures: [{ slot: 'Bữa sáng', foodIds: [repeatedFoodId] }],
  });

  assert.equal(result.status, 'feasible');
  assert.ok(result.plan.every(meal => !meal.portions.some(portion => portion.foodId === repeatedFoodId)));
});

test('a recently served dish also blocks duplicate catalog records with the same name', async () => {
  const repeatedFood = foods[0];
  const duplicateRecord = { ...foods[1], id: 'duplicate-rice-record', name: repeatedFood.name, aliases: [] };
  const result = await generatePlan({
    foods: [...foods, duplicateRecord],
    catalog,
    recentMealSignatures: [{ slot: 'Bữa trưa', foodIds: [repeatedFood.id] }],
  });

  assert.equal(result.status, 'feasible');
  assert.ok(result.plan.flatMap(meal => meal.portions).every(portion => portion.food !== repeatedFood.name));
});

test('MILP planner prevents an identical full-day menu inside the two-week window', async () => {
  const previous = await generatePlan({ foods, catalog });
  const recentDaySignatures = [{ meals: previous.plan.map(meal => ({
    slot: meal.slot,
    foodIds: meal.portions.map(portion => portion.foodId),
  })) }];
  let model;
  const second = await generatePlan({ foods, catalog, recentDaySignatures }, {
    solve: async options => {
      model = options;
      const previousIds = new Set(recentDaySignatures[0].meals.flatMap(meal => meal.foodIds));
      const otherFoodIndexes = options.foods.map((food, index) => ({ food, index }))
        .filter(({ food }) => !previousIds.has(food.id))
        .slice(0, 3)
        .map(({ index }) => index);
      return {
        status: 'Optimal',
        result: { Columns: Object.fromEntries(otherFoodIndexes.map((foodIndex, mealIndex) => [
          `g_${foodIndex}_${mealIndex}`,
          { Primal: 100 },
        ])) },
      };
    },
  });

  assert.equal(second.status, 'feasible');
  assert.deepEqual(model.request.recentDaySignatures, recentDaySignatures);
  for (const signature of recentDaySignatures[0].meals) {
    const selectedIds = new Set(second.plan.find(meal => meal.slot === signature.slot).portions.map(portion => portion.foodId));
    assert.equal(signature.foodIds.every(foodId => selectedIds.has(foodId)), false);
  }
});

test('MILP planner keeps hard nutrient limits strict and returns no partial meal plan', async () => {
  const result = await generatePlan({ foods, catalog, hardLimits: { sodiumMg: { max: 0 } } });

  assert.equal(result.status, 'infeasible');
  assert.equal(result.infeasibility.code, 'HARD_LIMITS_UNSATISFIABLE');
  assert.deepEqual(result.plan, []);
});

test('MILP planner retries with a feasibility objective when target optimization times out', async () => {
  const calls = [];
  const solveMilp = async options => {
    calls.push(options);
    if (calls.length === 1) return { status: 'Time limit reached', result: { Columns: {} } };
    return {
      status: 'Optimal',
      result: { Columns: Object.fromEntries([0, 1, 2].map(mealIndex => [
        `g_${mealIndex}_${mealIndex}`,
        { Primal: 100 },
      ])) },
    };
  };

  const result = await generatePlan({ foods, catalog }, { solve: solveMilp });

  assert.equal(calls.length, 2);
  assert.equal(calls[1].objectiveMode, 'feasibility');
  assert.equal(result.status, 'feasible');
  assert.equal(result.metadata.optimizationMode, 'feasibility-fallback');
  assert.ok(result.warnings.some(warning => warning.code === 'TARGET_OPTIMIZATION_INCOMPLETE'));
  assert.deepEqual(result.plan.map(meal => meal.slot), ['Bữa sáng', 'Bữa trưa', 'Bữa tối']);
});

test('MILP planner accepts a timed-out incumbent only after rechecking complete meals and hard limits', async () => {
  let calls = 0;
  const solveMilp = async () => {
    calls += 1;
    return {
      status: 'Time limit reached',
      result: { Columns: Object.fromEntries([0, 1, 2].map(mealIndex => [
        `g_${mealIndex}_${mealIndex}`,
        { Primal: 100 },
      ])) },
    };
  };

  const result = await generatePlan({ foods, catalog }, { solve: solveMilp });

  assert.equal(calls, 1);
  assert.equal(result.status, 'feasible');
  assert.equal(result.metadata.optimizationMode, 'feasible-incumbent');
  assert.ok(result.plan.every(meal => meal.portions.length > 0));
  assert.ok(result.warnings.some(warning => warning.code === 'TARGET_OPTIMIZATION_INCOMPLETE'));
});

test('minimal subset soft relaxation drops only what is infeasible and keeps hard allergies strict', async () => {
  const mealRoles = { staple: true, protein: true, vegetable: true, soup: false, completeMeal: true, dessert: false, snack: false };
  const subsetFoods = [
    { ...foods[2], id: 'sub-tofu', name: 'Đậu phụ hấp', aliases: [], tags: [], mealRoles },
    { ...foods[5], id: 'sub-chicken', name: 'Thịt gà luộc', aliases: [], tags: [], mealRoles },
    { ...foods[6], id: 'sub-fish', name: 'Cá rô phi nướng', aliases: [], tags: [], mealRoles },
    { ...foods[1], id: 'sub-pork', name: 'Thịt lợn kho', aliases: [], tags: [], mealRoles },
  ];
  const result = await generatePlan({
    foods: subsetFoods,
    catalog,
    avoidedIngredients: ['pork', 'fish'],
  });

  assert.equal(result.status, 'feasible');
  assert.equal(result.metadata.softPreferencesRelaxed, true);
  const selectedIds = result.plan.flatMap(m => m.portions.map(p => p.foodId));
  // Minimal drop allows at most one relaxed preference (e.g., pork OR fish), never gratuitously relaxing both when one suffices.
  assert.equal(selectedIds.includes('sub-pork') && selectedIds.includes('sub-fish'), false);
  const relaxedWarning = result.warnings.find(w => w.code === 'SOFT_PREFERENCES_RELAXED');
  assert.ok(relaxedWarning);
});

test('negative free-text preferences do not trigger positive PREFERENCE_UNMET or false allergen blocks', async () => {
  const eggChickenCheck = evaluateMealPersonalization(
    { name: 'Trứng gà ngải cứu', aliases: ['Trứng gà', 'Ngải cứu'], tags: ['protein'] },
    { avoidedIngredients: ['chicken'], specialDiets: ['vegetarian'] },
  );
  assert.equal(eggChickenCheck.compatible, true);

  const eggVeganCheck = evaluateMealPersonalization(
    { name: 'Trứng gà ngải cứu', aliases: ['Trứng gà', 'Ngải cứu'], tags: ['protein'] },
    { specialDiets: ['vegan'] },
  );
  assert.equal(eggVeganCheck.compatible, false);

  const milkFalseCheck = evaluateMealPersonalization(
    { name: 'Vú sữa', aliases: ['Vú sữa'], tags: ['snack'] },
    { avoidedIngredients: ['milk'], specialDiets: ['dairy_free', 'vegan'] },
  );
  assert.equal(milkFalseCheck.compatible, true);

  const plumRoles = classifyRecipeRoles({ name: 'Mận cơm' });
  assert.equal(plumRoles.snack, true);
  assert.equal(plumRoles.staple, false);

  const mealRoles = { staple: true, protein: true, vegetable: true, soup: false, completeMeal: true, dessert: false, snack: false };
  const fishAvoidFoods = [
    { ...foods[1], id: 'neg-pork', name: 'Thịt lợn kho', aliases: [], tags: [], mealRoles },
    { ...foods[2], id: 'neg-tofu', name: 'Đậu phụ hấp', aliases: [], tags: [], mealRoles },
    { ...foods[5], id: 'neg-chicken', name: 'Thịt gà luộc', aliases: [], tags: [], mealRoles },
    { ...foods[6], id: 'neg-fish', name: 'Cá rô phi nướng', aliases: [], tags: [], mealRoles },
  ];
  const result = await generatePlan({ foods: fishAvoidFoods, catalog, preferences: 'tránh cá' });
  assert.equal(result.status, 'feasible');
  assert.equal(result.plan.flatMap(m => m.portions).some(p => p.foodId === 'neg-fish'), false);
  assert.equal(result.warnings.some(w => w.code === 'PREFERENCE_UNMET'), false);
});

test('excludedMealSignatures strictly removes plain steamed rice without staple cooldown exemption', async () => {
  const completeRole = { staple: true, protein: true, vegetable: true, soup: false, completeMeal: true, dessert: false, snack: false };
  const savoryPer100 = { energyKcal: 180, proteinG: 8, carbohydrateG: 20, fatG: 6, fiberG: 2, sodiumMg: 120 };
  const dishNames = [
    'Phở bò', 'Cơm rang thập cẩm', 'Cháo gà', 'Cơm sườn', 'Mỳ xào bò', 'Cơm nắm muối vừng',
    'Món hoàn chỉnh 1', 'Món hoàn chỉnh 2', 'Món hoàn chỉnh 3', 'Món hoàn chỉnh 4',
    'Món hoàn chỉnh 5', 'Món hoàn chỉnh 6', 'Món hoàn chỉnh 7', 'Món hoàn chỉnh 8',
    'Món hoàn chỉnh 9', 'Món hoàn chỉnh 10', 'Món hoàn chỉnh 11', 'Món hoàn chỉnh 12',
  ];
  const extraFoods = dishNames.map((name, index) => ({
    ...foods[0],
    id: `filler-${index}`,
    name,
    aliases: [],
    tags: [],
    per100g: savoryPer100,
    mealRoles: completeRole,
  }));
  const pool = [
    { ...foods[0], id: 'com-te', name: 'Cơm tẻ miệng bát', aliases: [], tags: [], mealRoles: { staple: true, protein: false, vegetable: false, soup: false, completeMeal: false, dessert: false, snack: false } },
    { ...foods[1], id: 'thit-kho', name: 'Thịt kho tàu', aliases: [], tags: [], mealRoles: { staple: false, protein: true, vegetable: false, soup: false, completeMeal: false, dessert: false, snack: false } },
    { ...foods[3], id: 'rau-muong', name: 'Rau muống xào', aliases: [], tags: [], mealRoles: { staple: false, protein: false, vegetable: true, soup: false, completeMeal: false, dessert: false, snack: false } },
    ...extraFoods,
  ];
  const result = await generatePlan({
    foods: pool,
    catalog,
    excludedMealSignatures: [{ slot: 'Bữa trưa', foodIds: ['com-te'] }],
  }, { mealEnergyDistribution: true });
  assert.equal(result.status, 'feasible');
  assert.equal(result.plan.flatMap(m => m.portions).some(p => p.foodId === 'com-te'), false);
});
