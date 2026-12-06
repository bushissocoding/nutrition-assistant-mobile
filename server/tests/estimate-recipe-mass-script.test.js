const test = require('node:test');
const assert = require('node:assert/strict');
const { prepareImageOcrIngredients } = require('../scripts/estimate-recipe-mass');

const nutritionRow = {
  code: 'SYN-FOOD-1',
  name_vi: 'Mít khô',
};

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
  assert.equal(ingredients[0].ingredientEvidenceStatus, 'ocr-candidate-awaiting-manual-review');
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
  assert.ok(ingredients.every(ingredient => ingredient.ingredientEvidenceStatus === 'ocr-candidate-awaiting-manual-review'));
  assert.throws(() => prepareImageOcrIngredients({ ...evidence, candidateInputMassGrams: 13 }, { ...nutritionRow, code: 'SYN-FOOD-2' }), /candidate total/);
});
