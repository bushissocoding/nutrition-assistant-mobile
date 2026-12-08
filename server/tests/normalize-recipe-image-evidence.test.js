const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeEvidenceRecords, parseArgs } = require('../scripts/normalize-recipe-image-evidence');

function record(overrides = {}) {
  return {
    sourceRow: 1,
    sourceCode: 'SYN-1',
    sourceRecordId: 'source-1',
    sourceImageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/test/meal.webp',
    sourceImageSha256: 'a'.repeat(64),
    sourceNutrientComponentsSha256: 'b'.repeat(64),
    reviewStatus: 'needs-manual-review',
    ocr: { text: 'Rau: 10g', confidence: 80, pageSegmentationMode: 3 },
    ...overrides,
  };
}

test('selects the clearer OCR read and emits a candidate input-mass basis without approving it', () => {
  const primary = record({ ocr: { text: 'Rau: 10g\nLỗi: 5', confidence: 90, pageSegmentationMode: 3 } });
  const alternate = record({ ocr: { text: 'Rau: 10g\nGạo: 20g', confidence: 60, pageSegmentationMode: 11 } });
  const [normalized] = normalizeEvidenceRecords([primary], [alternate]);

  assert.equal(normalized.ocr.pageSegmentationMode, 11);
  assert.equal(normalized.inputMassGrams, null);
  assert.equal(normalized.candidateInputMassGrams, 30);
  assert.deepEqual(normalized.ingredientCandidates.map(item => item.name), ['Rau', 'Gạo']);
  assert.equal(normalized.candidateNutritionBasis.status, 'candidate');
  assert.equal(normalized.candidateNutritionBasis.kind, 'source-listed-input-total');
  assert.equal(normalized.reviewStatus, 'needs-manual-review');
  assert.equal(normalized.ocr.alternateRead.pageSegmentationMode, 3);
});

test('selects the strongest read among multiple page-segmentation modes and retains alternatives', () => {
  const primary = record({ ocr: { text: 'Rau: 10g', confidence: 95, pageSegmentationMode: 3 } });
  const alternate = record({ ocr: { text: 'Rau: 10g\nGạo: 20g', confidence: 70, pageSegmentationMode: 11 } });
  const third = record({ ocr: { text: 'Rau: 10g\nGạo: 20g\nThịt: 30g', confidence: 55, pageSegmentationMode: 6 } });
  const [normalized] = normalizeEvidenceRecords([primary], [alternate], [third]);

  assert.equal(normalized.ocr.pageSegmentationMode, 6);
  assert.equal(normalized.candidateInputMassGrams, 60);
  assert.equal(normalized.ocr.alternateRead.pageSegmentationMode, 11);
  assert.equal(normalized.ocr.alternateReads.length, 2);
  assert.equal(normalized.selection.reads.length, 3);
});

test('prefers readable OCR text over an empty high-confidence read', () => {
  const empty = record({ ocr: { text: '', confidence: 99, pageSegmentationMode: 6 } });
  const readable = record({ ocr: { text: 'Thành phần món ăn', confidence: 20, pageSegmentationMode: 3 } });
  const [normalized] = normalizeEvidenceRecords([empty], [readable]);

  assert.equal(normalized.ocr.text, 'Thành phần món ăn');
  assert.equal(normalized.ocr.pageSegmentationMode, 3);
});

test('prefers a clearly read unit over a higher-confidence inferred unit', () => {
  const inferred = record({ ocr: { text: 'Thành phần/đĩa\n-Mít dai: 200', confidence: 99, pageSegmentationMode: 4 } });
  const explicit = record({ ocr: { text: 'Thành phần/đĩa\n-Mít dai: 200g', confidence: 75, pageSegmentationMode: 6 } });
  const [normalized] = normalizeEvidenceRecords([inferred], [explicit]);

  assert.equal(normalized.ocr.pageSegmentationMode, 6);
  assert.equal(normalized.ingredientCandidates[0].amount, 200);
  assert.equal(normalized.ingredientCandidates[0].unitInferred, undefined);
});

test('prefers a nutrition table whose component energy matches the linked source total', () => {
  const misaligned = record({
    sourceEnergyKcalTotal: 100,
    ocr: { text: 'Trọng lượng (g) Năng lượng (Kcal)\nRau 100 100\nGạo 200 200', confidence: 99, pageSegmentationMode: 6 },
  });
  const aligned = record({
    sourceEnergyKcalTotal: 100,
    ocr: { text: 'Trọng lượng (g) Năng lượng (Kcal)\nRau 1000 1000', confidence: 40, pageSegmentationMode: 11 },
  });
  const [normalized] = normalizeEvidenceRecords([misaligned], [aligned]);

  assert.equal(normalized.ocr.pageSegmentationMode, 11);
  assert.equal(normalized.candidateInputMassGrams, 100);
  assert.equal(normalized.selection.reads[0].energyMatchRatio, 0);
});

test('keeps input mass unresolved when quantities are unparsed or use volume units', () => {
  const incomplete = normalizeEvidenceRecords(
    [record({ ocr: { text: 'Rau: 10g\nCà chua: 2', confidence: 80 } })],
    [record({ ocr: { text: 'Rau: 10g\nCà chua: 2', confidence: 75, pageSegmentationMode: 11 } })],
  )[0];
  assert.equal(incomplete.candidateInputMassGrams, null);
  assert.equal(incomplete.candidateNutritionBasis, null);

  const volume = normalizeEvidenceRecords(
    [record({ ocr: { text: 'Nước: 50ml', confidence: 80 } })],
    [record({ ocr: { text: 'Nước: 50ml', confidence: 75, pageSegmentationMode: 11 } })],
  )[0];
  assert.equal(volume.candidateInputMassGrams, null);
  assert.equal(volume.candidateNutritionBasis, null);
});

test('rejects mismatched source rows and requires explicit safe output paths', () => {
  assert.throws(() => normalizeEvidenceRecords([record()], [record({ sourceRow: 2 })]), /mismatched sourceRow/i);
  assert.throws(() => parseArgs([]), /specify --primary/i);
  assert.throws(() => parseArgs([
    '--primary', 'a.json', '--alternate', 'b.json', '--output', 'database/data/recipe/food_recipes.json', '--overwrite',
  ]), /cannot overwrite/i);
});
