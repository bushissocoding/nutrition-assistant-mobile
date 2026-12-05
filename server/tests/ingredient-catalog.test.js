const test = require('node:test');
const assert = require('node:assert/strict');
const { buildIngredientCatalog } = require('../src/services/ingredient-catalog');
const { classifyFoodMeasurement } = require('../../shared/domain/food-measurement.cjs');

function recipe(id, ingredients) {
  return { id, status: 'draft', ingredients };
}

test('deduplicates recipe ingredients and only allows conversions within their measured unit family', () => {
  const catalog = buildIngredientCatalog({
    records: [
      recipe('recipe-1', [
        { name: 'Gạo', amount: 100, unit: 'g' },
        { name: 'Nước dùng ninh gạo', amount: 200, unit: 'ml' },
      ]),
      recipe('recipe-2', [
        { name: '  gạo  ', amount: 80, unit: 'g' },
        { name: 'Nước dùng ninh gạo', amount: 100, unit: 'ml' },
      ]),
    ],
    recipeSnapshot: 'sha256:recipes-v1',
  });

  const rice = catalog.records.find(item => item.name === 'Gạo');
  const broth = catalog.records.find(item => item.name === 'Nước dùng ninh gạo');
  assert.ok(rice);
  assert.deepEqual(rice.measurement.allowedUnits, ['g', 'kg']);
  assert.equal(rice.measurement.defaultUnit, 'g');
  assert.deepEqual(rice.provenance.recipeIds, ['recipe-1', 'recipe-2']);
  assert.equal(rice.allergenEvidence.status, 'unknown');
  assert.deepEqual(rice.allergenEvidence.coveredAllergens, []);
  assert.ok(broth);
  assert.deepEqual(broth.measurement.allowedUnits, ['ml', 'l']);
  assert.equal(broth.measurement.defaultUnit, 'ml');
  assert.equal(broth.measurement.group, 'liquid_ingredient');
  assert.equal(catalog.counts.recipeOccurrences, 4);
  assert.equal(catalog.counts.uniqueIngredients, 2);
});

test('does not make an ingredient grocery-selectable when recipe drafts disagree on mass versus volume', () => {
  const catalog = buildIngredientCatalog({
    records: [
      recipe('recipe-1', [{ name: 'Nước cốt dừa', amount: 100, unit: 'ml' }]),
      recipe('recipe-2', [{ name: 'Nước cốt dừa', amount: 100, unit: 'g' }]),
    ],
    recipeSnapshot: 'sha256:recipes-v1',
  });

  const coconutMilk = catalog.records[0];
  assert.equal(coconutMilk.measurement.dimension, 'ambiguous');
  assert.deepEqual(coconutMilk.measurement.allowedUnits, []);
  assert.equal(coconutMilk.availableForGrocery, false);
});

test('retains combined and alternative source labels without making unsplittable amounts grocery-selectable', () => {
  const catalog = buildIngredientCatalog({
    records: [recipe('recipe-combined', [
      { name: 'Hành lá, tiêu xay', amount: 5, unit: 'g' },
      { name: 'Nước cốt dừa hoặc nước đường gừng nhẹ', amount: 30, unit: 'ml' },
      { name: 'Cà chua tươi (tùy chọn)', amount: 50, unit: 'g' },
    ])],
    recipeSnapshot: 'sha256:recipes-v1',
  });

  assert.equal(catalog.counts.recipeOccurrences, 3);
  assert.equal(catalog.counts.groceryAvailable, 0);
  assert.equal(catalog.counts.compositionReviewRequired, 3);
  for (const record of catalog.records) {
    assert.equal(record.availableForGrocery, false);
    assert.equal(record.requiresReview, true);
    assert.equal(record.allergenEvidence.status, 'unknown');
    assert.equal(record.recipeOccurrences.length, 1);
    assert.equal(record.recipeOccurrences[0].amount, record.name.startsWith('Nước cốt dừa') ? 30 : record.name.startsWith('Cà chua') ? 50 : 5);
    assert.deepEqual(record.provenance.recipeIds, ['recipe-combined']);
  }
});

test('classifies bare rice and grains as dry mass foods without synthesizing a recipe occurrence', () => {
  const measurement = classifyFoodMeasurement({ name: 'Gạo' });
  assert.equal(measurement.group, 'grain_dry');
  assert.ok(measurement.allowedUnits.includes('g'));
  assert.ok(measurement.allowedUnits.includes('kg'));
  assert.ok(!measurement.allowedUnits.includes('l'));

  const catalog = buildIngredientCatalog({ records: [], recipeSnapshot: 'sha256:empty-recipes-v1' });
  assert.equal(catalog.records.some(record => record.name === 'Gạo'), false);
});

test('rejects volume units for a dry-grain label while keeping rice broth volume-only', () => {
  const catalog = buildIngredientCatalog({
    records: [recipe('recipe-units', [
      { name: 'Gạo', amount: 1, unit: 'l' },
      { name: 'Nước dùng ninh gạo', amount: 100, unit: 'ml' },
    ])],
    recipeSnapshot: 'sha256:recipes-v1',
  });
  const rice = catalog.records.find(record => record.name === 'Gạo');
  const broth = catalog.records.find(record => record.name === 'Nước dùng ninh gạo');
  assert.equal(rice.availableForGrocery, false);
  assert.equal(rice.measurement.dimension, 'ambiguous');
  assert.equal(rice.reviewReason, 'dry-grain-volume-conflict');
  assert.deepEqual(broth.measurement.allowedUnits, ['ml', 'l']);
  assert.equal(broth.measurement.dimension, 'volume');
});
