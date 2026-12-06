const test = require('node:test');
const assert = require('node:assert/strict');
const {
  aggregateMealEntries,
  buildNutritionReport,
  createAccountMealEntry,
  createUserLabelFood,
  normalizeAccountMealEntryInput,
  updateAccountMealEntry,
} = require('../src/services/account-meal-entries');

const food = {
  id: 'synthetic-test-source:12345',
  recordId: '12345',
  name: 'Beans, cooked',
  basis: { amount: 100, unit: 'g' },
  nutrition: { values: {
    energyKcal: { value: 127, unit: 'kcal', status: 'reported' },
    proteinG: { value: 8.7, unit: 'g', status: 'reported' },
    carbohydrateG: { value: 22.8, unit: 'g', status: 'reported' },
    fatG: { value: 0.5, unit: 'g', status: 'reported' },
    fiberG: { value: null, unit: 'g', status: 'missing' },
    sodiumMg: { value: 2, unit: 'mg', status: 'reported' },
  } },
  source: { id: 'synthetic-test-source', label: 'Nguồn thử nghiệm', recordId: '12345', edition: '2025-04-01' },
  catalogVersion: 'synthetic-test-v1',
};

const input = {
  foodId: food.id,
  portion: { amount: 150, unit: 'g' },
  mealType: 'LUNCH',
  foodPriceVnd: 24000,
  mealSource: 'eat_out',
  consumedAt: '2026-11-24T12:15:00+07:00',
  timeZone: 'Asia/Saigon',
  notes: '  synthetic note  ',
};
const nutritionLabel = {
  name: 'Crispy Rice', ingredients: 'Rice flour, salt', netWeightG: 120, basisAmountG: 30,
  nutrients: { energyKcal: 100, proteinG: 2, carbohydrateG: 20, fatG: 1, fiberG: 1, sodiumMg: 150 },
};

test('account diary input validates and normalizes fields without accepting client snapshots', () => {
  const normalized = normalizeAccountMealEntryInput(input);
  assert.deepEqual(normalized, { ...input, consumedAt: '2026-11-24T05:15:00.000Z', notes: 'synthetic note' });
  assert.equal(normalizeAccountMealEntryInput({ ...input, foodPriceVnd: '24000' }).foodPriceVnd, 24000);
  assert.equal(normalizeAccountMealEntryInput({ ...input, foodPriceVnd: null }).foodPriceVnd, null);
  assert.equal(normalizeAccountMealEntryInput({ ...input, mealSource: 'home_cooked' }).mealSource, 'home_cooked');
  assert.throws(() => normalizeAccountMealEntryInput({ ...input, nutrients: { energyKcal: 1 } }), error => error.code === 'VALIDATION_ERROR');
  assert.throws(() => normalizeAccountMealEntryInput({ ...input, portion: { amount: 1, unit: 'cup' } }), error => error.code === 'VALIDATION_ERROR');
  assert.throws(() => normalizeAccountMealEntryInput({ ...input, timeZone: 'Not/AZone' }), error => error.code === 'VALIDATION_ERROR');
  assert.throws(() => normalizeAccountMealEntryInput({ ...input, consumedAt: '2026-11-24T23:30:00-08:00' }), error => error.code === 'VALIDATION_ERROR');
  for (const foodPriceVnd of [-1, 100000001, '24.50']) {
    assert.throws(() => normalizeAccountMealEntryInput({ ...input, foodPriceVnd }), error => error.code === 'VALIDATION_ERROR');
  }
  assert.throws(() => normalizeAccountMealEntryInput({ ...input, mealSource: 'restaurant' }), error => error.code === 'VALIDATION_ERROR');
});

test('rejects diary dates after today in the entry timezone', () => {
  const now = new Date('2026-11-24T05:15:00.000Z');
  const futureDate = { ...input, consumedAt: '2026-11-25T12:15:00+07:00' };
  const laterSameDay = { ...input, consumedAt: '2026-11-24T23:45:00+07:00' };

  assert.throws(() => normalizeAccountMealEntryInput(futureDate, now), error => error.code === 'VALIDATION_ERROR');
  assert.doesNotThrow(() => normalizeAccountMealEntryInput(laterSameDay, now));
});

test('account diary snapshots source attribution and computes portion nutrients on the server', () => {
  const item = createAccountMealEntry(normalizeAccountMealEntryInput(input), food, 'entry-1', new Date('2026-11-24T06:00:00Z'));
  assert.equal(item.foodName, 'Beans, cooked');
  assert.equal(item.foodId, 'synthetic-test-source:12345');
  assert.equal(item.nutrients.energyKcal, 190.5);
  assert.equal(item.nutrients.fiberG, null);
  assert.equal(item.source.recordId, '12345');
  assert.equal(item.catalogVersion, 'synthetic-test-v1');
  assert.equal(item.foodPriceVnd, 24000);
  assert.equal(item.mealSource, 'eat_out');
  assert.equal(item.createdAt, '2026-11-24T06:00:00.000Z');
});

test('user-confirmed label input is normalized, source-attributed, and calculated from its printed basis on the server', () => {
  const { foodId, ...entryFields } = input;
  const labelInput = normalizeAccountMealEntryInput({ ...entryFields, portion: { amount: 60, unit: 'g' }, nutritionLabel });
  const labelFood = createUserLabelFood(labelInput.nutritionLabel);
  const item = createAccountMealEntry(labelInput, labelFood, 'entry-label');

  assert.match(item.foodId, /^user-label:[a-f0-9]{64}$/);
  assert.equal(item.foodName, 'Crispy Rice');
  assert.equal(item.nutrients.energyKcal, 200);
  assert.equal(item.nutrients.proteinG, 4);
  assert.equal(item.nutrients.sodiumMg, 300);
  assert.equal(item.source.id, 'user-entered-label');
  assert.equal(item.foodSnapshot.ingredients, 'Rice flour, salt');
  assert.equal(item.foodSnapshot.netWeightG, 120);
  assert.equal(item.foodSnapshot.labelNutrition.basis.amount, 30);
  assert.equal(item.catalogVersion, 'user-entered-label-v1');
});

test('user-confirmed label input rejects invalid weights, unsupported nutrients, and client totals', () => {
  const { foodId, ...entryFields } = input;
  const candidate = { ...entryFields, nutritionLabel };
  assert.throws(() => normalizeAccountMealEntryInput({ ...candidate, nutritionLabel: { ...nutritionLabel, netWeightG: 5001 } }), error => error.code === 'VALIDATION_ERROR');
  assert.throws(() => normalizeAccountMealEntryInput({ ...candidate, nutritionLabel: { ...nutritionLabel, basisAmountG: 0 } }), error => error.code === 'VALIDATION_ERROR');
  assert.throws(() => normalizeAccountMealEntryInput({ ...candidate, nutritionLabel: { ...nutritionLabel, nutrients: { ...nutritionLabel.nutrients, addedSugarG: 5 } } }), error => error.code === 'VALIDATION_ERROR');
  assert.throws(() => normalizeAccountMealEntryInput({ ...candidate, nutritionLabel: { ...nutritionLabel, nutrients: { ...nutritionLabel.nutrients, energyKcal: null } } }), error => error.code === 'VALIDATION_ERROR');
  assert.throws(() => normalizeAccountMealEntryInput({ ...candidate, nutrients: { energyKcal: 999 } }), error => error.code === 'VALIDATION_ERROR');
  assert.throws(() => normalizeAccountMealEntryInput({
    ...candidate,
    nutritionLabel: {
      ...nutritionLabel,
      basisAmountG: 0.0104,
      nutrients: { energyKcal: 0.1039, proteinG: null, carbohydrateG: null, fatG: null, fiberG: null, sodiumMg: null },
    },
  }), error => error.code === 'VALIDATION_ERROR');
});

test('entry edits recalculate from the new server source record and ignore any supplied totals', () => {
  const original = createAccountMealEntry(normalizeAccountMealEntryInput(input), food, 'entry-1');
  const changed = { ...input, portion: { amount: 50, unit: 'g' }, notes: null };
  const updated = updateAccountMealEntry(original, normalizeAccountMealEntryInput(changed), { ...food, name: 'Beans, retested', catalogVersion: 'synthetic-test-source-live-v2' }, new Date('2026-11-25T00:00:00Z'));
  assert.equal(updated.foodName, 'Beans, retested');
  assert.equal(updated.nutrients.energyKcal, 63.5);
  assert.equal(updated.catalogVersion, 'synthetic-test-source-live-v2');
  assert.equal(updated.notes, null);
});

test('daily aggregates distinguish no entries from unknown nutrient totals', () => {
  assert.deepEqual(aggregateMealEntries([]), { hasEntries: false, totals: null });
  const item = createAccountMealEntry(normalizeAccountMealEntryInput(input), food, 'entry-1');
  const result = aggregateMealEntries([item]);
  assert.equal(result.hasEntries, true);
  assert.equal(result.totals.energyKcal, 190.5);
  assert.equal(result.totals.fiberG, null);
  const smallPortions = aggregateMealEntries(Array.from({ length: 3 }, () => ({ nutrients: { energyKcal: 0.06, proteinG: 0, carbohydrateG: 0, fatG: 0, fiberG: 0, sodiumMg: 0 } })));
  assert.equal(smallPortions.totals.energyKcal, 0.2, 'round after summing all unrounded entries');
});

test('nutrition report groups only requested local days and retains empty versus unknown states', () => {
  const first = createAccountMealEntry(normalizeAccountMealEntryInput(input), food, 'entry-1');
  const otherDay = createAccountMealEntry(normalizeAccountMealEntryInput({ ...input, consumedAt: '2026-11-23T20:00:00+07:00' }), food, 'entry-2');
  const report = buildNutritionReport({ entries: [first, otherDay], dates: ['2026-11-23', '2026-11-24'], timeZone: 'Asia/Saigon' });
  assert.equal(report.days[0].hasEntries, true);
  assert.equal(report.days[0].totals.fiberG, null);
  assert.equal(report.days[1].hasEntries, true);
  assert.equal(report.days[1].totals.energyKcal, 190.5);
  assert.deepEqual(report.sources.map(source => source.catalogVersion), ['synthetic-test-v1']);
  assert.deepEqual(report.days[1].spending, { totalVnd: 24000, eatOutVnd: 24000, homeCookedVnd: 0, pricedEntries: 1 });
});

test('monthly spending ignores diary rows without a recorded price or source', () => {
  const first = createAccountMealEntry(normalizeAccountMealEntryInput(input), food, 'entry-1');
  const homeCooked = createAccountMealEntry(normalizeAccountMealEntryInput({ ...input, foodPriceVnd: 12000, mealSource: 'home_cooked' }), food, 'entry-2');
  const unpriced = createAccountMealEntry(normalizeAccountMealEntryInput({ ...input, foodPriceVnd: null, mealSource: 'eat_out' }), food, 'entry-3');
  const { foodPriceVnd, mealSource, ...legacyInput } = input;
  const legacy = createAccountMealEntry(normalizeAccountMealEntryInput(legacyInput), food, 'entry-4');
  const report = buildNutritionReport({ entries: [first, homeCooked, unpriced, legacy], dates: ['2026-11-24'], timeZone: 'Asia/Saigon' });
  assert.deepEqual(report.days[0].spending, { totalVnd: 36000, eatOutVnd: 24000, homeCookedVnd: 12000, pricedEntries: 2 });
});
