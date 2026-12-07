const test = require('node:test');
const assert = require('node:assert/strict');
const { buildIngredientCatalog } = require('../src/services/ingredient-catalog');
const { classifyFoodMeasurement } = require('../../shared/domain/food-measurement.cjs');

function recipe(id, ingredients, ingredientReviewStatus = 'verified') {
  return { id, status: 'draft', ingredientReviewStatus, ingredients };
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

test('keeps unresolved draft ingredients out while exposing user-directed demo estimates with their review status', () => {
  const catalog = buildIngredientCatalog({
    records: [
      recipe('recipe-generated-draft', [{ name: 'Unreviewed spice', amount: 10, unit: 'g' }], 'needs-manual-review'),
      recipe('recipe-demo-estimate', [{ name: 'Estimated demo rice', amount: 90, unit: 'g' }], 'generated-demo-estimate'),
      recipe('recipe-source-reviewed', [{ name: 'Reviewed rice', amount: 100, unit: 'g' }]),
    ],
    recipeSnapshot: 'sha256:review-gated-recipes-v1',
  });

  assert.equal(catalog.counts.sourceRecipes, 3);
  assert.equal(catalog.counts.recipeOccurrences, 2);
  const estimated = catalog.records.find(record => record.name === 'Estimated demo rice');
  assert.ok(estimated);
  assert.equal(estimated.availableForGrocery, true);
  assert.deepEqual(estimated.recipeOccurrences.map(row => row.recipeIngredientReviewStatus), ['generated-demo-estimate']);
  assert.equal(catalog.records.some(record => record.name === 'Unreviewed spice'), false);
});

test('keeps OCR candidate ingredients out of shopping until their names are manually reviewed', () => {
  const catalog = buildIngredientCatalog({
    records: [recipe('recipe-ocr-candidate', [{
      name: 'Mít hở', amount: 28, unit: 'g',
      ingredientEvidenceStatus: 'ocr-candidate-awaiting-manual-review',
    }], 'source-image-ocr-demo-estimate')],
    recipeSnapshot: 'sha256:ocr-candidate-v1',
  });
  const ingredient = catalog.records[0];

  assert.equal(ingredient.availableForGrocery, false);
  assert.equal(ingredient.reviewReason, 'source-image-ocr-candidate-needs-manual-review');
  assert.equal(ingredient.provenance.reviewStatus, 'source-image-ocr-candidate-needs-review');
  assert.equal(ingredient.recipeOccurrences[0].amount, 28);
  assert.equal(ingredient.recipeOccurrences[0].ingredientEvidenceStatus, 'ocr-candidate-awaiting-manual-review');
});

test('attributes image-derived ingredients to their source and keeps the demo-use scope', () => {
  const catalog = buildIngredientCatalog({
    records: [recipe('recipe-image', [{
      name: 'Gạo tẻ', amount: 80, unit: 'g',
      sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/rice.webp',
      sourceImageSha256: 'a'.repeat(64), sourceRow: 4, sourceCode: 'SYN-4',
      ingredientEvidenceStatus: 'ocr-candidate-awaiting-manual-review',
    }], 'source-image-ocr-demo-estimate')],
    recipeSnapshot: 'sha256:image-recipes-v1',
  });
  const ingredient = catalog.records[0];

  assert.equal(catalog.source.id, 'project-recipe-and-image-ingredients');
  assert.equal(ingredient.provenance.sourceId, 'vietnam-nin-lookup-images');
  assert.equal(ingredient.provenance.license, null);
  assert.equal(ingredient.provenance.reuseScope, 'development-and-test-only');
  assert.match(ingredient.provenance.attribution, /Viện Dinh dưỡng/);
  assert.equal(ingredient.recipeOccurrences[0].sourceImageUrl, 'https://viendinhduong.vn/storage/app/uploads/public/rice.webp');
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

test('marks household seasonings as assumed stock and exposes practical buying units for tracked ingredients', () => {
  const catalog = buildIngredientCatalog({
    records: [recipe('recipe-units', [
      { name: 'Đường', amount: 5, unit: 'g' },
      { name: 'Nước mắm', amount: 8, unit: 'g' },
      { name: 'Muối', amount: 1, unit: 'g' },
      { name: 'Thịt ba chỉ', amount: 100, unit: 'g' },
      { name: 'Sữa tươi', amount: 100, unit: 'g' },
    ], 'generated-demo-estimate')],
    recipeSnapshot: 'sha256:shopping-units-v1',
  });

  for (const name of ['Đường', 'Nước mắm', 'Muối']) {
    const staple = catalog.records.find(record => record.name === name);
    assert.equal(staple.shopping.stockPolicy, 'assumed-household-staple');
    assert.equal(staple.shopping.amountTrackingRequired, false);
    assert.equal(staple.availableForGrocery, false);
  }
  assert.equal(catalog.records.find(record => record.name === 'Nước mắm').shopping.purchaseUnit, 'bottle');
  assert.equal(catalog.records.find(record => record.name === 'Thịt ba chỉ').shopping.purchaseUnit, 'g');
  const milk = catalog.records.find(record => record.name === 'Sữa tươi');
  assert.equal(milk.measurement.dimension, 'volume');
  assert.deepEqual(milk.measurement.allowedUnits, ['ml', 'l']);
  assert.equal(milk.shopping.purchaseUnit, 'ml');
});
