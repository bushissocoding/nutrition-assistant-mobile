const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sumSourceIngredientMass,
  normalizeNutrientsToPer100g,
  normalizeNutrientsToPer100gForPortion,
  normalizeNutrientsToPer100gForDemo,
  calculateNutrientsForPortion,
  validateRecipeBasisEvidenceRecord,
} = require('../src/services/nutrition-basis');
const { calculateFood } = require('../src/services/nutrition');

function reviewedBasis(amount) {
  return {
    amount,
    unit: 'g',
    status: 'verified',
    kind: 'source-listed-input-total',
    sourceReference: 'https://example.test/food-card.webp',
    reviewer: 'synthetic-test-reviewer',
    reviewedOn: '2026-01-02',
  };
}

function preparedBasis(amount) {
  return {
    ...reviewedBasis(amount),
    kind: 'cooked-yield',
  };
}

function estimatedBasis(amount) {
  return {
    amount,
    unit: 'g',
    status: 'estimated',
    kind: 'estimated-prepared-mass',
    method: 'recipe-ingredient-mass-with-class-specific-water-v1',
    confidence: 'low',
    environmentScope: 'development-and-test-only',
  };
}

test('sums explicit mass units without conflating raw input mass and cooked yield', () => {
  const result = sumSourceIngredientMass([
    { name: 'synthetic pork', amount: 85, unit: 'g' },
    { name: 'synthetic rice', amount: 0.12, unit: 'kg' },
    { name: 'synthetic cucumber', amount: 40000, unit: 'mg' },
  ]);

  assert.deepEqual(result, {
    status: 'resolved',
    amount: 245,
    unit: 'g',
    kind: 'source-listed-input-total',
    ingredientCount: 3,
  });
});

test('leaves missing, optional, alternative, volume, count, and unsupported amounts unresolved', () => {
  const ambiguousLists = [
    [{ name: 'unknown amount', unit: 'g' }],
    [{ name: 'optional oil', amount: 8, unit: 'g', optional: true }],
    [{ name: 'one of several sauces', amount: 10, unit: 'g', alternatives: ['sauce A', 'sauce B'] }],
    [{ name: 'broth', amount: 300, unit: 'ml' }],
    [{ name: 'egg', amount: 1, unit: 'piece' }],
    [{ name: 'rice', amount: 0, unit: 'g' }],
  ];

  for (const ingredients of ambiguousLists) {
    assert.equal(sumSourceIngredientMass(ingredients).status, 'unresolved');
  }
});

test('does not normalize source nutrients while basis is missing or awaiting review', () => {
  const values = { energyKcal: 198, proteinG: 19, sodiumMg: null };

  assert.throws(() => normalizeNutrientsToPer100g(values, null), /verified nutrition basis/i);
  assert.throws(() => normalizeNutrientsToPer100g(values, { ...reviewedBasis(155), status: 'candidate' }), /verified nutrition basis/i);
  assert.deepEqual(values, { energyKcal: 198, proteinG: 19, sodiumMg: null });
});

test('normalizes derived values from an explicitly reviewed basis and preserves nulls', () => {
  const sourceValues = { energyKcal: 198, proteinG: 19, sodiumMg: null };
  const before = structuredClone(sourceValues);
  const normalized = normalizeNutrientsToPer100g(sourceValues, reviewedBasis(155));

  assert.deepEqual(normalized, { energyKcal: 127.742, proteinG: 12.258, sodiumMg: null });
  assert.deepEqual(sourceValues, before);
});

test('normalizes recipe nutrients from the listed ingredient input mass without changing source values', () => {
  const values = { energyKcal: 198, proteinG: 19, sodiumMg: null };
  const rawInputBasis = reviewedBasis(155);

  assert.deepEqual(normalizeNutrientsToPer100g(values, rawInputBasis), {
    energyKcal: 127.742, proteinG: 12.258, sodiumMg: null,
  });
  assert.throws(() => normalizeNutrientsToPer100gForPortion(values, rawInputBasis), /prepared yield or measured edible portion/i);
  assert.deepEqual(calculateNutrientsForPortion(values, rawInputBasis, 100), {
    energyKcal: 127.7, proteinG: 12.3, sodiumMg: null,
  });
  assert.deepEqual(calculateNutrientsForPortion(values, rawInputBasis, 320), {
    energyKcal: 408.8, proteinG: 39.2, sodiumMg: null,
  });
  assert.deepEqual(values, { energyKcal: 198, proteinG: 19, sodiumMg: null });
});

test('normalizes and scales source values from explicitly scoped estimated recipe mass without changing source data', () => {
  const values = { energyKcal: 84, proteinG: 6.2, sodiumMg: null };
  const before = structuredClone(values);
  const basis = estimatedBasis(431);

  assert.deepEqual(normalizeNutrientsToPer100gForDemo(values, basis), {
    energyKcal: 19.49, proteinG: 1.439, sodiumMg: null,
  });
  assert.deepEqual(calculateNutrientsForPortion(values, basis, 320), {
    energyKcal: 62.4, proteinG: 4.6, sodiumMg: null,
  });
  assert.deepEqual(values, before);
  assert.throws(() => normalizeNutrientsToPer100gForDemo(values, { ...basis, environmentScope: 'production' }), /scoped.*demo/i);
  assert.throws(() => normalizeNutrientsToPer100gForDemo(values, { ...basis, confidence: 'high' }), /scoped.*demo/i);
});

test('scales portion nutrients from the explicit basis amount and never substitutes a default 100 g basis', () => {
  const sourceValues = { energyKcal: 198, proteinG: 19, sodiumMg: null };
  const basis = preparedBasis(155);

  assert.deepEqual(calculateNutrientsForPortion(sourceValues, basis, 155), sourceValues);
  assert.deepEqual(calculateNutrientsForPortion(sourceValues, basis, 100), {
    energyKcal: 127.7,
    proteinG: 12.3,
    sodiumMg: null,
  });
  assert.throws(() => calculateNutrientsForPortion(sourceValues, null, 100), /verified nutrition basis/i);
  assert.throws(() => calculateNutrientsForPortion(sourceValues, basis, 0), /positive finite/i);
});

test('food nutrient calculations use the declared source basis and reject an unverified basis', () => {
  const food = {
    nutrition: {
      basis: { ...preparedBasis(155) },
      values: {
        energyKcal: { value: 198 },
        proteinG: { value: 19 },
      },
    },
  };

  assert.equal(calculateFood(food, 155).energyKcal, 198);
  assert.equal(calculateFood(food, 100).energyKcal, 127.7);
  assert.equal(calculateFood(food, 100).proteinG, 12.3);
  assert.throws(() => calculateFood({
    nutrition: { basis: { amount: 155, unit: 'g', status: 'candidate' }, values: food.nutrition.values },
  }, 100), /verified gram-based nutrition basis/i);
  assert.equal(calculateFood({
    nutrition: { basis: reviewedBasis(155), values: food.nutrition.values },
  }, 100).energyKcal, 127.7);
  assert.throws(() => calculateFood({ nutrition: { values: food.nutrition.values } }, 100), /verified gram-based nutrition basis/i);
});

test('rejects malformed verified basis evidence', () => {
  for (const basis of [
    { ...reviewedBasis(0) },
    { ...reviewedBasis(155), unit: 'ml' },
    { ...reviewedBasis(155), sourceReference: '' },
    { ...reviewedBasis(155), reviewer: '' },
    { ...reviewedBasis(155), reviewedOn: 'not-a-date' },
  ]) {
    assert.throws(() => normalizeNutrientsToPer100g({ energyKcal: 198 }, basis), /verified nutrition basis/i);
  }
});

test('sidecar validator keeps input mass and cooked yield separate and only accepts a reviewed matching basis', () => {
  const evidence = {
    sourceCode: 'SYN-1',
    sourceRecordId: 'synthetic-source-row',
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/test/recipe.webp',
    sourceImageSha256: 'a'.repeat(64),
    sourceNutrientComponentsSha256: 'b'.repeat(64),
    ingredients: [
      { name: 'synthetic grain', amount: 120, unit: 'g', sourceText: 'synthetic grain 120g' },
      { name: 'synthetic vegetable', amount: 30, unit: 'g', sourceText: 'synthetic vegetable 30g' },
    ],
    inputMassGrams: 150,
    cookedYieldGrams: 135,
    cookedYieldSourceText: 'synthetic cooked yield 135g',
    nutritionBasis: {
      ...reviewedBasis(135),
      kind: 'cooked-yield',
      sourceReference: 'https://viendinhduong.vn/storage/app/uploads/public/test/recipe.webp',
    },
    reviewStatus: 'verified',
  };

  const result = validateRecipeBasisEvidenceRecord(evidence);
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.inputMass.amount, 150);
  assert.notEqual(result.inputMass.amount, evidence.cookedYieldGrams);

  const inconsistent = structuredClone(evidence);
  inconsistent.inputMassGrams = 151;
  assert.equal(validateRecipeBasisEvidenceRecord(inconsistent).valid, false);
  const guessed = structuredClone(evidence);
  guessed.nutritionBasis.amount = 150;
  assert.equal(validateRecipeBasisEvidenceRecord(guessed).valid, false);
  const unreviewed = structuredClone(evidence);
  unreviewed.reviewStatus = 'needs-review';
  assert.equal(validateRecipeBasisEvidenceRecord(unreviewed).valid, false);
});

test('sidecar validator accepts a missing-image status without inventing ingredients or basis', () => {
  const result = validateRecipeBasisEvidenceRecord({
    sourceCode: 'SYN-2',
    sourceRecordId: 'synthetic-missing-image',
    sourceImageUrl: null,
    sourceImageSha256: null,
    sourceNutrientComponentsSha256: 'c'.repeat(64),
    ingredients: [],
    inputMassGrams: null,
    cookedYieldGrams: null,
    nutritionBasis: null,
    reviewStatus: 'missing-source-detail',
  });

  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.inputMass, null);
});
