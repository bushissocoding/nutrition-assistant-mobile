const test = require('node:test');
const assert = require('node:assert/strict');
const { MAX_LABEL_SOURCE_BYTES, parseNutritionLabel } = require('./nutrition-label-ocr.cjs');

test('extracts editable product details and facts from a label with serving basis', () => {
  const result = parseNutritionLabel([
    'LOTUS RICE CRACKERS',
    'Nutrition Facts',
    'Serving size 30 g',
    'Calories 120',
    'Total Fat 4.5 g',
    'Sodium 250 mg',
    'Total Carbohydrate 19 g',
    'Dietary Fiber 1,2 g',
    'Protein 2 g',
    'Ingredients: rice flour, vegetable oil',
    'Net Wt. 120 g',
  ].join('\n'));

  assert.deepEqual(result, {
    name: 'LOTUS RICE CRACKERS',
    ingredients: 'rice flour, vegetable oil',
    netWeightG: 120,
    basisAmountG: 30,
    nutrients: {
      energyKcal: 120,
      proteinG: 2,
      carbohydrateG: 19,
      fatG: 4.5,
      fiberG: 1.2,
      sodiumMg: 250,
    },
  });
});

test('reads Vietnamese headings, metric package weights, and kJ values', () => {
  const result = parseNutritionLabel([
    'BÁNH GẠO LỨT',
    'Năng lượng 840 kJ',
    'Chất đạm 6 g',
    'Chất béo 2 g',
    'Đường bột 70 g',
    'Natri 0,4 g',
    'Khối lượng tịnh: 0,25 kg',
    'Thành phần: gạo lứt, mè',
  ].join('\n'));

  assert.equal(result.name, 'BÁNH GẠO LỨT');
  assert.equal(result.netWeightG, 250);
  assert.equal(result.ingredients, 'gạo lứt, mè');
  assert.equal(result.basisAmountG, 100);
  assert.equal(result.nutrients.energyKcal, 200.8);
  assert.equal(result.nutrients.fatG, 2);
  assert.equal(result.nutrients.sodiumMg, 400);
});

test('keeps a three-decimal comma value as a decimal while reading grouped values', () => {
  const result = parseNutritionLabel('Snack\nEnergy 80\nFat 0,250 g\nSodium 1,250 mg');
  assert.equal(result.nutrients.fatG, 0.25);
  assert.equal(result.nutrients.sodiumMg, 1250);
});

test('bounds OCR input and leaves unrecognized values available for manual entry', () => {
  assert.equal(MAX_LABEL_SOURCE_BYTES, 8 * 1024 * 1024);
  assert.deepEqual(parseNutritionLabel('Nutrition Facts\nIngredients:'), {
    name: '', ingredients: '', netWeightG: null, basisAmountG: 100,
    nutrients: { energyKcal: null, proteinG: null, carbohydrateG: null, fatG: null, fiberG: null, sodiumMg: null },
  });
  assert.equal(parseNutritionLabel('x'.repeat(100_001)).name, '');
  assert.equal(parseNutritionLabel('Chất béo 5 g\nSodium 10 mg').name, '');
});
