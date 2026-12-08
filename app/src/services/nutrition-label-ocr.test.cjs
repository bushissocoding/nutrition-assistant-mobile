const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_LABEL_SOURCE_BYTES,
  calculateLabelPortionPreview,
  decodeBase64ToBytes,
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

test('parses three-column Vietnamese tables, TCVN terms, bulleted rows, and camera OCR zero misreads', () => {
  const result = parseNutritionLabel([
    'BÁNH QUY BƠ',
    'Giá trị dinh dưỡng trung bình trong 100 g',
    '1. Năng lượng kcal 450',
    '2. Protit g 8,2',
    '3. Gluxit g 62,5',
    '4. Lipit g 18',
    '- Chất xơ: 3,2 g',
    '• Natri mg 310',
  ].join('\n'));

  assert.equal(result.name, 'BÁNH QUY BƠ');
  assert.equal(result.basisAmountG, 100);
  assert.deepEqual(result.nutrients, {
    energyKcal: 450,
    proteinG: 8.2,
    carbohydrateG: 62.5,
    fatG: 18,
    fiberG: 3.2,
    sodiumMg: 310,
  });

  const zeroOcr = parseNutritionLabel('Trà xanh\nCalories 0\nTotal Fat Og\nSodium O mg');
  assert.equal(zeroOcr.nutrients.energyKcal, 0);
  assert.equal(zeroOcr.nutrients.fatG, 0);
  assert.equal(zeroOcr.nutrients.sodiumMg, 0);
});

test('matches unaccented Vietnamese OCR headings while keeping diacritics in accented product names and ingredients', () => {
  const unaccented = parseNutritionLabel([
    'BANH GAO LUT',
    'Thong tin dinh duong',
    'Khau phan an: 45 g',
    'Nang luong 210 kcal',
    'Chat dam 5 g',
    'Chat beo 3,5 g',
    'Chat bot duong 40 g',
    'Chat xo 2 g',
    'Natri 190 mg',
    'Khoi luong tinh: 180 g',
    'Thanh phan: gao lut, muoi',
  ].join('\n'));

  assert.equal(unaccented.name, 'BANH GAO LUT');
  assert.equal(unaccented.basisAmountG, 45);
  assert.equal(unaccented.netWeightG, 180);
  assert.equal(unaccented.ingredients, 'gao lut, muoi');
  assert.deepEqual(unaccented.nutrients, {
    energyKcal: 210,
    proteinG: 5,
    carbohydrateG: 40,
    fatG: 3.5,
    fiberG: 2,
    sodiumMg: 190,
  });

  const accented = parseNutritionLabel([
    'Đậm vị trà gạo lứt',
    'Thành phần / Ingredients: gạo lứt rang, trà xanh, đường phèn',
    'Năng lượng 120 kcal',
  ].join('\n'));

  assert.equal(accented.name, 'Đậm vị trà gạo lứt');
  assert.equal(accented.ingredients, 'gạo lứt rang, trà xanh, đường phèn');
  assert.equal(accented.nutrients.energyKcal, 120);
});

test('decodes base64 and data-URI images into Uint8Array and enforces the 8 MB limit', () => {
  const raw = decodeBase64ToBytes('SGVs bG8=');
  assert.deepEqual(Array.from(raw.bytes), [72, 101, 108, 108, 111]);
  assert.equal(raw.mimeType, '');

  const dataUri = decodeBase64ToBytes('data:image/jpeg;base64,/9j/4AAQ');
  assert.deepEqual(Array.from(dataUri.bytes), [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  assert.equal(dataUri.mimeType, 'image/jpeg');

  assert.equal(decodeBase64ToBytes('not valid***base64!'), null);
  const oversized = 'A'.repeat(Math.ceil((MAX_LABEL_SOURCE_BYTES + 3) / 3) * 4);
  assert.throws(() => decodeBase64ToBytes(oversized), /8 MB/);
});

test('parses Apple Vision fast-mode Vietnamese OCR misreads, garbled bilingual prefixes, and ignores 2000 kcal footnotes', () => {
  const fastOcr = parseNutritionLabel([
    'BANH GAO LLIT RONG BIÉN',
    'Thong tin dinh dU(Jng (Trén 100 g)',
    'Khoi IUOng tinh: 200 g',
    'Nang IUOng: 420 kcal',
    'Chat dam: 7,5 g',
    'Ch6t béo: 12,4 g',
    'Carbohydrate',
    '22 9',
    'Chat XO: 3,8 g',
    'Natri: 280 mg',
    'Thanh phan: Gao lut, muoi',
  ].join('\n'));

  assert.equal(fastOcr.name, 'BANH GAO LLIT RONG BIÉN');
  assert.equal(fastOcr.basisAmountG, 100);
  assert.equal(fastOcr.netWeightG, 200);
  assert.equal(fastOcr.ingredients, 'Gao lut, muoi');
  assert.deepEqual(fastOcr.nutrients, {
    energyKcal: 420,
    proteinG: 7.5,
    carbohydrateG: 22,
    fatG: 12.4,
    fiberG: 3.8,
    sodiumMg: 280,
  });

  const garbledBilingual = parseNutritionLabel([
    'Sữa yến mạch',
    'tkm (Protein): 6,5 g',
    '195 kcal',
    '* Percent Daily Values are based on a 2,000 kcal diet.',
  ].join('\n'));
  assert.equal(garbledBilingual.nutrients.proteinG, 6.5);
  assert.equal(garbledBilingual.nutrients.energyKcal, 195);

  const footnoteOnly = parseNutritionLabel([
    'Sản phẩm mẫu',
    'Percent Daily Values are based on a 2,000 kcal daily diet.',
  ].join('\n'));
  assert.equal(footnoteOnly.nutrients.energyKcal, null);
});

test('handles dietary Cal units, Calories from Fat, threshold markers, wrapped Vietnamese ingredients, and product names starting with nutrient words', () => {
  const proteinBar = parseNutritionLabel([
    'PROTEIN BAR CACAO',
    'Serving size 45 g',
    'Calories 190 Calories from Fat 50',
    'Total Fat 6 g',
    'Total Carbohydrate 16 g',
    'Dietary Fiber < 1 g',
    'Protein 20 g',
    'Sodium ≤ 140 mg',
  ].join('\n'));
  assert.equal(proteinBar.name, 'PROTEIN BAR CACAO');
  assert.equal(proteinBar.basisAmountG, 45);
  assert.deepEqual(proteinBar.nutrients, {
    energyKcal: 190,
    proteinG: 20,
    carbohydrateG: 16,
    fatG: 6,
    fiberG: 1,
    sodiumMg: 140,
  });

  const calUnit = parseNutritionLabel('RICE CAKE\nEnergy 150 Cal\nProtein 3 g');
  assert.equal(calUnit.nutrients.energyKcal, 150);

  const wrappedIngredients = parseNutritionLabel([
    'BÁNH QUY DINH DƯỠNG',
    'Thể tích thực: 180 ml',
    'Năng lượng: 450 kcal',
    'Thành phần: Bột mì, đường kính,',
    'chất béo thực vật (dầu cọ), sữa bột,',
    'protein đậu nành, chất xơ hòa tan,',
    'natri bicacbonat (500ii), muối ăn.',
    'Bảo quản nơi khô ráo.',
  ].join('\n'));
  assert.equal(wrappedIngredients.name, 'BÁNH QUY DINH DƯỠNG');
  assert.equal(
    wrappedIngredients.ingredients,
    'Bột mì, đường kính, chất béo thực vật (dầu cọ), sữa bột, protein đậu nành, chất xơ hòa tan, natri bicacbonat (500ii), muối ăn.',
  );

  const noNameVolumeHeader = parseNutritionLabel('Thể tích thực: 180 ml\nTotal Carbohydrate 16 g\nCalories 90');
  assert.equal(noNameVolumeHeader.name, '');
});

test('aligns dual-column table basis in both column orders, fixes ILIOng Vision misreads, clamps out-of-range OCR values, and accepts RFC-2397 data URI params', () => {
  const servingFirst = parseNutritionLabel([
    'SỮA CHUA NẾP CẨM',
    'Khẩu phần: 1 hộp (30 g) | Trong 100 g',
    'Năng lượng: 126 kcal | 420 kcal',
    'Chất đạm: 2,25 g | 7,5 g',
    'Chất béo: 3,7 g | 12,4 g',
    'Carbohydrate: 20,5 g | 68,2 g',
    'Chất xơ: 1,1 g | 3,8 g',
    'Natri: 84 mg | 280 mg',
  ].join('\n'));
  assert.equal(servingFirst.basisAmountG, 30);
  assert.deepEqual(servingFirst.nutrients, {
    energyKcal: 126,
    proteinG: 2.25,
    carbohydrateG: 20.5,
    fatG: 3.7,
    fiberG: 1.1,
    sodiumMg: 84,
  });

  const separateServingLine = parseNutritionLabel([
    'OAT CRACKER',
    'Serving size: 30 g',
    'Amount per serving | Per 100 g',
    'Calories 120 | 400',
    'Protein 3 g | 10 g',
  ].join('\n'));
  assert.equal(separateServingLine.basisAmountG, 30);
  assert.equal(separateServingLine.nutrients.energyKcal, 120);
  assert.equal(separateServingLine.nutrients.proteinG, 3);

  const unitlessServingFirst = parseNutritionLabel([
    'BÁNH QUY MÈ',
    'Mỗi cái bánh | Trên 100 g',
    'Năng lượng: 60 kcal | 420 kcal',
    'Chất đạm: 1,2 g | 8,4 g',
    'Natri: 42 mg | 290 mg',
  ].join('\n'));
  assert.equal(unitlessServingFirst.basisAmountG, 100);
  assert.equal(unitlessServingFirst.nutrients.energyKcal, 420);
  assert.equal(unitlessServingFirst.nutrients.proteinG, 8.4);
  assert.equal(unitlessServingFirst.nutrients.sodiumMg, 290);

  const visionFastMisread = parseNutritionLabel([
    'BANH GAO LUT RONG BIÈN',
    'Thong tin dinh dLI(Sng (Trèn 100 g | Moi khau phan 30 g)',
    'Khoi ILIOng tinh: 200 g',
    'Nang ILIOng: 420 kcal | 126 kcal (6 / )',
  ].join('\n'));
  assert.equal(visionFastMisread.netWeightG, 200);
  assert.equal(visionFastMisread.basisAmountG, 100);
  assert.equal(visionFastMisread.nutrients.energyKcal, 420);

  const implausible = parseNutritionLabel([
    'SNACK',
    'Serving size 0 g',
    'Net Wt. 9000 g',
    'Calories 4205 kcal',
    'Protein 75 g',
    'Fat 120 g',
  ].join('\n'));
  assert.equal(implausible.netWeightG, null);
  assert.equal(implausible.basisAmountG, 100);
  assert.equal(implausible.nutrients.energyKcal, null);
  assert.equal(implausible.nutrients.proteinG, 75);
  assert.equal(implausible.nutrients.fatG, null);

  const webpWithParams = decodeBase64ToBytes('data:image/webp;name=label.webp;charset=utf-8;base64,UklGRg==');
  assert.equal(webpWithParams.mimeType, 'image/webp');
  assert.equal(webpWithParams.bytes.byteLength, 4);
});
