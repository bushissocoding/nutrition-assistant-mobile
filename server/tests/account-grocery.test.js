const test = require('node:test');
const assert = require('node:assert/strict');
const {
  combineSavedPlanPortions,
  mergeQuantities,
  normalizeGroceryAmount,
  normalizeMarkAllPatch,
  normalizePantryMutation,
  normalizePantryItemPatch,
  normalizeShoppingBatchInput,
  normalizeShoppingItemPatch,
  normalizeSyncPurchasedInput,
  validateFoodMeasurementUnit,
} = require('../src/services/account-grocery');
const { classifyFoodMeasurement, subtractQuantities } = require('../../shared/domain/food-measurement.cjs');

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

test('mergeQuantities and subtractQuantities handle metric pairs safely and flag incompatible units', () => {
  assert.deepEqual(mergeQuantities(500, 'g', 1, 'kg'), { compatible: true, amount: 1.5, unit: 'kg' });
  assert.deepEqual(mergeQuantities(1, 'l', 250, 'ml'), { compatible: true, amount: 1.25, unit: 'l' });
  assert.deepEqual(mergeQuantities(2, 'bunch', 500, 'g'), { compatible: false, amount: 500, unit: 'g' });

  assert.deepEqual(subtractQuantities(500, 'g', 0.2, 'kg'), {
    compatible: true,
    availableInNeededUnit: 200,
    remainingAmount: 300,
    unit: 'g',
    covered: false,
  });
  assert.deepEqual(subtractQuantities(2, 'bunch', 3, 'bunch'), {
    compatible: true,
    availableInNeededUnit: 3,
    remainingAmount: 0,
    unit: 'bunch',
    covered: true,
  });
  assert.deepEqual(subtractQuantities(1, 'bunch', 200, 'g'), { compatible: false });
});

test('batch shopping, mark-all, and sync-purchased normalizers validate strict shapes and deduplicate compatible items', () => {
  const batch = normalizeShoppingBatchInput({
    items: [
      { foodId: 'vietnam-nin:RICE-1', amount: 500, unit: 'g' },
      { foodId: 'vietnam-nin:RICE-1', amount: 1, unit: 'kg' },
    ],
  });
  assert.equal(batch.mergeExisting, true);
  assert.equal(batch.replaceIncompatible, false);
  assert.deepEqual(batch.items, [{ foodId: 'vietnam-nin:RICE-1', amount: 1.5, unit: 'kg' }]);

  assert.throws(() => normalizeShoppingBatchInput({
    items: [
      { foodId: 'vietnam-nin:VEG-1', amount: 1, unit: 'bunch' },
      { foodId: 'vietnam-nin:VEG-1', amount: 200, unit: 'g' },
    ],
  }), error => error.code === 'INCOMPATIBLE_MEASUREMENT_UNIT');

  assert.throws(() => normalizeShoppingBatchInput({ items: [] }), error => error.code === 'VALIDATION_ERROR');
  assert.throws(() => normalizeShoppingBatchInput({
    items: [
      { customName: 'Hành lá', amount: 50, unit: 'g' },
      { customName: 'Ngò rí', amount: 30, unit: 'g' },
    ],
  }), error => error.code === 'VALIDATION_ERROR');
  assert.throws(() => normalizePantryMutation({ customName: 'Hành lá', amount: 50, unit: 'g' }, { allowCustom: false }), error => error.code === 'VALIDATION_ERROR');
  assert.deepEqual(normalizeMarkAllPatch({ purchased: true }), { purchased: true });
  assert.throws(() => normalizeMarkAllPatch({ purchased: 'yes' }), error => error.code === 'VALIDATION_ERROR');
  assert.deepEqual(normalizeSyncPurchasedInput(undefined), { overwriteIncompatible: false });
  assert.deepEqual(normalizeSyncPurchasedInput({ overwriteIncompatible: true }), { overwriteIncompatible: true });
  assert.throws(() => normalizeSyncPurchasedInput({ extra: 1 }), error => error.code === 'VALIDATION_ERROR');
});
