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

test('keeps unitless amounts review-only and restores the source section one-decimal gram convention', () => {
  const result = proposeIngredientCandidates([
    'Thành phần/đĩa',
    '- Táo tây: 800',
    '- Quýt: 1380',
    'Năng lượng: 52 kcal',
  ]);

  assert.deepEqual(result.candidates.map(({ name, amount, unit, sourceAmountText, amountScale, unitInferred }) => ({
    name, amount, unit, sourceAmountText, amountScale, unitInferred,
  })), [
    { name: 'Táo tây', amount: 80, unit: 'g', sourceAmountText: '800', amountScale: 0.1, unitInferred: true },
    { name: 'Quýt', amount: 138, unit: 'g', sourceAmountText: '1380', amountScale: 0.1, unitInferred: true },
  ]);
  assert.equal(result.candidates[0].amountScaleReason, 'implicit-gram-and-one-decimal-restoration-from-source-ingredient-section');
  assert.deepEqual(result.unparsedQuantityLines, []);
});

test('does not mistake a section heading and serving count for an ingredient line', () => {
  const result = proposeIngredientCandidates(['Thành phần/ đĩa 1 quả', '- Trứng gà ta: 40g']);

  assert.deepEqual(result.candidates.map(({ name, amount, unit }) => ({ name, amount, unit })), [
    { name: 'Trứng gà ta', amount: 40, unit: 'g' },
  ]);
  assert.deepEqual(result.unparsedQuantityLines, []);
});

test('parses common source-section punctuation and corrects an OCR-confused leading digit', () => {
  const result = proposeIngredientCandidates([
    'Thành phần',
    '=8u đủ: 80g',
    'Dưa vàng; 800',
    '- Bưởi 800',
  ]);

  assert.deepEqual(result.candidates.map(({ name, ocrCandidateName, amount, unit }) => ({
    name, ocrCandidateName, amount, unit,
  })), [
    { name: 'Đu đủ', ocrCandidateName: '8u đủ', amount: 80, unit: 'g' },
    { name: 'Dưa vàng', ocrCandidateName: undefined, amount: 80, unit: 'g' },
    { name: 'Bưởi', ocrCandidateName: undefined, amount: 80, unit: 'g' },
  ]);
  assert.deepEqual(result.unparsedQuantityLines, []);
});

test('parses nutrition image table rows using the gram unit from the weight column header', () => {
  const result = proposeIngredientCandidates([
    'Thành phần món ăn Trọnglượng(g) Năng lượng (Kcal)',
    '7 xN: S',
    '-         è               Càrốt x__               2 Đuđủ',
    '* xà                                4                                :   v',
    'Xôi trắng 243.0 558.9',
    'Thịt ba chỉ kho tàu 93.0 168.0',
    'Nước thịt 65.0 17.4',
    'Cà rốt 27.0 12.0 Xôi trắng Thịt ba chỉ kho tàu',
    'Đu đủ 77.0 28.6',
  ]);

  assert.deepEqual(result.candidates.map(({ name, amount, unit }) => ({ name, amount, unit })), [
    { name: 'Xôi trắng', amount: 243, unit: 'g' },
    { name: 'Thịt ba chỉ kho tàu', amount: 93, unit: 'g' },
    { name: 'Nước thịt', amount: 65, unit: 'g' },
    { name: 'Cà rốt', amount: 27, unit: 'g' },
    { name: 'Đu đủ', amount: 77, unit: 'g' },
  ]);
  assert.deepEqual(result.unparsedQuantityLines, []);
  assert.ok(result.candidates.every(candidate => candidate.reviewStatus === 'needs-manual-review'));
});

test('restores the one-decimal table precision lost by OCR while preserving raw text', () => {
  const result = proposeIngredientCandidates([
    'Thành phần món ăn Trọng lượng (g) Năng lượng (Kcal)',
    'Bún tươi 1950 2176',
    'Lạc rang 100 607',
    'Thịt bò thăn xào 670 1085',
  ]);

  assert.deepEqual(result.candidates.map(({ name, amount, sourceEnergyKcal, sourceAmountText, sourceEnergyKcalText }) => ({
    name, amount, sourceEnergyKcal, sourceAmountText, sourceEnergyKcalText,
  })), [
    { name: 'Bún tươi', amount: 195, sourceEnergyKcal: 217.6, sourceAmountText: '1950', sourceEnergyKcalText: '2176' },
    { name: 'Lạc rang', amount: 10, sourceEnergyKcal: 60.7, sourceAmountText: '100', sourceEnergyKcalText: '607' },
    { name: 'Thịt bò thăn xào', amount: 67, sourceEnergyKcal: 108.5, sourceAmountText: '670', sourceEnergyKcalText: '1085' },
  ]);
  assert.deepEqual(result.unparsedQuantityLines, []);
});

test('uses the table energy density to catch an omitted decimal that would make a dish physically implausible', () => {
  const result = proposeIngredientCandidates([
    'Thành phần món ăn Trọng lượng (g) Năng lượng (Kcal)',
    'Thịt xiên nướng (5 cái) 150 4433',
  ]);

  assert.equal(result.candidates[0].amount, 150);
  assert.equal(result.candidates[0].sourceEnergyKcal, 443.3);
  assert.equal(result.candidates[0].amountScale, 1);
  assert.equal(result.candidates[0].amountScaleReason, 'one-decimal-restoration-checked-against-energy-density');
});

test('separates adjacent ingredient rows that OCR merges into a single table line', () => {
  const result = proposeIngredientCandidates([
    'Trọng lượng (g) Năng lượng (Kcal)',
    'Bún tươi 1950 2176. Lạc rang 100 607',
  ]);

  assert.deepEqual(result.candidates.map(({ name, amount, sourceEnergyKcal }) => ({ name, amount, sourceEnergyKcal })), [
    { name: 'Bún tươi', amount: 195, sourceEnergyKcal: 217.6 },
    { name: 'Lạc rang', amount: 10, sourceEnergyKcal: 60.7 },
  ]);
  assert.deepEqual(result.unparsedQuantityLines, []);
});

test('joins table ingredient names, gram values, and energy split across OCR lines', () => {
  const result = proposeIngredientCandidates([
    '929.9 kcal',
    'Dưa chuột',
    'Nước chấm nem',
    'Thành phần món ăn',
    'Trọng lượng (g)',
    'Năng lượng (Kcal)',
    'Bún tươi', '448.0', '500.0',
    'Nước chấm nem', '288.0', '106.1',
    'Bánh đa nem', '27.0', '90.6',
    'Cà rốt', '40', '1.8',
    'Cua bể hấp', '22.0', '227',
    'Đu đủ xanh', '16.0', '4.9',
    'Tôm biển luộc', '8.0', '6.6',
  ]);

  assert.deepEqual(result.candidates.map(({ name, amount, sourceEnergyKcal }) => ({ name, amount, sourceEnergyKcal })), [
    { name: 'Bún tươi', amount: 448, sourceEnergyKcal: 500 },
    { name: 'Nước chấm nem', amount: 288, sourceEnergyKcal: 106.1 },
    { name: 'Bánh đa nem', amount: 27, sourceEnergyKcal: 90.6 },
    { name: 'Cà rốt', amount: 4, sourceEnergyKcal: 1.8 },
    { name: 'Cua bể hấp', amount: 22, sourceEnergyKcal: 22.7 },
    { name: 'Đu đủ xanh', amount: 16, sourceEnergyKcal: 4.9 },
    { name: 'Tôm biển luộc', amount: 8, sourceEnergyKcal: 6.6 },
  ]);
  assert.deepEqual(result.unparsedQuantityLines, []);
});

test('recognizes OCR-damaged Vietnamese and English gram-table headers', () => {
  const result = proposeIngredientCandidates([
    'ọng lượng (g) Năng lượng (Kcal)',
    'Weight (g)',
    'Energy (Kcal)',
    'Bánh mỳ', '79.0', '197.5',
    'Pate', '47.0', '1533',
  ]);

  assert.deepEqual(result.candidates.map(({ name, amount, sourceEnergyKcal }) => ({ name, amount, sourceEnergyKcal })), [
    { name: 'Bánh mỳ', amount: 79, sourceEnergyKcal: 197.5 },
    { name: 'Pate', amount: 47, sourceEnergyKcal: 153.3 },
  ]);
  assert.deepEqual(result.unparsedQuantityLines, []);
});

test('recognizes OCR-misspelled kcal headers and keeps table component energy for matching', () => {
  const result = proposeIngredientCandidates([
    'Trọng lượng (g) Năng lượng (Keal)',
    'Tương ớt/Chili sauce', '22.0', '8.9',
    'Dứa ta/Pineapple', '120.0', '38.9',
    'Nước sốt cà chua/Tomato sauces.', '22.0', '253',
    'Phô mai/Cheese.', '135.0', '5131',
    'Dăm bông lợn/Pork ham', '150.0', '4773',
    'Đế bánh/Pizza crust', '440.0', '963.7',
  ]);

  assert.deepEqual(result.candidates.map(({ name, amount, sourceEnergyKcal }) => ({ name, amount, sourceEnergyKcal })), [
    { name: 'Tương ớt/Chili sauce', amount: 22, sourceEnergyKcal: 8.9 },
    { name: 'Dứa ta/Pineapple', amount: 120, sourceEnergyKcal: 38.9 },
    { name: 'Nước sốt cà chua/Tomato sauces.', amount: 22, sourceEnergyKcal: 25.3 },
    { name: 'Phô mai/Cheese.', amount: 135, sourceEnergyKcal: 513.1 },
    { name: 'Dăm bông lợn/Pork ham', amount: 150, sourceEnergyKcal: 477.3 },
    { name: 'Đế bánh/Pizza crust', amount: 440, sourceEnergyKcal: 963.7 },
  ]);
  assert.deepEqual(result.unparsedQuantityLines, []);
});

test('pairs table cells that OCR moved ahead of their following ingredient names', () => {
  const result = proposeIngredientCandidates([
    'Trọng lượng (g) Năng lượng (Kcal)',
    'Bánh đa', '59.0', '204.6',
    'Cần ta', '19.0', '3.2',
    '7.0', '23.9', '6.0', '20.6',
    'Nấm hương',
    'Thịt lợn ba chỉ rán',
    'Thịt lợn ba chỉ', '7.0', '18.2',
  ]);

  assert.deepEqual(result.candidates.map(({ name, amount, sourceEnergyKcal }) => ({ name, amount, sourceEnergyKcal })), [
    { name: 'Bánh đa', amount: 59, sourceEnergyKcal: 204.6 },
    { name: 'Cần ta', amount: 19, sourceEnergyKcal: 3.2 },
    { name: 'Nấm hương', amount: 7, sourceEnergyKcal: 23.9 },
    { name: 'Thịt lợn ba chỉ rán', amount: 6, sourceEnergyKcal: 20.6 },
    { name: 'Thịt lợn ba chỉ', amount: 7, sourceEnergyKcal: 18.2 },
  ]);
  assert.deepEqual(result.unparsedQuantityLines, []);
});

test('restores a small set of clear OCR spellings while retaining their raw names', () => {
  const result = proposeIngredientCandidates([
    'Trọng lượng (g) Năng lượng (Kcal)',
    'Bề be luộc', '5.0', '4.1',
    'Quat chin', '13.0', '5.5',
    'Nudc dung + ca chua', '319.0', '39.0',
    'Hanh phi', '1.2', '2.2',
  ]);

  assert.deepEqual(result.candidates.map(({ name, ocrCandidateName }) => ({ name, ocrCandidateName })), [
    { name: 'Bề bề luộc', ocrCandidateName: 'Bề be luộc' },
    { name: 'Quất chín', ocrCandidateName: 'Quat chin' },
    { name: 'Nước dùng + cà chua', ocrCandidateName: 'Nudc dung + ca chua' },
    { name: 'Hành phi', ocrCandidateName: 'Hanh phi' },
  ]);
  assert.deepEqual(result.unparsedQuantityLines, []);
});

test('keeps count notes inside an ingredient name from blocking its gram amount', () => {
  const result = proposeIngredientCandidates([
    'Thành phần',
    '- Trứng vịt (2 quả): 120g',
    '- Hành lá: 3g',
  ]);

  assert.deepEqual(result.candidates.map(({ name, amount }) => ({ name, amount })), [
    { name: 'Trứng vịt', amount: 120 },
    { name: 'Hành lá', amount: 3 },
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

test('accepts LF and CRLF line-ending variants of identical JSON source bytes while rejecting content edits', () => {
  const rows = sourceRows();
  const lfBytes = Buffer.from(`${JSON.stringify(rows, null, 2)}\n`, 'utf8');
  const crlfBytes = Buffer.from(lfBytes.toString('utf8').replace(/\n/g, '\r\n'), 'utf8');
  const crlfEvidence = documentFor(rows, crlfBytes);
  const lfEvidence = documentFor(rows, lfBytes);

  assert.equal(validateNutritionEvidenceDataset(rows, crlfEvidence, { sourceBytes: lfBytes, requireComplete: true }).valid, true);
  assert.equal(validateNutritionEvidenceDataset(rows, lfEvidence, { sourceBytes: crlfBytes, requireComplete: true }).valid, true);

  const modifiedBytes = Buffer.from(lfBytes.toString('utf8').replace('SYN-1', 'SYN-9'), 'utf8');
  const modifiedResult = validateNutritionEvidenceDataset(rows, crlfEvidence, { sourceBytes: modifiedBytes, requireComplete: true });
  assert.equal(modifiedResult.valid, false);
  assert.ok(modifiedResult.errors.some(error => /snapshot hash/i.test(error)));
});
