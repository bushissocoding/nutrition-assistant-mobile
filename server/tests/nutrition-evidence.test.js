const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { proposeIngredientCandidates, validateNutritionEvidenceDataset } = require('../src/services/nutrition-evidence');

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function sourceRows() {
  return [
    {
      _id: 'source-row-1',
      code: 'SYN-1',
      image: '/storage/app/uploads/public/test/meal.webp',
      nutritional_components: [{ key: 'nang-luong', amount: 123, unit_name: 'Kcal' }],
    },
    {
      _id: 'source-row-2',
      code: 'SYN-2',
      image: null,
      nutritional_components: [{ key: 'nang-luong', amount: 0, unit_name: 'Kcal' }],
    },
  ];
}

function evidenceFor(row, index) {
  const imageUrl = row.image ? new URL(row.image, 'https://viendinhduong.vn').toString() : null;
  return {
    sourceCode: row.code,
    sourceRecordId: row._id,
    sourceRow: index + 1,
    sourceImageUrl: imageUrl,
    sourceImageSha256: imageUrl ? 'a'.repeat(64) : null,
    sourceNutrientComponentsSha256: sha256(Buffer.from(JSON.stringify(row.nutritional_components))),
    ocr: { text: imageUrl ? '123 kcal' : '', confidence: imageUrl ? 75 : null },
    ingredients: [],
    inputMassGrams: null,
    cookedYieldGrams: null,
    nutritionBasis: null,
    reviewStatus: imageUrl ? 'needs-manual-review' : 'missing-source-detail',
  };
}

function documentFor(rows, bytes) {
  return {
    source: { nutritionSnapshotSha256: sha256(bytes) },
    records: rows.map(evidenceFor),
  };
}

test('proposes source-text ingredient amounts for review without treating them as verified recipe mass', () => {
  const result = proposeIngredientCandidates([
    { text: 'Thịt bò: 120 g', confidence: 84.2 },
    { text: 'Nước mắm 5 ml', confidence: 70 },
    { text: 'Năng lượng: 180 kcal', confidence: 90 },
    { text: 'Rau thơm vừa đủ', confidence: 65 },
  ]);

  assert.deepEqual(result.candidates, [
    {
      name: 'Thịt bò', amount: 120, unit: 'g', sourceText: 'Thịt bò: 120 g', confidence: 84.2,
      reviewStatus: 'needs-manual-review',
    },
    {
      name: 'Nước mắm', amount: 5, unit: 'ml', sourceText: 'Nước mắm 5 ml', confidence: 70,
      reviewStatus: 'needs-manual-review',
    },
  ]);
  assert.equal(result.unparsedQuantityLines.length, 0);
});

test('parses the OCR text fallback and filters energy-only OCR lines', () => {
  const result = proposeIngredientCandidates('- Sườn lợn (cả xương) : 85g.\n= Dưa chuột: 40g\nGạo tẻ: 120g\nNăng lượng 616 kcal\n616kcal\n7. @®');

  assert.deepEqual(result.candidates.map(({ name, amount, unit, sourceText }) => ({ name, amount, unit, sourceText })), [
    { name: 'Sườn lợn (cả xương)', amount: 85, unit: 'g', sourceText: '- Sườn lợn (cả xương) : 85g.' },
    { name: 'Dưa chuột', amount: 40, unit: 'g', sourceText: '= Dưa chuột: 40g' },
    { name: 'Gạo tẻ', amount: 120, unit: 'g', sourceText: 'Gạo tẻ: 120g' },
  ]);
  assert.deepEqual(result.unparsedQuantityLines, []);
});

test('splits OCR-merged ingredient columns and keeps amount fragments without units unresolved', () => {
  const result = proposeIngredientCandidates([
    'Rau khoai lang: 1300 -Mchính: 1g',
    'Tỏi 10g -Hạtnêm: 2g',
  ]);

  assert.deepEqual(result.candidates.map(({ name, amount, unit }) => ({ name, amount, unit })), [
    { name: 'Mchính', amount: 1, unit: 'g' },
    { name: 'Tỏi', amount: 10, unit: 'g' },
    { name: 'Hạtnêm', amount: 2, unit: 'g' },
  ]);
  assert.deepEqual(result.unparsedQuantityLines.map(line => line.text), ['Rau khoai lang: 1300']);
  assert.ok(result.candidates.every(candidate => candidate.reviewStatus === 'needs-manual-review'));
});

test('keeps uncertain quantity lines in an unparsed review queue', () => {
  const result = proposeIngredientCandidates([
    { text: 'Thịt heo 1/2 kg', confidence: 55 },
    { text: 'Gạo 2 lon', confidence: 80 },
    { text: 'Năng lượng 150 kcal', confidence: 90 },
  ]);

  assert.deepEqual(result.candidates.map(candidate => candidate.name), ['Gạo']);
  assert.deepEqual(result.unparsedQuantityLines, [
    { text: 'Thịt heo 1/2 kg', reason: 'quantity-or-unit-not-parsed' },
  ]);
  assert.equal(result.candidates[0].reviewStatus, 'needs-manual-review');
});

test('validates full source-row coverage, image mapping, and immutable nutrient hashes', () => {
  const rows = sourceRows();
  const bytes = Buffer.from(JSON.stringify(rows));
  const evidence = documentFor(rows, bytes);
  const result = validateNutritionEvidenceDataset(rows, evidence, { sourceBytes: bytes, requireComplete: true });

  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.counts.sourceRows, 2);
  assert.equal(result.counts.matchedSourceRows, 2);
  assert.deepEqual(result.counts.reviewStatuses, { 'needs-manual-review': 1, 'missing-source-detail': 1 });
});

test('rejects nutrient changes, wrong image mappings, and incomplete coverage', () => {
  const rows = sourceRows();
  const bytes = Buffer.from(JSON.stringify(rows));
  const evidence = documentFor(rows, bytes);

  const changedNutrients = structuredClone(evidence);
  changedNutrients.records[0].sourceNutrientComponentsSha256 = 'f'.repeat(64);
  assert.ok(validateNutritionEvidenceDataset(rows, changedNutrients, { sourceBytes: bytes }).errors.some(error => /nutrient component hash/i.test(error)));

  const wrongImage = structuredClone(evidence);
  wrongImage.records[0].sourceImageUrl = 'https://viendinhduong.vn/storage/app/uploads/public/test/wrong.webp';
  assert.ok(validateNutritionEvidenceDataset(rows, wrongImage, { sourceBytes: bytes }).errors.some(error => /sourceImageUrl does not match/i.test(error)));

  const missingEvidence = { ...evidence, records: evidence.records.slice(0, 1) };
  assert.ok(validateNutritionEvidenceDataset(rows, missingEvidence, { sourceBytes: bytes, requireComplete: true }).errors.some(error => /no evidence status/i.test(error)));
});

test('rejects duplicate and unknown record identities and a mismatched snapshot hash', () => {
  const rows = sourceRows();
  const bytes = Buffer.from(JSON.stringify(rows));
  const evidence = documentFor(rows, bytes);
  evidence.records.push(structuredClone(evidence.records[0]));
  evidence.source.nutritionSnapshotSha256 = '0'.repeat(64);

  const result = validateNutritionEvidenceDataset(rows, evidence, { sourceBytes: bytes, requireComplete: true });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => /snapshot hash/i.test(error)));
  assert.ok(result.errors.some(error => /evidence sourceRow 1 is duplicated/i.test(error)));

  const unknownRow = documentFor(rows, bytes);
  unknownRow.records[0].sourceRow = 4;
  const unknownResult = validateNutritionEvidenceDataset(rows, unknownRow, { sourceBytes: bytes, requireComplete: true });
  assert.ok(unknownResult.errors.some(error => /evidence sourceRow 4 has no nutrition source row/i.test(error)));
});

test('preserves identical duplicate source rows as separate sourceRow evidence records', () => {
  const rows = sourceRows();
  rows.push(structuredClone(rows[0]));
  const bytes = Buffer.from(JSON.stringify(rows));
  const result = validateNutritionEvidenceDataset(rows, documentFor(rows, bytes), { sourceBytes: bytes, requireComplete: true });

  assert.equal(result.valid, true);
  assert.equal(result.counts.matchedSourceRows, 3);
  assert.equal(result.counts.duplicateSourceRecordIds, 1);
});
