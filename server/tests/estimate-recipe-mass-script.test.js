const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { prepareDataset, prepareImageOcrIngredients } = require('../scripts/estimate-recipe-mass');

const nutritionRow = {
  code: 'SYN-FOOD-1',
  name_vi: 'Mít khô',
};

test('demo dataset expands HAP-213075 to the exact 93 g ingredient ratio and retains all HAP-211045 ingredients', () => {
  const read = relativePath => fs.readFileSync(path.join(__dirname, '../../', relativePath));
  const nutritionBytes = read('database/data/Nutrition/vdd_mon_an.json');
  const recipeDocument = JSON.parse(read('database/data/recipe/food_recipes.json').toString('utf8'));
  const pilotDocument = JSON.parse(read('tasks/nutrition-data-pilot.json').toString('utf8'));
  const imageEvidenceDocument = JSON.parse(read('tasks/nutrition-recipe-image-ocr.json').toString('utf8'));
  const estimateDocument = JSON.parse(read('tasks/nutrition-recipe-mass-estimates.json').toString('utf8'));
  const sourceIngredientSnapshot = estimateDocument.records.map(record => ({ recipeId: record.recipeId, ingredients: record.sourceIngredients }));
  const result = prepareDataset({
    nutritionRows: JSON.parse(nutritionBytes.toString('utf8')),
    recipeDocument,
    pilotDocument: structuredClone(pilotDocument),
    imageEvidenceDocument,
    nutritionBytes,
    sourceIngredientSnapshot,
  });
  const xoiThit = result.recordsByCode.get('HAP-213075');
  const porkIngredients = xoiThit.recipe.ingredients.filter(item => item.role === 'expanded-composite-ingredient');
  const banhDaCua = result.recordsByCode.get('HAP-211045').recipe;
  const chaoVit = result.recordsByCode.get('VPF-000251').recipe;
  const xoiCha = result.recordsByCode.get('VPF-000349').recipe;
  const xoiBanhKhuc = result.recordsByCode.get('VPF-000348').recipe;
  const banhTe = result.recordsByCode.get('VPF-000300').recipe;
  const banhBotLoc = result.recordsByCode.get('VPF-000288').recipe;
  const banhChuoi = result.recordsByCode.get('VPF-000330').recipe;
  const bokChoyMushroom = result.recordsByCode.get('VPF-000174').recipe;

  assert.deepEqual(porkIngredients.map(item => item.name), ['Thịt ba chỉ', 'Đường', 'Nước mắm', 'Muối']);
  assert.equal(porkIngredients.reduce((total, item) => total + item.amount, 0), 93);
  assert.ok(porkIngredients.every(item => item.ingredientEvidenceStatus === 'source-image-ocr-demo-estimate'));
  assert.equal(banhDaCua.ingredients.length, 16);
  assert.ok(Number.isInteger(banhDaCua.cookingTimeMinutes));
  assert.ok(banhDaCua.cookingMethod.includes('Cua đồng'));
  assert.equal(xoiThit.sourceNutrients.energyKcal, 785);
  assert.deepEqual(chaoVit.ingredients.filter(item => item.role !== 'estimated-cooking-water').map(({ name, amount }) => ({ name, amount })), [
    { name: 'Gạo tẻ', amount: 45 },
    { name: 'Thịt vịt', amount: 35 },
    { name: 'Hành lá', amount: 3 },
    { name: 'Rau thơm', amount: 3 },
  ]);
  assert.equal(chaoVit.ingredientSource.sourceReference, 'https://chuyentrang.viendinhduong.vn/FileUpload/Documents/500%20mon%20an%20thong%20dung/%2812%29%20Chao%2C%20sup.PDF#page=15');
  assert.deepEqual(xoiCha.ingredients.filter(item => item.role !== 'estimated-cooking-water').map(({ name, amount }) => ({ name, amount })), [
    { name: 'Gạo nếp', amount: 130 },
    { name: 'Chả quế', amount: 47 },
  ]);
  assert.equal(xoiCha.ingredientSource.sourceReference, 'https://viendinhduong.vn/FileUpload/Documents/TLTT%20BKLN/%2821%29%20Xoi.PDF#page=2');
  assert.deepEqual(xoiBanhKhuc.ingredients.filter(item => item.role !== 'estimated-cooking-water').map(({ name, amount }) => ({ name, amount })), [
    { name: 'Gạo nếp', amount: 70 },
    { name: 'Đỗ xanh', amount: 17 },
    { name: 'Thịt lợn mỡ', amount: 4 },
    { name: 'Bột gạo nếp', amount: 5 },
    { name: 'Rau khúc', amount: 5 },
    { name: 'Bột canh', amount: 1 },
  ]);
  assert.equal(xoiBanhKhuc.ingredientSource.sourceReference, 'https://viendinhduong.vn/FileUpload/Documents/TLTT%20BKLN/%2821%29%20Xoi.PDF#page=1');
  assert.equal(xoiBanhKhuc.massAccounting.estimatedPreparedMassGrams, 197);
  assert.equal(banhTe.plannerEligibility, 'excluded');
  assert.match(banhTe.plannerExclusion.reason, /40 g|40g/);
  assert.deepEqual(banhBotLoc.ingredients.map(({ name, amount }) => ({ name, amount })), [
    { name: 'Bột năng', amount: 60 },
    { name: 'Tôm', amount: 46 },
    { name: 'Thịt lợn mỡ', amount: 10 },
  ]);
  assert.equal(banhBotLoc.ingredientSource.sourceReference, 'https://viendinhduong.vn/FileUpload/Documents/TLTT%20BKLN/%2816%29%20Banh%20hap%20luoc.PDF#page=3');
  assert.equal(banhBotLoc.massAccounting.estimatedPreparedMassGrams, 116);
  assert.ok(banhChuoi.ingredients.every(item => !/trà ấm/i.test(item.name)));
  assert.deepEqual(bokChoyMushroom.ingredients.map(item => item.name), ['Cải chíp', 'Nấm', 'Dầu thực vật']);
  assert.deepEqual(bokChoyMushroom.ingredients.map(item => item.ocrCandidateName), ['Gi chíp', 'ấm', 'DáuTV']);

  const rerun = prepareDataset({
    nutritionRows: JSON.parse(nutritionBytes.toString('utf8')),
    recipeDocument: result.recipeDocument,
    pilotDocument: structuredClone(pilotDocument),
    imageEvidenceDocument,
    nutritionBytes,
    sourceIngredientSnapshot: result.sourceIngredientSnapshot,
  });
  assert.equal(rerun.expandedCompositeIngredientCount, result.expandedCompositeIngredientCount);
  assert.deepEqual(rerun.recordsByCode.get('HAP-213075').recipe.ingredients, xoiThit.recipe.ingredients);
  assert.deepEqual(rerun.recordsByCode.get('HAP-211045').recipe.ingredients, banhDaCua.ingredients);
});

test('uses the linked nutrition name for one OCR line and retains its image/text provenance', () => {
  const ingredients = prepareImageOcrIngredients({
    candidateInputMassGrams: 28,
    ingredientCandidates: [{ name: 'Mít hở', amount: 28, unit: 'g', sourceText: '- Mít hở: 28g' }],
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/test.webp',
    sourceImageSha256: 'a'.repeat(64),
    sourceRecordId: 'source-record-1',
    sourceRow: 1,
    sourceCode: 'SYN-FOOD-1',
  }, nutritionRow);

  assert.equal(ingredients.length, 1);
  assert.equal(ingredients[0].name, 'Mít khô');
  assert.equal(ingredients[0].ocrCandidateName, 'Mít hở');
  assert.equal(ingredients[0].amount, 28);
  assert.equal(ingredients[0].ingredientEvidenceStatus, 'source-image-ocr-demo-estimate');
  assert.equal(ingredients[0].sourceText, '- Mít hở: 28g');
});

test('retains multiple OCR labels independently and rejects totals that do not add up', () => {
  const evidence = {
    candidateInputMassGrams: 12,
    ingredientCandidates: [
      { name: 'Đường', amount: 10, unit: 'g', sourceText: '- Đường: 10g' },
      { name: 'Muối', amount: 2, unit: 'g', sourceText: '- Muối: 2g' },
    ],
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/test.webp',
    sourceImageSha256: 'b'.repeat(64),
    sourceRecordId: 'source-record-2',
    sourceRow: 2,
    sourceCode: 'SYN-FOOD-2',
  };
  const ingredients = prepareImageOcrIngredients(evidence, { ...nutritionRow, code: 'SYN-FOOD-2' });
  assert.deepEqual(ingredients.map(ingredient => ingredient.name), ['Đường', 'Muối']);
  assert.ok(ingredients.every(ingredient => ingredient.ingredientEvidenceStatus === 'source-image-ocr-demo-estimate'));
  assert.throws(() => prepareImageOcrIngredients({ ...evidence, candidateInputMassGrams: 13 }, { ...nutritionRow, code: 'SYN-FOOD-2' }), /candidate total/);
});

test('uses OCR table rows when their component energy agrees with the source total', () => {
  const evidence = {
    candidateInputMassGrams: null,
    ingredientCandidates: [
      { name: 'Xôi trắng', amount: 243, unit: 'g', sourceText: 'Xôi trắng 243.0 558.9', sourceEnergyKcal: 558.9 },
      { name: 'Thịt ba chỉ kho tàu', amount: 93, unit: 'g', sourceText: 'Thịt ba chỉ kho tàu 93.0 168.0', sourceEnergyKcal: 168 },
      { name: 'Nước thịt', amount: 65, unit: 'g', sourceText: 'Nước thịt 65.0 17.4', sourceEnergyKcal: 17.4 },
      { name: 'Cà rốt', amount: 27, unit: 'g', sourceText: 'Cà rốt 27.0 12.0', sourceEnergyKcal: 12 },
      { name: 'Đu đủ', amount: 77, unit: 'g', sourceText: 'Đu đủ 77.0 28.6', sourceEnergyKcal: 28.6 },
    ],
    unparsedQuantityLines: [{ text: '7 xN: S', reason: 'quantity-or-unit-not-parsed' }],
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/xoi-thit.webp',
    sourceImageSha256: 'c'.repeat(64),
    sourceRecordId: 'source-record-3',
    sourceRow: 3,
    sourceCode: 'HAP-213075',
  };
  const ingredients = prepareImageOcrIngredients(evidence, {
    ...nutritionRow,
    code: 'HAP-213075',
    total_energy: 785,
  });

  assert.deepEqual(ingredients.map(({ name, amount }) => ({ name, amount })), [
    { name: 'Xôi trắng', amount: 243 },
    { name: 'Thịt ba chỉ kho tàu', amount: 93 },
    { name: 'Nước thịt', amount: 65 },
    { name: 'Cà rốt', amount: 27 },
    { name: 'Đu đủ', amount: 77 },
  ]);
  assert.equal(ingredients[0].sourceImageEnergyKcal, 558.9);
  assert.equal(ingredients[0].ingredientEvidenceStatus, 'source-image-ocr-demo-estimate');
});

test('keeps canonical OCR names instead of reusing a misspelled generated draft label', () => {
  const evidence = {
    candidateInputMassGrams: 6,
    ingredientCandidates: [
      { name: 'Bề bề luộc', ocrCandidateName: 'Bề be luộc', amount: 5, unit: 'g', sourceEnergyKcal: 4.1 },
      { name: 'Hành phi', amount: 1, unit: 'g', sourceEnergyKcal: 0.2 },
    ],
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/banh-da-cua.webp',
    sourceImageSha256: 'e'.repeat(64),
    sourceRecordId: 'source-record-canonical-name',
    sourceRow: 458,
    sourceCode: 'HAP-211045',
  };
  const oldGeneratedDraft = [{ ingredients: [{ name: 'Bề bẽ luộc', amount: 1, unit: 'g' }] }];
  const [ingredient] = prepareImageOcrIngredients(evidence, {
    ...nutritionRow,
    code: 'HAP-211045',
    total_energy: 4.3,
  }, oldGeneratedDraft);

  assert.equal(ingredient.name, 'Bề bề luộc');
  assert.equal(ingredient.ocrCandidateName, 'Bề be luộc');
});

test('accepts a fully parsed OCR ingredient list with volume units and converts volume for mass estimation', () => {
  const evidence = {
    candidateInputMassGrams: null,
    ingredientCandidates: [{ name: 'Sữa tươi', amount: 200, unit: 'ml', sourceText: 'Sữa tươi: 200ml' }],
    unparsedQuantityLines: [],
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/milk.webp',
    sourceImageSha256: '9'.repeat(64),
    sourceRecordId: 'source-record-volume',
    sourceRow: 7,
    sourceCode: 'SYN-FOOD-7',
  };
  const ingredients = prepareImageOcrIngredients(evidence, { ...nutritionRow, code: 'SYN-FOOD-7' });

  assert.equal(ingredients.length, 1);
  assert.equal(ingredients[0].amount, 200);
  assert.equal(ingredients[0].unit, 'ml');
  assert.equal(ingredients[0].ocrCandidateName, 'Sữa tươi');
});

test('rejects nutrition table rows when their energy column disagrees with the source total', () => {
  const evidence = {
    candidateInputMassGrams: 505,
    ingredientCandidates: [
      { name: 'Xôi trắng', amount: 243, unit: 'g', sourceEnergyKcal: 558.9 },
      { name: 'Thịt ba chỉ kho tàu', amount: 93, unit: 'g', sourceEnergyKcal: 168 },
      { name: 'Nước thịt', amount: 65, unit: 'g', sourceEnergyKcal: 17.4 },
      { name: 'Cà rốt', amount: 27, unit: 'g', sourceEnergyKcal: 12 },
      { name: 'Đu đủ', amount: 77, unit: 'g', sourceEnergyKcal: 28.6 },
    ],
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/xoi-thit.webp',
    sourceImageSha256: 'd'.repeat(64),
    sourceRecordId: 'source-record-4',
    sourceRow: 4,
    sourceCode: 'SYN-FOOD-4',
  };

  assert.equal(prepareImageOcrIngredients(evidence, { ...nutritionRow, code: 'SYN-FOOD-4', total_energy: 1000 }), null);
});

test('rejects OCR table junk when even the parsed component energy greatly exceeds the source', () => {
  const evidence = {
    candidateInputMassGrams: 272952425.4,
    ingredientCandidates: [
      { name: 'TT', amount: 272952000, unit: 'g', sourceEnergyKcal: 122722.9, sourceText: 'TT 2729520000 1227229' },
      { name: 'Bánh đa', amount: 205, unit: 'g', sourceEnergyKcal: 818.1, sourceText: 'Bánh đa 205.0 818.1' },
    ],
    unparsedQuantityLines: [],
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/noisy-table.webp',
    sourceImageSha256: 'f'.repeat(64),
    sourceRecordId: 'source-record-noisy-table',
    sourceRow: 608,
    sourceCode: 'HAN-122026',
  };

  assert.equal(prepareImageOcrIngredients(evidence, {
    ...nutritionRow,
    code: 'HAN-122026',
    total_energy: 818.1,
  }), null);
});

test('rejects implausibly large OCR portions even when table energies happen to add up', () => {
  const evidence = {
    candidateInputMassGrams: 3001,
    ingredientCandidates: [
      { name: 'Bún tươi', amount: 3001, unit: 'g', sourceEnergyKcal: 1000, sourceText: 'Bún tươi 3001.0 1000.0' },
    ],
    unparsedQuantityLines: [],
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/oversized.webp',
    sourceImageSha256: 'a'.repeat(64),
    sourceRecordId: 'source-record-oversized',
    sourceRow: 609,
    sourceCode: 'SYN-OVERSIZED',
  };

  assert.equal(prepareImageOcrIngredients(evidence, {
    ...nutritionRow,
    code: 'SYN-OVERSIZED',
    total_energy: 1000,
  }), null);
});

test('rejects a seemingly complete OCR list whose calories prove that a main ingredient is missing', () => {
  const evidence = {
    candidateInputMassGrams: 5,
    ingredientCandidates: [
      { name: 'Hạt nêm', amount: 2, unit: 'g', sourceText: 'Hạt nêm: 2g' },
      { name: 'Mì chính', amount: 3, unit: 'g', sourceText: 'Mì chính: 3g' },
    ],
    unparsedQuantityLines: [],
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/potato.webp',
    sourceImageSha256: '8'.repeat(64),
    sourceRecordId: 'source-record-8',
    sourceRow: 8,
    sourceCode: 'VPF-000162',
  };

  assert.equal(prepareImageOcrIngredients(evidence, {
    ...nutritionRow,
    code: 'VPF-000162',
    total_energy: 246,
  }), null);
});

test('restores missing OCR spaces from the existing ingredient vocabulary and keeps the raw label', () => {
  const evidence = {
    candidateInputMassGrams: 20,
    ingredientCandidates: [
      { name: 'Lạcrang', amount: 10, unit: 'g', sourceText: 'Lạcrang: 10g' },
      { name: 'Nướcchấm pha', amount: 10, unit: 'g', sourceText: 'Nướcchấm pha: 10g' },
    ],
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/table.webp',
    sourceImageSha256: 'e'.repeat(64),
    sourceRecordId: 'source-record-5',
    sourceRow: 5,
    sourceCode: 'SYN-FOOD-5',
  };
  const recipes = [{ ingredients: [{ name: 'Lạc rang' }, { name: 'Nước chấm pha' }] }];
  const ingredients = prepareImageOcrIngredients(evidence, { ...nutritionRow, code: 'SYN-FOOD-5' }, recipes);

  assert.deepEqual(ingredients.map(({ name, ocrCandidateName }) => ({ name, ocrCandidateName })), [
    { name: 'Lạc rang', ocrCandidateName: 'Lạcrang' },
    { name: 'Nước chấm pha', ocrCandidateName: 'Nướcchấm pha' },
  ]);
});

test('standardizes frequent OCR errors for common seasonings and preserves their source labels', () => {
  const evidence = {
    candidateInputMassGrams: 8,
    ingredientCandidates: [
      { name: '~Dáu ÏV', amount: 5, unit: 'g', sourceText: '~Dáu ÏV: 5g' },
      { name: 'Mchính', amount: 1, unit: 'g', sourceText: 'Mchính: 1g' },
      { name: 'Hatnêm', amount: 2, unit: 'g', sourceText: 'Hatnêm: 2g' },
    ],
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/seasoning.webp',
    sourceImageSha256: 'f'.repeat(64),
    sourceRecordId: 'source-record-6',
    sourceRow: 6,
    sourceCode: 'SYN-FOOD-6',
  };
  const ingredients = prepareImageOcrIngredients(evidence, { ...nutritionRow, code: 'SYN-FOOD-6' }, [
    { ingredients: [{ name: 'Dầu TV' }, { name: 'Mì chính' }, { name: 'Hạt nêm' }] },
  ]);

  assert.deepEqual(ingredients.map(({ name, ocrCandidateName }) => ({ name, ocrCandidateName })), [
    { name: 'Dầu thực vật', ocrCandidateName: '~Dáu ÏV' },
    { name: 'Mì chính', ocrCandidateName: 'Mchính' },
    { name: 'Hạt nêm', ocrCandidateName: 'Hatnêm' },
  ]);
});
