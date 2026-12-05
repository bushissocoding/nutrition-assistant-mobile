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
const BILINGUAL_ALIAS_PATTERN = /^\s*(?:\/|\||-|–|—)\s*(?:calories?|energy|gia\s*tri\s*nang\s*luong|nang\s*luong|calo|protein|protit|protid|ham\s*luong\s*(?:chat\s*)?dam|chat\s*dam|dam|total\s+carbohydrates?|carbohydrates?|carbohydrat|cacbohydrat|total\s+carbs?|carbs?|glucid|gluxit|tong\s+carbohydrates?|chat\s*bot\s*duong|duong\s*bot|hydrat\s*cacbon|total\s+(?:fat|lipid)|chat\s*beo\s*tong(?:\s*so)?|chat\s*beo|fat|lipid|lipit|dietary\s+fib(?:er|re)|total\s+fib(?:er|re)|chat\s*xo(?:\s*(?:thuc\s*pham|tieu\s*hoa))?|fib(?:er|re)|sodium|natri)(?=$|[\s/:=.(\-–—|\d])/i;

function foldVietnamese(value) {
  return String(value ?? '')
    .normalize('NFC')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, ch => (ch === 'Đ' ? 'D' : 'd'));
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
    return unit === 'kcal' || unit === 'cal' ? (unit === 'cal' ? amount / 1000 : amount) : null;
  }
  if (key === 'sodiumMg') {
    if (unit === 'g') return Math.round(amount * 1000 * 1000) / 1000;
    return unit === 'mg' ? amount : null;
  }
  if (unit === 'mg') return amount / 1000;
  return unit === 'g' ? amount : null;
}

function normalizeOcrZeroPrefix(value) {
  return value.replace(/^[Oo](?=\s*(?:kcal|kj|cal|mg|g)(?=$|[\s)/,;:%]))/, '0');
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
    const unitColumnMatch = /^\s*[:=|]?\s*(kcal|kj|cal|mg|g)(?=\s*(?:[:=|]\s*)?(?:\d|[Oo]\s*(?:kcal|kj|cal|mg|g)\b|$))/i.exec(rest);
    if (unitColumnMatch) {
      parenUnit = unitColumnMatch[1].toLowerCase();
      rest = rest.slice(unitColumnMatch[0].length);
      continue;
    }
    break;
  }
  rest = normalizeOcrZeroPrefix(rest.replace(/^\s*[:=.\-–—|]*\s*/, ''));
  return { rest, parenUnit };
}

function matchHeadingOnly(line, definition) {
  const folded = foldVietnamese(line);
  if (definition.key === 'fatG' && SUB_FAT_PATTERN.test(folded.trim())) return null;
  const headingMatch = new RegExp(`(?:${LEADING_BULLET_PATTERN}|^\\s*)(?:${definition.pattern})(?=$|[\\s/:=.(\\-–—|])`, 'i').exec(folded);
  if (!headingMatch) return null;
  const { rest, parenUnit } = stripHeadingModifiers(folded.slice(headingMatch[0].length));
  return rest === '' ? { parenUnit } : null;
}

function parseNutrientLine(line, definition) {
  const folded = foldVietnamese(line);
  if (definition.key === 'fatG' && SUB_FAT_PATTERN.test(folded.trim())) return null;
  const headingMatch = new RegExp(`(?:${LEADING_BULLET_PATTERN}|^\\s*)(?:${definition.pattern})(?=$|[\\s/:=.(\\-–—|])`, 'i').exec(folded);
  if (!headingMatch) return null;
  const { rest, parenUnit } = stripHeadingModifiers(folded.slice(headingMatch[0].length));
  if (!rest || !/^\d/.test(rest)) return null;
  if (definition.key === 'energyKcal') {
    const explicitKcal = /(\d+(?:[.,]\d+)?)\s*kcal(?=$|[\s)/,;:])/i.exec(rest);
    if (explicitKcal) {
      const kcal = parseNumber(explicitKcal[1]);
      if (kcal !== null) return kcal;
    }
  }
  const match = /^(\d+(?:[.,]\d+)?)\s*([A-Za-zµμ]+)?/.exec(rest);
  if (!match) return null;
  const amount = parseNumber(match[1]);
  return convertNutrientAmount(definition.key, amount, match[2] || parenUnit, definition.unit);
}

function parseSplitValueLine(line, definition, parenUnit) {
  const trimmed = normalizeOcrZeroPrefix(line.trim());
  if (!trimmed || !/^\d/.test(trimmed)) return null;
  if (definition.key === 'energyKcal') {
    const explicitKcal = /(\d+(?:[.,]\d+)?)\s*kcal(?=$|[\s)/,;:])/i.exec(trimmed);
    if (explicitKcal) {
      const kcal = parseNumber(explicitKcal[1]);
      if (kcal !== null) return kcal;
    }
    const match = /^(\d+(?:[.,]\d+)?)\s*(kcal|kj|cal)?(?:\s+\d+(?:[.,]\d+)?\s*%)?$/i.exec(trimmed);
    if (!match) return null;
    return convertNutrientAmount(definition.key, parseNumber(match[1]), match[2] || parenUnit, definition.unit);
  }
  const match = /^(\d+(?:[.,]\d+)?)\s*(g|mg)?(?:\s+\d+(?:[.,]\d+)?\s*%)?$/i.exec(trimmed);
  if (!match || (!match[2] && !parenUnit)) return null;
  return convertNutrientAmount(definition.key, parseNumber(match[1]), match[2] || parenUnit, definition.unit);
}

function extractNutrientsFromLines(lines, nutrients) {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    let matched = false;
    for (const definition of LABELS) {
      if (nutrients[definition.key] !== null) continue;
      const value = parseNutrientLine(line, definition);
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
      const value = parseSplitValueLine(lines[index + 1], definition, heading.parenUnit);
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

function isSectionHeading(line) {
  return /^(?:[•*–—-]|\d+[.)])?\s*(?:nutrition\s+facts|nutritional\s+information|nutrition\s+information|thong\s*tin\s*dinh\s*duong|gia\s*tri\s*dinh\s*duong|thanh\s*phan\s*dinh\s*duong|ham\s*luong\s*dinh\s*duong|trung\s*binh\s*trong|%\s*(?:gia\s*tri|daily\s*value)|daily\s*value|allergen(?:s)?|contains|may\s+contain|storage|directions|bao\s*quan|huong\s*dan\s*su\s*dung|nsx|hsd|ngay\s*san\s*xuat|han\s*su\s*dung|xuat\s*xu|san\s*xuat\s*tai|serving\s*size|per\s+100|per\s+serving|tren\s+100|trong\s+100|moi\s+100|net\s*(?:weight|wt\.?|content)?|khoi\s*luong|tinh\s*luong|kl\s*tinh|khau\s*phan|gia\s*tri\s*nang\s*luong|nang\s*luong|calories?|energy|calo|protein|protit|protid|ham\s*luong\s*(?:chat\s*)?dam|chat\s*dam|dam(?=\s*(?:[:=/(\-–—|]|\d|$))|ham\s*luong\s*(?:chat\s*)?beo|chat\s*beo|total\s+fat|saturated\s+fat|trans\s+fat|fat|lipid|lipit|sodium|ham\s*luong\s*natri|natri|total\s+carb|carbohydrates?|carbohydrat|cacbohydrat|glucid|gluxit|dietary\s+fib(?:er|re)|fib(?:er|re)|chat\s*xo|duong\s*bot|chat\s*bot\s*duong|thanh\s*phan|ingredients?)(?=\s|[:=/(\-–—|]|$)/i.test(foldVietnamese(line).trim());
}

function parseIngredients(lines) {
  const start = lines.findIndex(line => /^(?:ingredients?|thanh\s*phan)(?!\s*dinh\s*duong)\b/i.test(foldVietnamese(line).trim()));
  if (start < 0) return '';
  const trimmedFirst = lines[start].normalize('NFC').trim();
  const foldedFirst = foldVietnamese(trimmedFirst);
  const prefixMatch = /^(?:ingredients?|thanh\s*phan)(?:\s*(?:\/|\()\s*(?:ingredients?|thanh\s*phan|[^)]{1,40})\s*\)?)?\s*[:=\-]?\s*/i.exec(foldedFirst);
  const firstLine = prefixMatch && foldedFirst.length === trimmedFirst.length
    ? trimmedFirst.slice(prefixMatch[0].length)
    : trimmedFirst.replace(/^(?:ingredients?|th[aàáảãạ]nh\s*ph[aầấẩẫậ]n)(?:\s*(?:\/|\()\s*(?:ingredients?|th[aàáảãạ]nh\s*ph[aầấẩẫậ]n|[^)]{1,40})\s*\)?)?\s*[:=\-]?\s*/i, '');
  const values = firstLine ? [firstLine] : [];
  for (let index = start + 1; index < lines.length && values.join(' ').length < 2000; index += 1) {
    const line = lines[index].trim();
    if (!line || isSectionHeading(line)) break;
    values.push(line);
  }
  return values.join(' ').replace(/\s+/g, ' ').slice(0, 2000).trim();
}

function findNetWeight(lines) {
  const startPattern = /^(?:net\s*(?:weight|wt\.?|content)?|khoi\s*luong\s*tinh|tinh\s*luong|kl\s*tinh|khoi\s*luong)(?:\s*(?:\/|\()\s*(?:net\s*(?:weight|wt\.?|content)?|khoi\s*luong\s*tinh|tinh\s*luong|kl\s*tinh)\s*\)?)?\s*[:=\-]?\s*(\d+(?:[.,]\d+)?)\s*(kg|g|mg|oz|lb)(?=$|[\s).,;:])/i;
  for (const line of lines) {
    const match = startPattern.exec(foldVietnamese(line).trim());
    if (match) return toGrams(match[1], match[2]);
  }
  const inlinePattern = /(?:^|[\s.;:,])(?:net\s*(?:weight|wt\.?|content)|khoi\s*luong\s*tinh|tinh\s*luong|kl\s*tinh)(?:\s*(?:\/|\()\s*(?:net\s*(?:weight|wt\.?|content)?|khoi\s*luong\s*tinh|tinh\s*luong|kl\s*tinh)\s*\)?)?\s*[:=\-]?\s*(\d+(?:[.,]\d+)?)\s*(kg|g|mg|oz|lb)(?=$|[\s).,;:])/i;
  for (const line of lines) {
    const match = inlinePattern.exec(foldVietnamese(line).trim());
    if (match) return toGrams(match[1], match[2]);
  }
  return null;
}

function findBasisAmountG(lines) {
  for (const line of lines) {
    if (/(?:^|[\s(/])(?:per|for|moi|tren|trong)\s*100\s*g(?=$|[\s).,;:])|(?:\/|\bper\s*)100\s*g(?=$|[\s).,;:])/i.test(foldVietnamese(line))) return 100;
  }
  const serving = lines.find(line => /^(?:serving\s*size|khau\s*phan(?:\s*an)?|moi\s*khau\s*phan)\b/i.test(foldVietnamese(line).trim()));
  if (!serving) return null;
  const foldedServing = foldVietnamese(serving);
  const parenMatch = /\(\s*(\d+(?:[.,]\d+)?)\s*(kg|g|mg|oz|lb)\s*\)/i.exec(foldedServing);
  if (parenMatch) return toGrams(parenMatch[1], parenMatch[2]);
  const directMatch = /(?:^|[\s:=(\-])(\d+(?:[.,]\d+)?)\s*(kg|g|mg|oz|lb)(?=$|[\s).,;:])/i.exec(foldedServing);
  return directMatch ? toGrams(directMatch[1], directMatch[2]) : null;
}

function findProductName(lines) {
  return lines.map(line => line.trim().replace(/\s+/g, ' '))
    .find(line => line.length >= 2 && line.length <= 160 && !isSectionHeading(line) && !/^\d+(?:[.,]\d+)?\s*(?:g|mg|kcal|kj|%)?(?:\s+\d+(?:[.,]\d+)?\s*%)?$/i.test(line)) || '';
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

  extractNutrientsFromLines(primaryLines, nutrients);
  if (spatialLines.length && rawLines.length) {
    extractNutrientsFromLines(rawLines, nutrients);
  }

  const name = findProductName(primaryLines) || (spatialLines.length ? findProductName(rawLines) : '');
  const ingredients = parseIngredients(primaryLines) || (spatialLines.length ? parseIngredients(rawLines) : '');
  const netWeightG = findNetWeight(primaryLines) ?? (spatialLines.length ? findNetWeight(rawLines) : null);
  const basisAmountG = findBasisAmountG(primaryLines) ?? (spatialLines.length ? findBasisAmountG(rawLines) : null) ?? 100;

  return {
    name,
    ingredients,
    netWeightG,
    basisAmountG,
    nutrients,
  };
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
  parseLabelDecimalInput,
  parseNutritionLabel,
  calculateLabelPortionPreview,
};
