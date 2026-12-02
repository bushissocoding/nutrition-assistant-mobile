const test = require('node:test');
const assert = require('node:assert/strict');
const {
  combineSavedPlanPortions,
  normalizeGroceryAmount,
  normalizePantryMutation,
  normalizePantryItemPatch,
  normalizeShoppingItemPatch,
  validateFoodMeasurementUnit,
} = require('../src/services/account-grocery');
const { classifyFoodMeasurement } = require('../src/services/food-measurement');

test('grocery quantity accepts only bounded supported units', () => {
  assert.deepEqual(normalizeGroceryAmount({ amount: 1.25, unit: 'kg' }), { amount: 1.25, unit: 'kg' });
  for (const value of [{ amount: 0, unit: 'g' }, { amount: 1e7, unit: 'g' }, { amount: 1, unit: 'cup' }, { amount: '2', unit: 'g' }]) {
    assert.throws(() => normalizeGroceryAmount(value), error => error.code === 'VALIDATION_ERROR');
  }
});

test('plan ingredients combine repeated nguồn thử nghiệm food IDs from server snapshot only', () => {
  const result = combineSavedPlanPortions({
    status: 'feasible', plan: [
      { portions: [{ foodId: 'synthetic-test-source:12345', food: 'Rice', grams: 100, provenance: { sourceId: 'synthetic-test-source', sourceRecordId: '12345', edition: '2025-04-01', catalogVersion: 'synthetic-test-v1' } }] },
      { portions: [{ foodId: 'synthetic-test-source:12345', food: 'Rice', grams: 50, provenance: { sourceId: 'synthetic-test-source', sourceRecordId: '12345', edition: '2025-04-01', catalogVersion: 'synthetic-test-v1' } }] },
    ],
  });
  assert.equal(result.length, 1);
  assert.deepEqual(result[0], {
    foodId: 'synthetic-test-source:12345', name: 'Rice', amount: 150, unit: 'g',
    source: { id: 'synthetic-test-source', recordId: '12345', edition: '2025-04-01' },
    catalogVersion: 'synthetic-test-v1',
  });
  assert.throws(() => combineSavedPlanPortions({ status: 'unavailable', plan: [] }), error => error.code === 'PLAN_NOT_FEASIBLE');
  assert.throws(() => combineSavedPlanPortions({ status: 'feasible', plan: [{ portions: [{ foodId: 'fake', food: 'x', grams: 2 }] }] }), error => error.code === 'PLAN_INVALID');
});

test('pantry create and update reject owner/source tampering, customName, and unsupported fields', () => {
  assert.deepEqual(normalizePantryMutation({ foodId: 'synthetic-test-source:12345', amount: 300, unit: 'g' }), { foodId: 'synthetic-test-source:12345', amount: 300, unit: 'g' });
  assert.throws(() => normalizePantryMutation({ foodId: 'synthetic-test-source:12345', amount: 300, unit: 'g', userId: 'other' }), error => error.code === 'VALIDATION_ERROR');
  assert.throws(() => normalizePantryMutation({ name: 'Custom', amount: 1, unit: 'piece' }), error => error.code === 'VALIDATION_ERROR');
  assert.throws(() => normalizePantryMutation({ customName: 'Rau muống', amount: 2, unit: 'bunch' }), error => error.code === 'VALIDATION_ERROR');
  assert.deepEqual(normalizeShoppingItemPatch({ amount: 2, unit: 'g', purchased: true }), { amount: 2, unit: 'g', purchased: true });
  assert.throws(() => normalizeShoppingItemPatch({ source: { id: 'fake' } }), error => error.code === 'VALIDATION_ERROR');
  assert.deepEqual(normalizePantryItemPatch({ amount: 4, unit: 'piece' }), { amount: 4, unit: 'piece' });
});

test('food measurement metadata enforces appropriate units per food type', () => {
  const greens = { name: 'Rau muống', measurement: classifyFoodMeasurement({ name: 'Rau muống' }) };
  assert.equal(greens.measurement.defaultUnit, 'bunch');
  assert.deepEqual(greens.measurement.allowedUnits, ['bunch', 'g', 'kg', 'pack']);
  assert.doesNotThrow(() => validateFoodMeasurementUnit(greens, 'bunch'));
  assert.doesNotThrow(() => validateFoodMeasurementUnit(greens, 'g'));
  assert.throws(() => validateFoodMeasurementUnit(greens, 'ml'), error => error.code === 'INVALID_MEASUREMENT_UNIT');

  const drink = { name: 'Nước ép cam (size l)', measurement: classifyFoodMeasurement({ name: 'Nước ép cam (size l)' }) };
  assert.equal(drink.measurement.defaultUnit, 'ml');
  assert.deepEqual(drink.measurement.allowedUnits, ['ml', 'l', 'pack']);
  assert.doesNotThrow(() => validateFoodMeasurementUnit(drink, 'ml'));
  assert.throws(() => validateFoodMeasurementUnit(drink, 'bunch'), error => error.code === 'INVALID_MEASUREMENT_UNIT');
});
