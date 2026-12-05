const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_LABEL_SOURCE_BYTES,
  calculateLabelPortionPreview,
  parseNutritionLabel,
} = require('./nutrition-label-ocr.cjs');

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

test('reconstructs two-column nutrition table rows from OCR bounding boxes', () => {
  const blocks = [
    {
      text: 'SỮA HẠT ÓC CHÓ\nThông tin dinh dưỡng\nNăng lượng\nChất đạm\nCarbohydrate\nChất béo\nChất xơ\nNatri',
      lines: [
        { text: 'SỮA HẠT ÓC CHÓ', bounds: { x: 0.1, y: 0.05, width: 0.6, height: 0.03 } },
        { text: 'Thông tin dinh dưỡng', bounds: { x: 0.1, y: 0.12, width: 0.5, height: 0.025 } },
        { text: 'Năng lượng', bounds: { x: 0.1, y: 0.20, width: 0.3, height: 0.024 } },
        { text: 'Chất đạm', bounds: { x: 0.1, y: 0.25, width: 0.3, height: 0.024 } },
        { text: 'Carbohydrate', bounds: { x: 0.1, y: 0.30, width: 0.35, height: 0.024 } },
        { text: 'Chất béo', bounds: { x: 0.1, y: 0.35, width: 0.3, height: 0.024 } },
        { text: 'Chất xơ', bounds: { x: 0.1, y: 0.40, width: 0.3, height: 0.024 } },
        { text: 'Natri', bounds: { x: 0.1, y: 0.45, width: 0.25, height: 0.024 } },
      ],
    },
    {
      text: 'Trong 100 g\n52 kcal\n1,8 g\n6,2 g\n2,1 g\n0,5 g\n35 mg',
      lines: [
        { text: 'Trong 100 g', bounds: { x: 0.65, y: 0.12, width: 0.25, height: 0.025 } },
        { text: '52 kcal', bounds: { x: 0.65, y: 0.202, width: 0.2, height: 0.024 } },
        { text: '1,8 g', bounds: { x: 0.65, y: 0.251, width: 0.15, height: 0.024 } },
        { text: '6,2 g', bounds: { x: 0.65, y: 0.299, width: 0.15, height: 0.024 } },
        { text: '2,1 g', bounds: { x: 0.65, y: 0.352, width: 0.15, height: 0.024 } },
        { text: '0,5 g', bounds: { x: 0.65, y: 0.401, width: 0.15, height: 0.024 } },
        { text: '35 mg', bounds: { x: 0.65, y: 0.451, width: 0.18, height: 0.024 } },
      ],
    },
  ];
  const rawText = blocks.map(block => block.text).join('\n');
  const result = parseNutritionLabel(rawText, { blocks });

  assert.equal(result.name, 'SỮA HẠT ÓC CHÓ');
  assert.equal(result.basisAmountG, 100);
  assert.deepEqual(result.nutrients, {
    energyKcal: 52,
    proteinG: 1.8,
    carbohydrateG: 6.2,
    fatG: 2.1,
    fiberG: 0.5,
    sodiumMg: 35,
  });
});

test('handles bilingual labels, dual kJ/kcal lines, split cells, parenthesized serving sizes, and cropped headers', () => {
  const result = parseNutritionLabel([
    'Thông tin dinh dưỡng',
    'Khẩu phần ăn: 1 gói (35 g)',
    'Năng lượng / Energy: 840 kJ / 200 kcal',
    'Chất đạm (Protein)',
    '6,5 g',
    'Chất béo bão hòa 1,5 g',
    'Chất béo tổng (Total Fat): 4,2 g',
    'Carbohydrate (g)',
    '22',
    'Chất xơ thực phẩm (Dietary Fiber) 2,4 g',
    'Natri (mg): 180',
    'Bảo quản nơi khô ráo. Khối lượng tịnh / Net Wt.: 140 g',
  ].join('\n'));

  assert.equal(result.name, '');
  assert.equal(result.basisAmountG, 35);
  assert.equal(result.netWeightG, 140);
  assert.deepEqual(result.nutrients, {
    energyKcal: 200,
    proteinG: 6.5,
    carbohydrateG: 22,
    fatG: 4.2,
    fiberG: 2.4,
    sodiumMg: 180,
  });
});

test('calculates deterministic local portion previews aligned with server rounding and preserves missing nutrients', () => {
  const preview = calculateLabelPortionPreview({
    basisAmountG: '30',
    nutrients: {
      energyKcal: '100',
      proteinG: '2',
      carbohydrateG: '20',
      fatG: '0',
      fiberG: '',
      sodiumMg: '150',
    },
  }, '60');

  assert.deepEqual(preview, {
    valid: true,
    basisAmountG: 30,
    portionGrams: 60,
    values: {
      energyKcal: 200,
      proteinG: 4,
      carbohydrateG: 40,
      fatG: 0,
      fiberG: null,
      sodiumMg: 300,
    },
  });

  const invalid = calculateLabelPortionPreview({ basisAmountG: '0', nutrients: { energyKcal: '100' } }, '60');
  assert.equal(invalid.valid, false);
  assert.equal(invalid.values.energyKcal, null);
});
