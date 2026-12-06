const { createHash } = require('node:crypto');
const { validateRecipeBasisEvidenceRecord } = require('./nutrition-basis');

const SOURCE_HOST = 'viendinhduong.vn';
const EXPLICIT_UNITS = ['kg', 'mg', 'ml', 'g', 'l', 'quả', 'cái', 'tô', 'bát', 'muỗng', 'thìa', 'nắm', 'lon', 'viên', 'chén', 'bịch'];
const INGREDIENT_LINE_PATTERN = new RegExp(`^\\s*(?:[-•–—*=]\\s*)?(?<name>.+?)\\s*(?::|：)?\\s*(?<amount>\\d+(?:[.,]\\d+)?)\\s*(?<unit>${EXPLICIT_UNITS.join('|')})[.,;]?\\s*$`, 'iu');
const NUTRIENT_LABELS = new Set([
  'nang luong', 'energy', 'protein', 'chat dam', 'dam', 'carbohydrate', 'glucid', 'chat bot duong',
  'fat', 'lipid', 'lipid', 'chat beo', 'fiber', 'xo', 'sodium', 'natri', 'calcium', 'canxi',
  'iron', 'sat', 'zinc', 'kem', 'cholesterol', 'vitamin a', 'vitamin c', 'beta caroten', 'kali',
]);

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function normalizeSearchLabel(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd').toLocaleLowerCase('vi').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function isNutrientLabel(value) {
  const normalized = normalizeSearchLabel(value);
  return [...NUTRIENT_LABELS].some(label => normalized === label || normalized.startsWith(`${label} `));
}

function proposeIngredientCandidates(ocrLines) {
  const candidates = [];
  const unparsedQuantityLines = [];
  const lines = Array.isArray(ocrLines) ? ocrLines : typeof ocrLines === 'string' ? ocrLines.split(/\r?\n/) : [];
  for (const line of lines) {
    const lineText = typeof line === 'string' ? line : String(line?.text || '');
    const segments = lineText.split(/\s+(?=[-•–—*=~]\s*[\p{L}])/u).map(value => value.trim()).filter(Boolean);
    for (const sourceText of segments) {
    const text = sourceText.trim();
    if (!text) continue;
    if (/\b\d+(?:[.,]\d+)?\s*(?:kcal|cal|kj)\b/i.test(text)
      || /^\d+\s*[.,]?\s*[^\p{L}\p{N}]*$/u.test(text)) continue;
    const match = INGREDIENT_LINE_PATTERN.exec(text);
    if (match) {
      const name = match.groups.name.trim().replace(/[:：,;]+$/g, '').replace(/\s+/g, ' ');
      if (!name || isNutrientLabel(name)) continue;
      if (/\d/u.test(name)) {
        unparsedQuantityLines.push({ text: sourceText, reason: 'quantity-or-unit-not-parsed' });
        continue;
      }
      const amount = Number(match.groups.amount.replace(',', '.'));
      if (!Number.isFinite(amount) || amount <= 0) {
        unparsedQuantityLines.push({ text: sourceText, reason: 'amount-is-not-positive-finite' });
        continue;
      }
      candidates.push({
        name: name.normalize('NFC'),
        amount,
        unit: match.groups.unit.toLocaleLowerCase('vi'),
        sourceText,
        confidence: typeof line === 'object' && Number.isFinite(line.confidence) ? line.confidence : null,
        reviewStatus: 'needs-manual-review',
      });
    } else if (/\d/.test(text) && !isNutrientLabel(text.split(/[:：]/, 1)[0])) {
      unparsedQuantityLines.push({ text: sourceText, reason: 'quantity-or-unit-not-parsed' });
    }
    }
  }
  return { candidates, unparsedQuantityLines };
}

function sourceImageUrl(row) {
  const reference = row?.image_url ?? row?.image;
  if (typeof reference !== 'string' || !reference.trim()) return null;
  try {
    const url = new URL(reference, `https://${SOURCE_HOST}`);
    if (url.protocol !== 'https:' || url.hostname !== SOURCE_HOST
      || !url.pathname.startsWith('/storage/app/uploads/public/')) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function validateNutritionEvidenceDataset(sourceRows, evidenceDocument, { sourceBytes, requireComplete = false } = {}) {
  const errors = [];
  if (!Array.isArray(sourceRows)) return { valid: false, errors: ['nutrition source rows must be an array.'], counts: {} };
  const evidenceRows = evidenceDocument?.records;
  if (!Array.isArray(evidenceRows)) return { valid: false, errors: ['evidence document records must be an array.'], counts: {} };

  if (sourceBytes && evidenceDocument?.source?.nutritionSnapshotSha256 !== sha256(sourceBytes)) {
    errors.push('evidence document snapshot hash does not match the supplied nutrition source bytes.');
  }

  const sourceByRow = new Map();
  const sourceIdCounts = new Map();
  sourceRows.forEach((row, index) => {
    const sourceRow = index + 1;
    const id = String(row?._id || '');
    if (!id) errors.push(`nutrition source row ${sourceRow} has no source record ID.`);
    else sourceIdCounts.set(id, (sourceIdCounts.get(id) || 0) + 1);
    sourceByRow.set(sourceRow, { row, index });
  });

  const evidenceByRow = new Map();
  for (const evidence of evidenceRows) {
    const id = String(evidence?.sourceRecordId || '');
    const sourceRow = evidence?.sourceRow;
    if (!Number.isInteger(sourceRow) || sourceRow < 1) {
      errors.push(`evidence record ${id || '(unknown)'} has no valid sourceRow.`);
      continue;
    }
    if (evidenceByRow.has(sourceRow)) {
      errors.push(`evidence sourceRow ${sourceRow} is duplicated.`);
      continue;
    }
    evidenceByRow.set(sourceRow, evidence);
    if (!id) errors.push(`evidence sourceRow ${sourceRow} has no sourceRecordId.`);
    const source = sourceByRow.get(sourceRow);
    if (!source) {
      errors.push(`evidence sourceRow ${sourceRow} has no nutrition source row.`);
      continue;
    }

    const prefix = `${source.row.code || id}`;
    if (id !== String(source.row._id || '')) errors.push(`${prefix}: sourceRecordId does not match sourceRow ${sourceRow}.`);
    if (String(evidence.sourceCode || '') !== String(source.row.code || '')) errors.push(`${prefix}: sourceCode does not match the nutrition snapshot.`);
    if (evidence.sourceRow !== source.index + 1) errors.push(`${prefix}: sourceRow does not match the nutrition snapshot.`);
    const expectedImageUrl = sourceImageUrl(source.row);
    if (expectedImageUrl === undefined) errors.push(`${prefix}: nutrition snapshot image URL is outside the registered source path.`);
    else if ((evidence.sourceImageUrl ?? null) !== expectedImageUrl) errors.push(`${prefix}: sourceImageUrl does not match the nutrition snapshot.`);
    const expectedNutrientHash = sha256(Buffer.from(JSON.stringify(source.row.nutritional_components ?? null)));
    if (evidence.sourceNutrientComponentsSha256 !== expectedNutrientHash) errors.push(`${prefix}: source nutrient component hash changed or is missing.`);

    const recordValidation = validateRecipeBasisEvidenceRecord(evidence);
    for (const issue of recordValidation.errors) errors.push(`${prefix}: ${issue}`);
  }

  if (requireComplete) {
    for (const sourceRow of sourceByRow.keys()) if (!evidenceByRow.has(sourceRow)) errors.push(`nutrition source row ${sourceRow} has no evidence status.`);
  }

  const reviewStatuses = {};
  for (const record of evidenceRows) {
    const key = record?.reviewStatus || 'missing-status';
    reviewStatuses[key] = (reviewStatuses[key] || 0) + 1;
  }
  return {
    valid: errors.length === 0,
    errors,
    counts: {
      sourceRows: sourceRows.length,
      evidenceRows: evidenceRows.length,
      matchedSourceRows: [...evidenceByRow.keys()].filter(sourceRow => sourceByRow.has(sourceRow)).length,
      duplicateSourceRecordIds: [...sourceIdCounts.values()].reduce((count, occurrences) => count + Math.max(0, occurrences - 1), 0),
      reviewStatuses,
    },
  };
}

module.exports = { proposeIngredientCandidates, validateNutritionEvidenceDataset };
