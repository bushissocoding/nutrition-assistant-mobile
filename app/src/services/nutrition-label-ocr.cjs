const MAX_LABEL_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_OCR_TEXT_LENGTH = 100_000;
const MAX_OCR_LINES = 1000;
const MIN_GRAM_AMOUNT = 0.001;
const MAX_GRAM_AMOUNT = 5000;
const NUTRIENT_KEYS = ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG', 'fiberG', 'sodiumMg'];
const NUTRIENT_MAX_PER_100G = {
  energyKcal: 1000,
  proteinG: 100,
  carbohydrateG: 100,
  fatG: 100,
  fiberG: 100,
  sodiumMg: 100000,
};
const LABELS = [
  { key: 'energyKcal', unit: 'kcal', pattern: '(?:calories?|energy|gia\\s*tri\\s*nang\\s*luong|nang\\s*luong|calo)' },
  { key: 'proteinG', unit: 'g', pattern: '(?:ham\\s*luong\\s*(?:chat\\s*)?dam|chat\\s*dam|protein|protit|protid|dam)' },
  { key: 'carbohydrateG', unit: 'g', pattern: '(?:total\\s+carbohydrates?|carbohydrates?|carbohydrat|cacbohydrat|total\\s+carbs?|carbs?|glucid|gluxit|tong\\s+carbohydrates?|ham\\s*luong\\s*carbohydrates?|chat\\s*bot\\s*duong|duong\\s*bot|hydrat\\s*cacbon)' },
  { key: 'fatG', unit: 'g', pattern: '(?:total\\s+(?:fat|lipid)|ham\\s*luong\\s*(?:chat\\s*)?beo|chat\\s*beo\\s*tong(?:\\s*so)?|total\\s+fat|chat\\s*beo|fat|lipid|lipit)' },
  { key: 'fiberG', unit: 'g', pattern: '(?:dietary\\s+fib(?:er|re)|total\\s+fib(?:er|re)|chat\\s*xo(?:\\s*(?:thuc\\s*pham|tieu\\s*hoa))?|fib(?:er|re))' },
  { key: 'sodiumMg', unit: 'mg', pattern: '(?:ham\\s*luong\\s*natri|sodium|natri)' },
];
const LEADING_BULLET_PATTERN = '^\\s*(?:[•*–—-]|\\d+[.)])\\s*';
const SUB_FAT_PATTERN = /^(?:[•*–—-]|\d+[.)])?\s*(?:(?:saturated|trans|unsaturated|monounsaturated|polyunsaturated)\s+fat\b|(?:chat\s*)?beo\s*(?:bao\s*hoa|chuyen\s*hoa|khong\s*bao\s*hoa)\b)/i;
const SUB_NUTRIENT_EXCLUSION_PATTERN = /\b(?:saturated|trans|unsaturated|monounsaturated|polyunsaturated|bao\s*hoa|chuyen\s*hoa|added\s+sugars?|includes?\b|sugars?\b|duong\s+(?:tong|bo\s*sung)|trong\s+do)\b/i;
const DAILY_DIET_FOOTNOTE_PATTERN = /(?:2[.,]?000\s*kcal.*(?:day|daily|diet|advice|ngay|khuyen|che\s*do))|(?:(?:based\s+on|tren|theo)\s*(?:a\s*|che\s*do\s*an\s*)?2[.,]?000\s*kcal)/i;
const BILINGUAL_ALIAS_PATTERN = /^\s*(?:\/|\||-|–|—)\s*(?:calories?|energy|gia\s*tri\s*nang\s*luong|nang\s*luong|calo|protein|protit|protid|ham\s*luong\s*(?:chat\s*)?dam|chat\s*dam|dam|total\s+carbohydrates?|carbohydrates?|carbohydrat|cacbohydrat|total\s+carbs?|carbs?|glucid|gluxit|tong\s+carbohydrates?|chat\s*bot\s*duong|duong\s*bot|hydrat\s*cacbon|total\s+(?:fat|lipid)|chat\s*beo\s*tong(?:\s*so)?|chat\s*beo|fat|lipid|lipit|dietary\s+fib(?:er|re)|total\s+fib(?:er|re)|chat\s*xo(?:\s*(?:thuc\s*pham|tieu\s*hoa))?|fib(?:er|re)|sodium|natri)(?=$|[\s/:=.(\-–—|\d])/i;
const BASE64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let index = 0; index < alphabet.length; index += 1) {
    table[alphabet.charCodeAt(index)] = index;
  }
  table['-'.charCodeAt(0)] = 62;
  table['_'.charCodeAt(0)] = 63;
  return table;
})();

function decodeBase64ToBytes(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  let mimeType = '';
  let payload = trimmed;
  const dataUriMatch = /^data:([^;,]+)?(?:;[^;,=]+=[^;,]*)*;base64,([\s\S]*)$/i.exec(trimmed);
  if (dataUriMatch) {
    const rawMime = (dataUriMatch[1] || '').trim().toLowerCase();
    if (/^image\/(?:jpeg|jpg|png|webp)$/.test(rawMime)) {
      mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    }
    payload = dataUriMatch[2];
  } else if (/^data:/i.test(trimmed)) {
    return null;
  }
  const clean = payload.replace(/\s+/g, '');
  if (!clean || clean.length % 4 === 1) return null;
  const padded = clean.length % 4 === 0 ? clean : clean.padEnd(clean.length + (4 - (clean.length % 4)), '=');
  const padding = padded.endsWith('==') ? 2 : padded.endsWith('=') ? 1 : 0;
  const byteLength = (padded.length / 4) * 3 - padding;
  if (byteLength <= 0) return null;
  if (byteLength > MAX_LABEL_SOURCE_BYTES) {
    const error = new Error('Ảnh vượt quá giới hạn 8 MB. Hãy chụp gần hơn hoặc chọn ảnh nhỏ hơn.');
    error.code = 'LABEL_IMAGE_TOO_LARGE';
    throw error;
  }
  const bytes = new Uint8Array(byteLength);
  let out = 0;
  for (let index = 0; index < padded.length; index += 4) {
    const c0 = padded.charCodeAt(index);
    const c1 = padded.charCodeAt(index + 1);
    const c2 = padded.charCodeAt(index + 2);
    const c3 = padded.charCodeAt(index + 3);
    const isLast = index + 4 === padded.length;
    const v0 = c0 < 128 ? BASE64_LOOKUP[c0] : -1;
    const v1 = c1 < 128 ? BASE64_LOOKUP[c1] : -1;
    const pad2 = isLast && c2 === 61;
    const pad3 = isLast && c3 === 61;
    if (pad2 && !pad3) return null;
    const v2 = pad2 ? 0 : (c2 < 128 ? BASE64_LOOKUP[c2] : -1);
    const v3 = pad3 ? 0 : (c3 < 128 ? BASE64_LOOKUP[c3] : -1);
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) return null;
    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (out < byteLength) bytes[out++] = (triple >> 16) & 0xff;
    if (out < byteLength) bytes[out++] = (triple >> 8) & 0xff;
    if (out < byteLength) bytes[out++] = triple & 0xff;
  }
  return { bytes, mimeType };
}

function foldVietnamese(value) {
  return String(value ?? '')
    .normalize('NFC')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, ch => (ch === 'Đ' ? 'D' : 'd'));
}

function normalizeOcrHeadingText(value) {
  return foldVietnamese(value)
    .replace(/(?<![a-z])(?:[li1|]{1,2}[iu1l|]|[li1|]u)['’`()*~-]{0,2}(?:o|\([js]|0)[nvh]?g\b/gi, 'luong')
    .replace(/\bd(?:u|[li1|]{1,2})['’`()*~-]{0,2}(?:o|\([js]|0)[nvh]?g\b/gi, 'duong')
    .replace(/\bch[64]t\b/gi, 'chat')
    .replace(/\bn[46]ng\b/gi, 'nang')
    .replace(/\bkh[60]i\b/gi, 'khoi')
    .replace(/\bth[46a]nh\s*ph[46a]n\b/gi, 'thanh phan')
    .replace(/\bkh[46a]u\s*ph[46a]n\b/gi, 'khau phan');
}

function parseNumber(value) {
  let normalized = String(value ?? '').trim();
  if (!normalized) return null;
  if (normalized.includes(',') && normalized.includes('.')) {
    normalized = normalized.lastIndexOf(',') > normalized.lastIndexOf('.')
      ? normalized.replace(/\./g, '').replace(',', '.')
      : normalized.replace(/,/g, '');
  } else if (/^[1-9]\d{0,2}(?:,\d{3})+$/.test(normalized)) normalized = normalized.replace(/,/g, '');
  else normalized = normalized.replace(',', '.');
  const number = Number(normalized);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function parseLabelDecimalInput(value) {
  const normalized = `${value ?? ''}`.trim().replace(',', '.');
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

function toGrams(value, unit) {
  const amount = parseNumber(value);
  const factor = { g: 1, kg: 1000, mg: 0.001, oz: 28.3495, lb: 453.592 }[unit.toLowerCase()];
  return amount === null || !factor ? null : Math.round(amount * factor * 1000) / 1000;
}

function convertNutrientAmount(key, amount, rawUnit, defaultUnit) {
  if (amount === null) return null;
  const unit = (rawUnit || defaultUnit).toLowerCase();
  if (key === 'energyKcal') {
    if (unit === 'kj') return Math.round(amount / 4.184 * 10) / 10;
    return ['kcal', 'cal', 'calorie', 'calories'].includes(unit) ? amount : null;
  }
  if (key === 'sodiumMg') {
    if (unit === 'g') return Math.round(amount * 1000 * 1000) / 1000;
    return unit === 'mg' ? amount : null;
  }
  if (unit === 'mg') return amount / 1000;
  return unit === 'g' ? amount : null;
}

const THRESHOLD_PREFIX_PATTERN = /^(?:<=|[<>≤]|less\s+than\b|duoi\b|it\s+hon\b)\s*/i;
const VALUE_WITH_OPTIONAL_UNIT_PATTERN = /^(\d+(?:[.,]\d+)?)(?:\s*(kcal|kj|calories?|cal|mg|g|mcg|ug|µg|μg)(?=$|[\s)/,;:%|\-–—]))?/i;

function normalizeOcrZeroPrefix(value) {
  return value.replace(/^[Oo](?=\s*(?:kcal|kj|calories?|cal|mg|g)(?=$|[\s)/,;:%|]))/, '0');
}

function cleanValueSegment(value) {
  const trimmed = String(value ?? '').replace(/^\s*[:=.\-–—|]*\s*/, '');
  const withoutThreshold = trimmed.replace(THRESHOLD_PREFIX_PATTERN, '');
  return normalizeOcrZeroPrefix(withoutThreshold);
}

function stripHeadingModifiers(text) {
  let rest = text;
  let parenUnit = null;
  for (let step = 0; step < 5; step += 1) {
    const aliasMatch = BILINGUAL_ALIAS_PATTERN.exec(rest);
    if (aliasMatch) {
      rest = rest.slice(aliasMatch[0].length);
      continue;
    }
    const parenMatch = /^\s*\(([^)\d]{1,40})\)/.exec(rest);
    if (parenMatch) {
      const inner = parenMatch[1].trim();
      const unitOnly = /^(kcal|kj|cal|mg|g)$/i.exec(inner);
      if (unitOnly) parenUnit = unitOnly[1].toLowerCase();
      rest = rest.slice(parenMatch[0].length);
      continue;
    }
    const unitColumnMatch = /^\s*[:=|]?\s*(kcal|kj|cal|mg|g)(?=\s*(?:[:=|]\s*)?(?:<=|[<>≤]|\d|[Oo]\s*(?:kcal|kj|cal|mg|g)\b|$))/i.exec(rest);
    if (unitColumnMatch) {
      parenUnit = unitColumnMatch[1].toLowerCase();
      rest = rest.slice(unitColumnMatch[0].length);
      continue;
    }
    break;
  }
  rest = cleanValueSegment(rest);
  return { rest, parenUnit };
}

function parseSingleColumnValue(segment, definition, parenUnit) {
  const cleaned = cleanValueSegment(segment);
  if (!cleaned || !/^\d/.test(cleaned)) return null;
  if (/^\d+(?:[.,]\d+)?\s*%/.test(cleaned)) return null;
  if (definition.key === 'energyKcal') {
    const kjThenKcal = /^\d+(?:[.,]\d+)?\s*kj\s*(?:\/|\(|-)?\s*(\d+(?:[.,]\d+)?)\s*kcal(?=$|[\s)/,;:|])/i.exec(cleaned);
    if (kjThenKcal) {
      const kcal = parseNumber(kjThenKcal[1]);
      if (kcal !== null) return kcal;
    }
    const leadingKcal = /^(\d+(?:[.,]\d+)?)\s*kcal(?=$|[\s)/,;:|])/i.exec(cleaned);
    if (leadingKcal) {
      const kcal = parseNumber(leadingKcal[1]);
      if (kcal !== null) return kcal;
    }
  }
  const match = VALUE_WITH_OPTIONAL_UNIT_PATTERN.exec(cleaned);
  if (!match) return null;
  const amount = parseNumber(match[1]);
  return convertNutrientAmount(definition.key, amount, match[2] || parenUnit, definition.unit);
}

function extractColumnValues(rest, definition, parenUnit) {
  if (rest.includes('|')) {
    const values = [];
    for (const part of rest.split('|')) {
      const parsed = parseSingleColumnValue(part, definition, parenUnit);
      if (parsed !== null) values.push(parsed);
    }
    return values;
  }
  const values = [];
  const tokenPattern = /(?:<=|[<>≤]\s*)?(\d+(?:[.,]\d+)?)(?:\s*(kcal|kj|calories?|cal|mg|g|mcg|ug|µg|μg|%)(?=$|[\s)/,;:%|\-–—]))?/gi;
  let match;
  while ((match = tokenPattern.exec(rest)) !== null) {
    const unit = match[2] || '';
    if (unit === '%') continue;
    const afterToken = rest.slice(match.index + match[0].length);
    if (!unit && /^\s*%/.test(afterToken)) continue;
    if (definition.key === 'energyKcal' && unit.toLowerCase() === 'kj') {
      const pairedKcal = /^\s*(?:\/|\(|-)?\s*(\d+(?:[.,]\d+)?)\s*kcal(?=$|[\s)/,;:|])/i.exec(afterToken);
      if (pairedKcal) {
        const kcal = parseNumber(pairedKcal[1]);
        if (kcal !== null) values.push(kcal);
        tokenPattern.lastIndex = match.index + match[0].length + pairedKcal[0].length;
        continue;
      }
    }
    if (!unit && !parenUnit && definition.key !== 'energyKcal') continue;
    const converted = convertNutrientAmount(definition.key, parseNumber(match[1]), unit || parenUnit, definition.unit);
    if (converted !== null) values.push(converted);
  }
  return values;
}

function matchNutrientHeading(normalizedLine, definition) {
  if (definition.key === 'fatG' && SUB_FAT_PATTERN.test(normalizedLine.trim())) return null;
  const primary = new RegExp(`(?:${LEADING_BULLET_PATTERN}|^\\s*)(?:${definition.pattern})(?=$|[\\s/:=.(\\-–—|])`, 'i').exec(normalizedLine);
  if (primary) return primary;
  if (SUB_NUTRIENT_EXCLUSION_PATTERN.test(normalizedLine)) return null;
  return new RegExp(`^[^\\d/:=()]{1,35}(?:\\/|\\()\\s*(?:${definition.pattern})\\s*\\)?(?=$|[\\s/:=.(\\-–—|])`, 'i').exec(normalizedLine);
}

function matchHeadingOnly(line, definition) {
  const normalized = normalizeOcrHeadingText(line);
  const headingMatch = matchNutrientHeading(normalized, definition);
  if (!headingMatch) return null;
  const { rest, parenUnit } = stripHeadingModifiers(normalized.slice(headingMatch[0].length));
  return rest === '' ? { parenUnit } : null;
}

function parseNutrientLine(line, definition, { preferSecondColumn = false } = {}) {
  const normalized = normalizeOcrHeadingText(line);
  const headingMatch = matchNutrientHeading(normalized, definition);
  if (!headingMatch) return null;
  const { rest, parenUnit } = stripHeadingModifiers(normalized.slice(headingMatch[0].length));
  if (!rest || !/^\d/.test(rest)) return null;
  if (preferSecondColumn) {
    const columnValues = extractColumnValues(rest, definition, parenUnit);
    if (columnValues.length >= 2) return columnValues[1];
    if (columnValues.length === 1) return columnValues[0];
  }
  return parseSingleColumnValue(rest, definition, parenUnit);
}

function parseSplitValueLine(line, definition, parenUnit, { preferSecondColumn = false } = {}) {
  const normalized = normalizeOcrHeadingText(line).trim();
  const trimmed = cleanValueSegment(normalized);
  if (!trimmed || !/^\d/.test(trimmed)) return null;
  if (preferSecondColumn) {
    const columnValues = extractColumnValues(trimmed, definition, parenUnit);
    if (columnValues.length >= 2) return columnValues[1];
  }
  if (definition.key === 'energyKcal') {
    const kjThenKcal = /^\d+(?:[.,]\d+)?\s*kj\s*(?:\/|\(|-)?\s*(\d+(?:[.,]\d+)?)\s*kcal(?=$|[\s)/,;:|])/i.exec(trimmed);
    if (kjThenKcal) {
      const kcal = parseNumber(kjThenKcal[1]);
      if (kcal !== null) return kcal;
    }
    const explicitKcal = /(\d+(?:[.,]\d+)?)\s*kcal(?=$|[\s)/,;:|])/i.exec(trimmed);
    if (explicitKcal) {
      const kcal = parseNumber(explicitKcal[1]);
      if (kcal !== null) return kcal;
    }
    const match = /^(\d+(?:[.,]\d+)?)\s*(kcal|kj|calories?|cal)?(?:\s+\d+(?:[.,]\d+)?\s*%)?$/i.exec(trimmed);
    if (!match) return null;
    return convertNutrientAmount(definition.key, parseNumber(match[1]), match[2] || parenUnit, definition.unit);
  }
  const match = /^(\d+(?:[.,]\d+)?)\s*(g|mg)?(?:\s+\d+(?:[.,]\d+)?\s*%)?$/i.exec(trimmed);
  if (match && (match[2] || parenUnit)) {
    return convertNutrientAmount(definition.key, parseNumber(match[1]), match[2] || parenUnit, definition.unit);
  }
  if (definition.unit === 'g') {
    const ocrNineMatch = /^(\d+(?:[.,]\d+)?)\s+9(?:\s+\d+(?:[.,]\d+)?\s*%)?$/.exec(trimmed);
    if (ocrNineMatch) {
      return convertNutrientAmount(definition.key, parseNumber(ocrNineMatch[1]), 'g', definition.unit);
    }
  }
  return null;
}

function extractFallbackEnergyKcal(lines, { preferSecondColumn = false } = {}) {
  for (const line of lines) {
    const normalized = normalizeOcrHeadingText(line);
    if (DAILY_DIET_FOOTNOTE_PATTERN.test(normalized)) continue;
    const matches = [...normalized.matchAll(/(?:^|[\s:=(\-|])(\d+(?:[.,]\d+)?)\s*kcal(?=$|[\s)/,;:|])/gi)];
    if (!matches.length) continue;
    const chosen = preferSecondColumn && matches.length >= 2 ? matches[1] : matches[0];
    const kcal = parseNumber(chosen[1]);
    if (kcal !== null && kcal >= 0 && kcal <= NUTRIENT_MAX_PER_100G.energyKcal) {
      return kcal;
    }
  }
  return null;
}

function extractNutrientsFromLines(lines, nutrients, options = {}) {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    let matched = false;
    for (const definition of LABELS) {
      if (nutrients[definition.key] !== null) continue;
      const value = parseNutrientLine(line, definition, options);
      if (value !== null) {
        nutrients[definition.key] = value;
        matched = true;
        break;
      }
    }
    if (matched || index + 1 >= lines.length) continue;
    for (const definition of LABELS) {
      if (nutrients[definition.key] !== null) continue;
      const heading = matchHeadingOnly(line, definition);
      if (!heading) continue;
      const value = parseSplitValueLine(lines[index + 1], definition, heading.parenUnit, options);
      if (value !== null) {
        nutrients[definition.key] = value;
        index += 1;
        break;
      }
    }
  }
}

function reconstructOcrLines(blocks) {
  if (!Array.isArray(blocks) || blocks.length === 0) return [];
  const items = [];
  for (const block of blocks) {
    const blockLines = Array.isArray(block?.lines) ? block.lines : [];
    for (const line of blockLines) {
      if (items.length >= MAX_OCR_LINES) break;
      const text = typeof line?.text === 'string' ? line.text.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
      const bounds = line?.bounds;
      if (!text || !bounds
        || !Number.isFinite(bounds.x) || !Number.isFinite(bounds.y)
        || !Number.isFinite(bounds.width) || !Number.isFinite(bounds.height)
        || bounds.width < 0 || bounds.height < 0) continue;
      items.push({
        text,
        x: bounds.x,
        xEnd: bounds.x + bounds.width,
        cy: bounds.y + bounds.height / 2,
        height: bounds.height,
      });
    }
    if (items.length >= MAX_OCR_LINES) break;
  }
  if (!items.length) return [];
  items.sort((left, right) => left.cy - right.cy || left.x - right.x);
  const rows = [];
  for (const item of items) {
    let targetRow = null;
    let smallestDelta = Infinity;
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      const row = rows[index];
      const tolerance = Math.max(0.012, ((row.avgHeight + item.height) / 2) * 0.6);
      const delta = Math.abs(item.cy - row.cy);
      if (delta > tolerance) {
        if (item.cy - row.cy > 0.1) break;
        continue;
      }
      const overlaps = row.cells.some(cell => Math.min(item.xEnd, cell.xEnd) - Math.max(item.x, cell.x) > 0.02);
      if (!overlaps && delta < smallestDelta) {
        smallestDelta = delta;
        targetRow = row;
      }
    }
    if (targetRow) {
      const count = targetRow.cells.length;
      targetRow.cy = (targetRow.cy * count + item.cy) / (count + 1);
      targetRow.avgHeight = (targetRow.avgHeight * count + item.height) / (count + 1);
      targetRow.cells.push(item);
    } else {
      rows.push({ cy: item.cy, avgHeight: item.height, cells: [item] });
    }
  }
  rows.sort((left, right) => left.cy - right.cy);
  return rows
    .slice(0, MAX_OCR_LINES)
    .map(row => row.cells.sort((left, right) => left.x - right.x).map(cell => cell.text).join(' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const NON_INGREDIENT_SECTION_PATTERN = /^(?:[•*–—-]|\d+[.)])?\s*(?:nutrition\s+facts|nutritional\s+information|nutrition\s+information|bang\s*(?:thong\s*tin|thanh\s*phan|gia\s*tri)\s*dinh\s*duong|thong\s*tin\s*dinh\s*duong|gia\s*tri\s*dinh\s*duong|thanh\s*phan\s*dinh\s*duong|ham\s*luong\s*dinh\s*duong|trung\s*binh\s*trong|%\s*(?:gia\s*tri|daily\s*value)|daily\s*value|allergen(?:s)?|contains|may\s+contain|canh\s*bao|thong\s*tin\s*canh\s*bao|storage|directions|bao\s*quan|huong\s*dan(?:\s*su\s*dung|\s*bao\s*quan)?|nsx|hsd|ngay\s*san\s*xuat|han\s*su\s*dung|xuat\s*xu|san\s*xuat\s*tai|chiu\s*trach\s*nhiem|serving\s*size|amount\s+per\s+serving|per\s+100|per\s+serving|tren\s+100|trong\s+100|moi\s+100|net\s*(?:weight|wt\.?|content|vol(?:ume)?)?|khoi\s*luong(?:\s*tinh)?|tinh\s*luong|kl\s*tinh|the\s*tich(?:\s*thuc)?|thuc\s*tich|dung\s*tich|khau\s*phan|thanh\s*phan|ingredients?)(?=\s|[:=/(\-–—|]|$)/i;
const SUB_NUTRIENT_TABLE_LINE_PATTERN = /^(?:[•*–—-]|\d+[.)])?\s*(?:(?:saturated|trans|unsaturated|monounsaturated|polyunsaturated)\s+fat|(?:chat\s*)?beo\s*(?:bao\s*hoa|chuyen\s*hoa|khong\s*bao\s*hoa)|cholesterol|total\s+sugars?|added\s+sugars?|includes?\s+\d|sugars?|duong\s*(?:tong|bo\s*sung)?|vitamin\s+[a-z0-9]+|calcium|canxi|iron|sat|potassium|kali|salt|muoi)(?:\s*\([^)\d]{1,30}\))?\s*(?:[:=/(\-–—|]|\s)*(?:<=|[<>≤]\s*)?\d/i;
const EXTRA_NON_PRODUCT_HEADING_PATTERN = /^(?:[•*–—-]|\d+[.)])?\s*(?:cholesterol|total\s+sugars?|added\s+sugars?|sugars?|includes?\b|vitamin\s+[a-z0-9]+|calcium|canxi|potassium|kali|salt|muoi)(?=\s|[:=/(\-–—|]|$)/i;

function isNutrientRowLine(line) {
  const normalized = normalizeOcrHeadingText(line).trim();
  if (SUB_NUTRIENT_TABLE_LINE_PATTERN.test(normalized)) return true;
  return LABELS.some(definition => parseNutrientLine(line, definition) !== null || matchHeadingOnly(line, definition) !== null);
}

function isNonIngredientSectionLine(line) {
  const normalized = normalizeOcrHeadingText(line).trim();
  return NON_INGREDIENT_SECTION_PATTERN.test(normalized) || isNutrientRowLine(line);
}

function isNonProductNameLine(line) {
  const trimmed = line.trim();
  if (!trimmed || /^[*%]/.test(trimmed)) return true;
  const normalized = normalizeOcrHeadingText(trimmed);
  return isNonIngredientSectionLine(line)
    || DAILY_DIET_FOOTNOTE_PATTERN.test(normalized)
    || SUB_FAT_PATTERN.test(normalized)
    || EXTRA_NON_PRODUCT_HEADING_PATTERN.test(normalized);
}

function parseIngredients(lines) {
  const start = lines.findIndex(line => /^(?:ingredients?|thanh\s*phan)(?!\s*dinh\s*duong)\b/i.test(normalizeOcrHeadingText(line).trim()));
  if (start < 0) return '';
  const trimmedFirst = lines[start].normalize('NFC').trim();
  const normalizedFirst = normalizeOcrHeadingText(trimmedFirst);
  const prefixMatch = /^(?:ingredients?|thanh\s*phan)(?:\s*(?:\/|\()\s*(?:ingredients?|thanh\s*phan|[^)]{1,40})\s*\)?)?\s*[:=\-]?\s*/i.exec(normalizedFirst);
  const firstLine = prefixMatch && normalizedFirst.length === trimmedFirst.length
    ? trimmedFirst.slice(prefixMatch[0].length)
    : trimmedFirst.replace(/^(?:ingredients?|th[aàáảãạ46]nh\s*ph[aầấẩẫậ46]n)(?:\s*(?:\/|\()\s*(?:ingredients?|th[aàáảãạ46]nh\s*ph[aầấẩẫậ46]n|[^)]{1,40})\s*\)?)?\s*[:=\-]?\s*/i, '');
  const values = firstLine ? [firstLine] : [];
  for (let index = start + 1; index < lines.length && values.join(' ').length < 2000; index += 1) {
    const line = lines[index].trim();
    if (!line || isNonIngredientSectionLine(line)) break;
    values.push(line);
  }
  return values.join(' ').replace(/\s+/g, ' ').slice(0, 2000).trim();
}

function findNetWeight(lines) {
  const startPattern = /^(?:net\s*(?:weight|wt\.?|content)?|khoi\s*luong\s*tinh|tinh\s*luong|kl\s*tinh|khoi\s*luong)(?:\s*(?:\/|\()\s*(?:net\s*(?:weight|wt\.?|content)?|khoi\s*luong\s*tinh|tinh\s*luong|kl\s*tinh)\s*\)?)?\s*[:=\-]?\s*(\d+(?:[.,]\d+)?)\s*(kg|g|mg|oz|lb)(?=$|[\s).,;:])/i;
  for (const line of lines) {
    const match = startPattern.exec(normalizeOcrHeadingText(line).trim());
    if (match) return toGrams(match[1], match[2]);
  }
  const inlinePattern = /(?:^|[\s.;:,])(?:net\s*(?:weight|wt\.?|content)|khoi\s*luong\s*tinh|tinh\s*luong|kl\s*tinh)(?:\s*(?:\/|\()\s*(?:net\s*(?:weight|wt\.?|content)?|khoi\s*luong\s*tinh|tinh\s*luong|kl\s*tinh)\s*\)?)?\s*[:=\-]?\s*(\d+(?:[.,]\d+)?)\s*(kg|g|mg|oz|lb)(?=$|[\s).,;:])/i;
  for (const line of lines) {
    const match = inlinePattern.exec(normalizeOcrHeadingText(line).trim());
    if (match) return toGrams(match[1], match[2]);
  }
  return null;
}

const PER_100G_PATTERN = /(?:^|[\s(|/])(?:per|for|moi|tren|trong)\s*100\s*g(?=$|[\s)|.,;:])|(?:\/|\bper\s*)100\s*g(?=$|[\s)|.,;:])/i;
const SERVING_COLUMN_MARKER_PATTERN = /\b(?:amount\s+per\s+serving|per\s+serving|per\s+\d+\s*(?:pack|piece|biscuit|bar|cup|scoop|serving)s?|khau\s*phan(?:\s*an)?|moi\s*(?:khau\s*phan|goi|hop|cai|vien|thanh))\b/i;

function findServingBasisG(lines) {
  for (const line of lines) {
    const normalized = normalizeOcrHeadingText(line).trim();
    const isServingStart = /^(?:serving\s*size|khau\s*phan(?:\s*an)?|moi\s*khau\s*phan)\b/i.test(normalized);
    const segment = isServingStart
      ? normalized.split('|')[0]
      : (/(?:moi\s*khau\s*phan|per\s*serving|khau\s*phan(?:\s*an)?)\s*[:=\-]?\s*[^|]{0,40}/i.exec(normalized)?.[0] || '');
    if (!segment) continue;
    const parenMatch = /\(\s*(\d+(?:[.,]\d+)?)\s*(kg|g|mg|oz|lb)\s*\)/i.exec(segment);
    const rawGrams = parenMatch
      ? toGrams(parenMatch[1], parenMatch[2])
      : (() => {
          const directMatch = /(?:^|[\s:=(\-])(\d+(?:[.,]\d+)?)\s*(kg|g|mg|oz|lb)(?=$|[\s).,;:|])/i.exec(segment);
          return directMatch ? toGrams(directMatch[1], directMatch[2]) : null;
        })();
    if (rawGrams !== null && rawGrams >= MIN_GRAM_AMOUNT && rawGrams <= MAX_GRAM_AMOUNT) {
      return rawGrams;
    }
  }
  return null;
}

function resolveLabelBasis(primaryLines, fallbackLines = []) {
  const allLines = fallbackLines.length ? [...primaryLines, ...fallbackLines] : primaryLines;
  const servingGrams = findServingBasisG(primaryLines) ?? (fallbackLines.length ? findServingBasisG(fallbackLines) : null);
  let hasPer100g = false;
  let servingColumnBefore100g = false;

  for (const line of allLines) {
    const normalized = normalizeOcrHeadingText(line);
    const per100Match = PER_100G_PATTERN.exec(normalized);
    if (!per100Match) continue;
    hasPer100g = true;
    const servingMatch = SERVING_COLUMN_MARKER_PATTERN.exec(normalized);
    if (servingMatch && servingMatch.index < per100Match.index) {
      servingColumnBefore100g = true;
      break;
    }
  }

  if (servingColumnBefore100g) {
    if (servingGrams !== null) {
      return { basisAmountG: servingGrams, preferSecondColumn: false };
    }
    return { basisAmountG: 100, preferSecondColumn: true };
  }
  if (hasPer100g) {
    return { basisAmountG: 100, preferSecondColumn: false };
  }
  if (servingGrams !== null) {
    return { basisAmountG: servingGrams, preferSecondColumn: false };
  }
  return { basisAmountG: 100, preferSecondColumn: false };
}

function findProductName(lines) {
  return lines.map(line => line.trim().replace(/\s+/g, ' '))
    .find(line => line.length >= 2 && line.length <= 160 && !isNonProductNameLine(line) && !/^\d+(?:[.,]\d+)?\s*(?:g|mg|kcal|kj|%)?(?:\s+\d+(?:[.,]\d+)?\s*%)?$/i.test(line)) || '';
}

function parseNutritionLabel(text, options = {}) {
  const nutrients = Object.fromEntries(NUTRIENT_KEYS.map(key => [key, null]));
  const hasBlocks = Array.isArray(options?.blocks) && options.blocks.length > 0;
  if (typeof text === 'string' && text.length > MAX_OCR_TEXT_LENGTH) {
    return { name: '', ingredients: '', netWeightG: null, basisAmountG: 100, nutrients };
  }
  if (typeof text !== 'string' && !hasBlocks) {
    return { name: '', ingredients: '', netWeightG: null, basisAmountG: 100, nutrients };
  }
  const rawLines = typeof text === 'string'
    ? text.split(/\r?\n/).slice(0, MAX_OCR_LINES).map(line => line.normalize('NFC').replace(/\s+/g, ' ').trim()).filter(Boolean)
    : [];
  const spatialLines = hasBlocks ? reconstructOcrLines(options.blocks) : [];
  const primaryLines = spatialLines.length ? spatialLines : rawLines;

  const { basisAmountG: resolvedBasisAmountG, preferSecondColumn } = resolveLabelBasis(
    primaryLines,
    spatialLines.length ? rawLines : [],
  );

  extractNutrientsFromLines(primaryLines, nutrients, { preferSecondColumn });
  if (spatialLines.length && rawLines.length) {
    extractNutrientsFromLines(rawLines, nutrients, { preferSecondColumn });
  }
  if (nutrients.energyKcal === null) {
    nutrients.energyKcal = extractFallbackEnergyKcal(primaryLines, { preferSecondColumn })
      ?? (spatialLines.length ? extractFallbackEnergyKcal(rawLines, { preferSecondColumn }) : null);
  }

  const name = findProductName(primaryLines) || (spatialLines.length ? findProductName(rawLines) : '');
  const ingredients = parseIngredients(primaryLines) || (spatialLines.length ? parseIngredients(rawLines) : '');
  const rawNetWeightG = findNetWeight(primaryLines) ?? (spatialLines.length ? findNetWeight(rawLines) : null);

  return normalizeExtractedLabelPayload({
    name,
    ingredients,
    netWeightG: rawNetWeightG,
    basisAmountG: resolvedBasisAmountG,
    nutrients,
  });
}

function normalizeExtractedLabelPayload(raw) {
  const emptyNutrients = Object.fromEntries(NUTRIENT_KEYS.map(key => [key, null]));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { name: '', ingredients: '', netWeightG: null, basisAmountG: 100, nutrients: emptyNutrients };
  }
  const round3 = value => Math.round((value + Number.EPSILON) * 1000) / 1000;
  const name = typeof raw.name === 'string'
    ? raw.name.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 160)
    : '';
  const ingredients = typeof raw.ingredients === 'string'
    ? raw.ingredients.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 2000)
    : '';
  const netWeightG = typeof raw.netWeightG === 'number' && Number.isFinite(raw.netWeightG)
    && raw.netWeightG >= MIN_GRAM_AMOUNT && raw.netWeightG <= MAX_GRAM_AMOUNT
    ? round3(raw.netWeightG)
    : null;
  const basisAmountG = typeof raw.basisAmountG === 'number' && Number.isFinite(raw.basisAmountG)
    && raw.basisAmountG >= MIN_GRAM_AMOUNT && raw.basisAmountG <= MAX_GRAM_AMOUNT
    ? round3(raw.basisAmountG)
    : 100;
  const rawNutrients = raw.nutrients && typeof raw.nutrients === 'object' ? raw.nutrients : {};
  const nutrients = {};
  for (const key of NUTRIENT_KEYS) {
    const value = rawNutrients[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      const rounded = round3(value);
      const per100g = round3((rounded * 100) / basisAmountG);
      nutrients[key] = per100g <= NUTRIENT_MAX_PER_100G[key] ? rounded : null;
    } else {
      nutrients[key] = null;
    }
  }
  return { name, ingredients, netWeightG, basisAmountG, nutrients };
}

function calculateLabelPortionPreview(draft, portionGramsInput) {
  const emptyValues = Object.fromEntries(NUTRIENT_KEYS.map(key => [key, null]));
  const rawBasis = parseLabelDecimalInput(draft?.basisAmountG);
  const rawPortion = parseLabelDecimalInput(portionGramsInput);
  if (rawBasis === null || rawBasis < MIN_GRAM_AMOUNT || rawBasis > MAX_GRAM_AMOUNT
    || rawPortion === null || rawPortion < MIN_GRAM_AMOUNT || rawPortion > MAX_GRAM_AMOUNT) {
    return { valid: false, basisAmountG: null, portionGrams: null, values: emptyValues };
  }
  const basisAmountG = Math.round((rawBasis + Number.EPSILON) * 1000) / 1000;
  const portionGrams = Number(rawPortion.toFixed(3));
  if (basisAmountG <= 0 || portionGrams <= 0) {
    return { valid: false, basisAmountG: null, portionGrams: null, values: emptyValues };
  }
  const values = {};
  for (const key of NUTRIENT_KEYS) {
    const rawValue = draft?.nutrients?.[key];
    if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') {
      values[key] = null;
      continue;
    }
    const parsed = parseLabelDecimalInput(rawValue);
    if (parsed === null || parsed < 0) {
      values[key] = null;
      continue;
    }
    const labelValue = Math.round((parsed + Number.EPSILON) * 1000) / 1000;
    const per100g = Math.round((labelValue * 100 / basisAmountG + Number.EPSILON) * 1000) / 1000;
    values[key] = Math.round((per100g * (portionGrams / 100)) * 10) / 10;
  }
  return { valid: true, basisAmountG, portionGrams, values };
}

module.exports = {
  MAX_LABEL_SOURCE_BYTES,
  NUTRIENT_KEYS,
  NUTRIENT_MAX_PER_100G,
  decodeBase64ToBytes,
  normalizeExtractedLabelPayload,
  parseLabelDecimalInput,
  parseNutritionLabel,
  calculateLabelPortionPreview,
};
