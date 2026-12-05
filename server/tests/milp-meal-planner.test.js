const test = require('node:test');
const assert = require('node:assert/strict');
const { generatePlan } = require('../src/services/meal-planner');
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
  assert.equal(result.metadata.algorithmVersion, 'meal-planner-milp-v1');
  assert.equal(result.metadata.solver, 'HiGHS');
  assert.ok(result.plan.flatMap(meal => meal.portions).every(portion => Number.isInteger(portion.grams)));
  assert.ok(result.plan.flatMap(meal => meal.portions).some(portion => portion.grams !== 100));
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
      result: { Columns: {
        'g_0_0': { Primal: 100 },
        'g_0_1': { Primal: 100 },
        'g_0_2': { Primal: 100 },
      } },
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
      result: { Columns: {
        'g_0_0': { Primal: 100 },
        'g_0_1': { Primal: 100 },
        'g_0_2': { Primal: 100 },
      } },
    };
  };

  const result = await generatePlan({ foods, catalog }, { solve: solveMilp });

  assert.equal(calls, 1);
  assert.equal(result.status, 'feasible');
  assert.equal(result.metadata.optimizationMode, 'feasible-incumbent');
  assert.ok(result.plan.every(meal => meal.portions.length > 0));
  assert.ok(result.warnings.some(warning => warning.code === 'TARGET_OPTIMIZATION_INCOMPLETE'));
});
