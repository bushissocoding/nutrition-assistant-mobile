const { createHash } = require('node:crypto');
const { validateRecipeBasisEvidenceRecord } = require('./nutrition-basis');

const SOURCE_HOST = 'viendinhduong.vn';
const EXPLICIT_UNITS = ['kg', 'mg', 'ml', 'g', 'l', 'quả', 'cái', 'tô', 'bát', 'muỗng', 'thìa', 'nắm', 'lon', 'viên', 'chén', 'bịch'];
const INGREDIENT_LINE_PATTERN = new RegExp(`^\\s*(?:[-•–—*=]\\s*)?(?<name>.+?)\\s*(?::|：)?\\s*(?<amount>\\d+(?:[.,]\\d+)?)\\s*(?<unit>${EXPLICIT_UNITS.join('|')})[.,;]?\\s*$`, 'iu');
const UNIT_INFERRED_GRAM_LINE_PATTERN = /^\s*(?<marker>[-•–—*=]\s*)?(?<name>.+?)(?<separator>\s*(?::|：|;)\s*|\s+)(?<amount>\d+(?:[.,]\d+)?)\s*$/iu;
const NUTRIENT_LABELS = new Set([
  'nang luong', 'energy', 'protein', 'chat dam', 'dam', 'carbohydrate', 'glucid', 'chat bot duong',
  'fat', 'lipid', 'lipid', 'chat beo', 'fiber', 'xo', 'sodium', 'natri', 'calcium', 'canxi',
  'iron', 'sat', 'zinc', 'kem', 'cholesterol', 'vitamin a', 'vitamin c', 'beta caroten', 'kali',
]);
const SERVING_COUNT_UNITS = new Set(['qua', 'cai', 'to', 'bat', 'muong', 'thia', 'nam', 'lon', 'vien', 'chen', 'bich']);

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function matchesTextSnapshotSha256(bytes, expectedSha256) {
  if (typeof expectedSha256 !== 'string' || !expectedSha256) return false;
  if (expectedSha256 === sha256(bytes)) return true;
  const text = Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes);
  const lf = text.replace(/\r\n/g, '\n');
  if (expectedSha256 === sha256(Buffer.from(lf, 'utf8'))) return true;
  const crlf = lf.replace(/\n/g, '\r\n');
  return expectedSha256 === sha256(Buffer.from(crlf, 'utf8'));
}

function normalizeSearchLabel(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd').toLocaleLowerCase('vi').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

const OCR_INGREDIENT_CANONICAL_NAMES = new Map([
  ['be be luoc', 'Bề bề luộc'],
  ['quat chin', 'Quất chín'],
  ['nudc dung ca chua', 'Nước dùng + cà chua'],
  ['hanh phi', 'Hành phi'],
]);

function isNutrientLabel(value) {
  const normalized = normalizeSearchLabel(value);
  return [...NUTRIENT_LABELS].some(label => label === 'dam'
    ? normalized === label
    : normalized === label || normalized.startsWith(`${label} `));
}

function isIngredientSectionLabel(value) {
  return /^thanh phan(?: (?:mon an|dia))?$/u.test(normalizeSearchLabel(value));
}

function removeServingCountNotes(value) {
  return value.replace(/\s*\(\s*\d+(?:[.,]\d+)?\s*[\p{L}]+\s*\)/gu, note => {
    const unit = normalizeSearchLabel(note).replace(/[\d.,\s()]+/gu, '');
    return SERVING_COUNT_UNITS.has(unit) ? '' : note;
  }).trim().replace(/\s+/g, ' ');
}

function normalizeOcrIngredientLabel(value) {
  const originalName = String(value || '').trim().replace(/[:：,;]+$/g, '').replace(/\s+/g, ' ');
  const normalizedName = originalName.replace(/^8(?=[\p{L}])/u, 'Đ').replace(/^5(?=[\p{L}])/u, 'S');
  const name = OCR_INGREDIENT_CANONICAL_NAMES.get(normalizeSearchLabel(normalizedName)) || normalizedName;
  return { name, ...(name !== originalName ? { ocrCandidateName: originalName.normalize('NFC') } : {}) };
}

function hasGramWeightColumn(lines) {
  const normalized = normalizeSearchLabel(lines.map(line => typeof line === 'string' ? line : String(line?.text || '')).join(' '));
  const hasWeight = /(?:(?:trong|rong|ong|khoi)\s*luong|trongluong|weight)\s*\(?\s*(?:g|gam|gram)(?:\s|\)|$)/u.test(normalized);
  const hasEnergy = /(?:nang\s*luong|energy)/u.test(normalized);
  return hasWeight && hasEnergy;
}

function hasIngredientSection(lines) {
  const normalized = normalizeSearchLabel(lines.map(line => typeof line === 'string' ? line : String(line?.text || '')).join(' '));
  return /\bthanh phan\b/u.test(normalized);
}

function parseUnitInferredGramLine(text, line) {
  const match = UNIT_INFERRED_GRAM_LINE_PATTERN.exec(text);
  if (!match || (!match.groups.marker && !/[:：;]/u.test(match.groups.separator))) return null;
  const originalName = match.groups.name.trim().replace(/[:：,;]+$/g, '').replace(/\s+/g, ' ');
  const { name: normalizedName, ocrCandidateName } = normalizeOcrIngredientLabel(originalName);
  if (!normalizedName || isNutrientLabel(normalizedName) || isIngredientSectionLabel(normalizedName)
    || /\d/u.test(normalizedName) || !/[\p{L}\p{M}]{2}/u.test(normalizedName)) return null;
  const sourceAmountText = match.groups.amount;
  const rawAmount = Number(sourceAmountText.replace(',', '.'));
  const amountScale = /[.,]/u.test(sourceAmountText) ? 1 : 0.1;
  const amount = rawAmount * amountScale;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return {
    name: normalizedName.normalize('NFC'),
    ...(ocrCandidateName ? { ocrCandidateName } : {}),
    amount,
    unit: 'g',
    sourceText: text,
    sourceAmountText,
    amountScale,
    unitInferred: true,
    amountScaleReason: amountScale === 0.1
      ? 'implicit-gram-and-one-decimal-restoration-from-source-ingredient-section'
      : 'implicit-gram-unit-from-source-ingredient-section',
    confidence: typeof line === 'object' && Number.isFinite(line.confidence) ? line.confidence : null,
    reviewStatus: 'needs-manual-review',
  };
}

function parseGramTableCandidates(text, line) {
  const numbers = [...text.matchAll(/(?<![\p{L}\p{N}])\d+(?:[.,]\d+)?/gu)];
  const candidates = [];
  let cursor = 0;
  for (let index = 0; index + 1 < numbers.length;) {
    const firstNumber = numbers[index];
    const secondNumber = numbers[index + 1];
    const betweenValues = text.slice(firstNumber.index + firstNumber[0].length, secondNumber.index);
    const rawName = text.slice(cursor, firstNumber.index);
    const rawIngredientName = removeServingCountNotes(rawName.replace(/^[\s~_=|•–—*.,;:]+/u, '').trim().replace(/[:：,;]+$/g, '').replace(/\s+/g, ' '));
    const { name, ocrCandidateName } = normalizeOcrIngredientLabel(rawIngredientName);
    if (!/^\s*(?:g|gam)?\s*$/iu.test(betweenValues) || name.length < 2
      || !/[\p{L}\p{M}]/u.test(name) || /\d/u.test(name) || isNutrientLabel(name)) {
      cursor = firstNumber.index + firstNumber[0].length;
      index += 1;
      continue;
    }

    const amountHasExplicitUnit = /^\s*g\s*$/iu.test(betweenValues);
    const amountHasDecimal = /[.,]/u.test(firstNumber[0]);
    const energyHasDecimal = /[.,]/u.test(secondNumber[0]);
    const rawAmount = Number(firstNumber[0].replace(',', '.'));
    const rawEnergy = Number(secondNumber[0].replace(',', '.'));
    let amountScale = amountHasExplicitUnit || amountHasDecimal ? 1 : 0.1;
    let amount = rawAmount * amountScale;
    const sourceEnergyKcal = energyHasDecimal ? rawEnergy : rawEnergy / 10;
    const initialEnergyDensity = sourceEnergyKcal * 100 / amount;
    const amountScaleReason = amountScale === 0.1 && initialEnergyDensity > 900
      ? 'one-decimal-restoration-checked-against-energy-density' : null;
    if (amountScaleReason) {
      amount *= 10;
      amountScale = 1;
    }
    if (Number.isFinite(amount) && amount > 0 && Number.isFinite(sourceEnergyKcal) && sourceEnergyKcal > 0) {
      candidates.push({
        name: name.normalize('NFC'),
        ...(ocrCandidateName ? { ocrCandidateName } : {}),
        amount,
        unit: 'g',
        sourceAmountText: firstNumber[0],
        sourceEnergyKcal,
        sourceEnergyKcalText: secondNumber[0],
        amountScale,
        ...(amountScaleReason ? { amountScaleReason } : {}),
        sourceText: line?.sourceText || text.slice(cursor, secondNumber.index + secondNumber[0].length).trim(),
        confidence: typeof line === 'object' && Number.isFinite(line.confidence) ? line.confidence : null,
        reviewStatus: 'needs-manual-review',
      });
      cursor = secondNumber.index + secondNumber[0].length;
      index += 2;
    } else {
      cursor = firstNumber.index + firstNumber[0].length;
      index += 1;
    }
  }
  return candidates;
}

function isGramTableHeader(text) {
  const normalized = normalizeSearchLabel(text);
  return /(?:(?:trong|rong|ong|khoi) luong|trongluong|weight)\s*\(?\s*(?:g|gam|gram)\s*\)?/u.test(normalized);
}

function numericTableCell(line) {
  const text = typeof line === 'string' ? line : String(line?.text || '');
  const match = /^\s*(?<value>\d+(?:[.,]\d+)?)\s*(?:g|gam|kcal)?\s*[.,;:]?\s*$/iu.exec(text);
  return match ? { value: match.groups.value, text, confidence: line?.confidence } : null;
}

function isPossibleTableIngredientName(text) {
  const name = String(text || '').trim().replace(/^[\s~_=|•–—*.,;:]+|[.,;:]+$/gu, '').replace(/\s+/g, ' ');
  return name.length >= 2 && /[\p{L}\p{M}]{2}/u.test(name) && !/\d/u.test(name)
    && !isNutrientLabel(name) && !isIngredientSectionLabel(name)
    && !/^(?:trong luong|khoi luong|nang luong)$/u.test(normalizeSearchLabel(name));
}

function mergedGramTableRow(nameLine, amountCell, energyCell) {
  const name = typeof nameLine === 'string' ? nameLine : String(nameLine?.text || '');
  const confidences = [nameLine?.confidence, amountCell.confidence, energyCell.confidence].filter(Number.isFinite);
  return {
    text: `${name.trim()} ${amountCell.value} ${energyCell.value}`,
    sourceText: [name.trim(), amountCell.text, energyCell.text].join('\n').trim(),
    confidence: confidences.length ? Math.min(...confidences) : null,
  };
}

function joinSeparatedGramTableRows(lines) {
  const headerIndex = lines.findIndex(line => isGramTableHeader(typeof line === 'string' ? line : line?.text));
  if (headerIndex < 0) return lines;
  const merged = lines.slice(0, headerIndex + 1);
  const pendingPairs = [];
  for (let index = headerIndex + 1; index < lines.length;) {
    const line = lines[index];
    const text = typeof line === 'string' ? line : String(line?.text || '');
    const amount = numericTableCell(lines[index + 1]);
    const energy = numericTableCell(lines[index + 2]);
    const normalized = normalizeSearchLabel(text);
    const isColumnHeader = /^(?:trong luong|khoi luong|nang luong|weight|energy)(?: |$)/u.test(normalized);
    if (isPossibleTableIngredientName(text) && pendingPairs.length) {
      merged.push(mergedGramTableRow(line, ...pendingPairs.shift()));
      index += 1;
    } else if (isPossibleTableIngredientName(text) && amount && energy) {
      merged.push(mergedGramTableRow(line, amount, energy));
      index += 3;
    } else if (numericTableCell(line) && numericTableCell(lines[index + 1])) {
      pendingPairs.push([numericTableCell(line), numericTableCell(lines[index + 1])]);
      index += 2;
    } else {
      if (isColumnHeader) {
        merged.push(line);
        index += 1;
        continue;
      }
      merged.push(line);
      index += 1;
    }
  }
  return merged;
}

function isPotentialGramTableRow(text) {
  const amount = /(?<![\p{L}\p{N}])\d+(?:[.,]\d+)?/u.exec(text);
  if (!amount) return false;
  const name = text.slice(0, amount.index).replace(/^[\s~_=|•–—*-]+/u, '').trim();
  const trailing = text.slice(amount.index + amount[0].length).trim();
  return name.length >= 3 && /[\p{L}\p{M}]{2}/u.test(name) && !/\d/u.test(name)
    && (!trailing || /^(?:g|gam)$/iu.test(trailing));
}

function proposeIngredientCandidates(ocrLines) {
  const candidates = [];
  const unparsedQuantityLines = [];
  const sourceLines = (Array.isArray(ocrLines) ? ocrLines : typeof ocrLines === 'string' ? ocrLines.split(/\r?\n/) : [])
    .filter(line => (typeof line === 'string' ? line : String(line?.text || '')).trim());
  const lines = sourceLines.some(line => isGramTableHeader(typeof line === 'string' ? line : line?.text))
    ? joinSeparatedGramTableRows(sourceLines) : sourceLines;
  const hasGramWeight = hasGramWeightColumn(lines);
  const hasIngredients = hasIngredientSection(lines);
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
      const sourceName = match.groups.name.trim().replace(/[:：,;]+$/g, '').replace(/\s+/g, ' ');
      const originalName = removeServingCountNotes(sourceName);
      const { name, ocrCandidateName } = normalizeOcrIngredientLabel(originalName);
      if (!name || isNutrientLabel(name) || isIngredientSectionLabel(name)) continue;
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
        ...(ocrCandidateName ? { ocrCandidateName } : {}),
        amount,
        unit: match.groups.unit.toLocaleLowerCase('vi'),
        sourceText,
        confidence: typeof line === 'object' && Number.isFinite(line.confidence) ? line.confidence : null,
        reviewStatus: 'needs-manual-review',
      });
    } else if (hasGramWeight) {
      const tableCandidates = parseGramTableCandidates(text, line);
      if (tableCandidates.length) candidates.push(...tableCandidates);
      else if (isPotentialGramTableRow(text) && !isNutrientLabel(text.split(/[:：]/, 1)[0])) {
        unparsedQuantityLines.push({ text: sourceText, reason: 'quantity-or-unit-not-parsed' });
      }
    } else if (hasIngredients || /^\s*[-•–—*=]/u.test(text)) {
      const inferredGramCandidate = parseUnitInferredGramLine(text, line);
      if (inferredGramCandidate) candidates.push(inferredGramCandidate);
      else if (/\d/.test(text) && !isNutrientLabel(text.split(/[:：]/, 1)[0])) {
        unparsedQuantityLines.push({ text: sourceText, reason: 'quantity-or-unit-not-parsed' });
      }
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

  if (sourceBytes && !matchesTextSnapshotSha256(sourceBytes, evidenceDocument?.source?.nutritionSnapshotSha256)) {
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
