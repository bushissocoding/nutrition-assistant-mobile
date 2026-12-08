const test = require('node:test');
const assert = require('node:assert/strict');
const { generatePlan, generatePlanWithRetainedMeals } = require('../src/services/meal-planner');
const { createSyntheticPlannerFixture } = require('./helpers/synthetic-planner-data');
const { classifyRecipeRoles } = require('../../shared/domain/meal-roles.cjs');

const fixture = createSyntheticPlannerFixture();
function dish(id, name, grams, ingredients = []) {
  return { ...fixture.foods[0], id, name, mealRoles: classifyRecipeRoles({ name, ingredients }),
    nutrition: { ...fixture.foods[0].nutrition, basis: { amount: grams, unit: 'g', kind: 'estimated-prepared-mass' } } };
}
const foods = [dish('pho', 'Phở bò', 638), dish('rice', 'Cơm sườn', 415),
  dish('office', 'Cơm suất văn phòng', 688), dish('noodles', 'Bún riêu cua, ốc đậu', 638),
  dish('greens', 'Rau cải chíp xào nấm', 100), dish('soup', 'Canh bầu nấu tôm', 478)];
const catalog = fixture.catalog;

test('keeps restaurant meals alone, in allowed slots, at their original mass even above 500 g', async () => {
  const result = await generatePlan({ foods: foods.slice(0, 3), catalog, targets: { energyKcal: { max: 1 } } });
  assert.equal(result.status, 'feasible');
  assert.equal(result.plan.find(meal => meal.slot === 'Bữa trưa').portions[0].foodId, 'office');
  for (const meal of result.plan) {
    assert.equal(meal.portions.length, 1);
    const portion = meal.portions[0];
    assert.equal(portion.grams, foods.find(food => food.id === portion.foodId).nutrition.basis.amount);
  }
  assert.ok(result.warnings.some(warning => warning.code === 'SOFT_TARGET_UNMET'));
});

test('never falls back to soup-only or vegetable-only main meals', async () => {
  const result = await generatePlan({ foods: foods.slice(3), catalog });
  assert.equal(result.status, 'infeasible');
  assert.deepEqual(result.plan, []);
});

for (const [label, fixedMeal] of [
  ['noodles with a side', { slot: 'Bữa tối', portions: [{ foodId: 'noodles', grams: 638 }, { foodId: 'greens', grams: 100 }] }],
  ['office lunch at breakfast', { slot: 'Bữa sáng', portions: [{ foodId: 'office', grams: 688 }] }],
  ['scaled pork rice', { slot: 'Bữa tối', portions: [{ foodId: 'rice', grams: 200 }] }],
]) {
  test(`rejects retained ${label} and can regenerate a valid full day`, async () => {
    const result = await generatePlan({ foods, catalog, fixedMeals: [fixedMeal] });
    assert.equal(result.status, 'infeasible');
    const replacement = await generatePlanWithRetainedMeals({ foods, catalog, fixedMeals: [fixedMeal] });
    assert.equal(replacement.status, 'feasible');
    assert.equal(replacement.metadata.replacementMode, 'full-day-fallback');
  });
}

test('does not shrink restaurant portions to satisfy a hard limit', async () => {
  const result = await generatePlan({ foods: foods.slice(0, 3), catalog, hardLimits: { energyKcal: { max: 1000 } } });
  assert.equal(result.status, 'infeasible');
});

test('post-solver validation also rejects a scaled restaurant portion', async () => {
  const result = await generatePlan({ foods: foods.slice(0, 3), catalog }, {
    solve: async options => ({ status: 'Optimal', result: { Columns: Object.fromEntries(
      ['pho', 'office', 'rice'].map((id, slot) => [`g_${options.foods.findIndex(food => food.id === id)}_${slot}`, { Primal: 100 }]),
    ) } }),
  });
  assert.notEqual(result.status, 'feasible');
});

test('retains an original large serving when replacing the other meals', async () => {
  const fixedMeals = [{ slot: 'Bữa sáng', portions: [{ foodId: 'pho', grams: 638 }] }];
  const result = await generatePlanWithRetainedMeals({ foods, catalog, fixedMeals });
  assert.equal(result.status, 'feasible');
  assert.equal(result.metadata.replacementMode, 'retained-meals');
  assert.deepEqual(result.plan[0].portions.map(({ foodId, grams }) => ({ foodId, grams })), fixedMeals[0].portions);
});

test('requires a prepared serving mass instead of using a per-100-g basis for restaurant dishes', async () => {
  const missingServingFoods = foods.slice(0, 3).map(food => ({ ...food, nutrition: {
    ...food.nutrition, basis: { amount: 100, unit: 'g' },
  } }));
  const result = await generatePlan({ foods: missingServingFoods, catalog });
  assert.notEqual(result.status, 'feasible');
  assert.deepEqual(result.plan, []);
});

test('allows scalable home meals with a staple, protein and side', async () => {
  const homeFoods = [dish('plain-rice', 'Cơm trắng', 100), dish('chicken', 'Thịt gà luộc', 100), foods[4]];
  const fixedMeals = [{ slot: 'Bữa trưa', portions: [
    { foodId: 'plain-rice', grams: 200 }, { foodId: 'chicken', grams: 150 }, { foodId: 'greens', grams: 100 },
  ] }];
  const result = await generatePlan({ foods: [...foods.slice(0, 2), ...homeFoods], catalog, fixedMeals });
  assert.equal(result.status, 'feasible');
  assert.equal(result.plan[1].rolePattern, 'staple-protein-side');
  assert.equal(result.plan[1].portions.length, 3);
});

for (const status of ['Optimal', 'Time limit reached']) {
  for (const violation of ['mixed-bowl', 'wrong-slot', 'soup-only']) {
    test(`validates ${violation} in a ${status} solver result`, async () => {
      const selections = violation === 'mixed-bowl'
        ? [[['pho', 638]], [['office', 688]], [['noodles', 638], ['greens', 100]]]
        : violation === 'wrong-slot'
          ? [[['office', 688]], [['pho', 638]], [['rice', 415]]]
          : [[['pho', 638]], [['soup', 478]], [['rice', 415]]];
      const result = await generatePlan({ foods, catalog }, { solve: async options => ({ status, result: {
        Columns: Object.fromEntries(selections.flatMap((items, slot) => items.map(([id, grams]) => [
          `g_${options.foods.findIndex(food => food.id === id)}_${slot}`, { Primal: grams },
        ]))),
      } }) });
      assert.notEqual(result.status, 'feasible');
      assert.deepEqual(result.plan, []);
    });
  }
}
