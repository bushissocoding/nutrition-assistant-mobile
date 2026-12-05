const MAX_LABEL_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_OCR_TEXT_LENGTH = 100_000;
const NUTRIENT_KEYS = ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG', 'fiberG', 'sodiumMg'];
const LABELS = [
  { key: 'energyKcal', unit: 'kcal', pattern: '(?:calories?|energy|năng\\s*lượng|calo)' },
  { key: 'proteinG', unit: 'g', pattern: '(?:protein|chất\\s*đạm|đạm)' },
  { key: 'carbohydrateG', unit: 'g', pattern: '(?:total\\s+carbohydrates?|carbohydrates?|total\\s+carbs?|carbs?|glucid|tổng\\s+carbohydrate|đường\\s*bột|chất\\s*bột\\s*đường)' },
  { key: 'fatG', unit: 'g', pattern: '(?:total\\s+(?:fat|lipid)|total\\s+fat|fat|lipid|chất\\s*béo)' },
  { key: 'fiberG', unit: 'g', pattern: '(?:dietary\\s+fiber|dietary\\s+fibre|fiber|fibre|chất\\s*xơ)' },
  { key: 'sodiumMg', unit: 'mg', pattern: '(?:sodium|natri)' },
];

function parseNumber(value) {
  let normalized = value.trim();
  if (normalized.includes(',') && normalized.includes('.')) {
    normalized = normalized.lastIndexOf(',') > normalized.lastIndexOf('.')
      ? normalized.replace(/\./g, '').replace(',', '.')
      : normalized.replace(/,/g, '');
  } else if (/^[1-9]\d{0,2}(?:,\d{3})+$/.test(normalized)) normalized = normalized.replace(/,/g, '');
  else normalized = normalized.replace(',', '.');
  const number = Number(normalized);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function toGrams(value, unit) {
  const amount = parseNumber(value);
  const factor = { g: 1, kg: 1000, mg: 0.001, oz: 28.3495, lb: 453.592 }[unit.toLowerCase()];
  return amount === null || !factor ? null : Math.round(amount * factor * 1000) / 1000;
}

function parseNutrientLine(line, definition) {
  const match = new RegExp(`^\\s*(${definition.pattern})\\s*[:=]?\\s*(\\d+(?:[.,]\\d+)?)\\s*([A-Za-zµμ]+)?`, 'i').exec(line);
  if (!match) return null;
  if (definition.key === 'fatG' && /^(?:saturated|trans)\s+fat\b/i.test(line.trim())) return null;
  const amount = parseNumber(match[2]);
  if (amount === null) return null;
  const unit = (match[3] || definition.unit).toLowerCase();
  if (definition.key === 'energyKcal') {
    if (unit === 'kj') return Math.round(amount / 4.184 * 10) / 10;
    return unit === 'kcal' || unit === 'cal' ? (unit === 'cal' ? amount / 1000 : amount) : null;
  }
  if (definition.key === 'sodiumMg') {
    if (unit === 'g') return amount * 1000;
    return unit === 'mg' ? amount : null;
  }
  if (unit === 'mg') return amount / 1000;
  return unit === 'g' ? amount : null;
}

function isSectionHeading(line) {
  return /^(?:nutrition facts|nutritional information|allergen(?:s)?|contains|may contain|storage|directions|serving size|per\s+100|per serving|net\s*(?:weight|wt\.?|content)?|khối lượng|tịnh lượng|khẩu phần|năng lượng|calories?|protein|chất đạm|chất béo|total fat|fat|lipid|sodium|natri|total carb|carbohydrate|glucid|dietary fiber|fiber|fibre|đường bột|thành phần|ingredients?)(?=\s|[:=]|$)/i.test(line.trim());
}

function parseIngredients(lines) {
  const start = lines.findIndex(line => /^(?:ingredients?|thành phần)\b/i.test(line.trim()));
  if (start < 0) return '';
  const firstLine = lines[start].trim().replace(/^(?:ingredients?|thành phần)(?:\s*\([^)]*\))?\s*[:=\-]?\s*/i, '');
  const values = firstLine ? [firstLine] : [];
  for (let index = start + 1; index < lines.length && values.join(' ').length < 2000; index += 1) {
    const line = lines[index].trim();
    if (!line || isSectionHeading(line)) break;
    values.push(line);
  }
  return values.join(' ').replace(/\s+/g, ' ').slice(0, 2000).trim();
}

function findNetWeight(lines) {
  const pattern = /^(?:net\s*(?:weight|wt\.?|content)?|khối\s*lượng\s*tịnh|tịnh\s*lượng|khối\s*lượng)\s*[:=\-]?\s*(\d+(?:[.,]\d+)?)\s*(kg|g|mg|oz|lb)\b/i;
  for (const line of lines) {
    const match = pattern.exec(line.trim());
    if (match) return toGrams(match[1], match[2]);
  }
  return null;
}

function findBasisAmountG(lines) {
  for (const line of lines) {
    if (/\b(?:per|for|mỗi)\s*100\s*g\b/i.test(line)) return 100;
  }
  const serving = lines.find(line => /^(?:serving\s*size|khẩu\s*phần)\b/i.test(line.trim()));
  const match = serving && /(?:^|\s)(\d+(?:[.,]\d+)?)\s*(kg|g|mg|oz|lb)\b/i.exec(serving);
  return match ? toGrams(match[1], match[2]) : 100;
}

function findProductName(lines) {
  return lines.map(line => line.trim().replace(/\s+/g, ' '))
    .find(line => line.length >= 2 && line.length <= 160 && !isSectionHeading(line) && !/^\d+(?:[.,]\d+)?\s*(?:g|mg|kcal|kj)?$/i.test(line)) || '';
}

function parseNutritionLabel(text) {
  const nutrients = Object.fromEntries(NUTRIENT_KEYS.map(key => [key, null]));
  if (typeof text !== 'string' || text.length > MAX_OCR_TEXT_LENGTH) {
    return { name: '', ingredients: '', netWeightG: null, basisAmountG: 100, nutrients };
  }
  const lines = text.split(/\r?\n/).slice(0, 1000).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (const line of lines) {
    for (const definition of LABELS) {
      if (nutrients[definition.key] !== null) continue;
      const value = parseNutrientLine(line, definition);
      if (value !== null) { nutrients[definition.key] = value; break; }
    }
  }
  return {
    name: findProductName(lines),
    ingredients: parseIngredients(lines),
    netWeightG: findNetWeight(lines),
    basisAmountG: findBasisAmountG(lines) || 100,
    nutrients,
  };
}

module.exports = { MAX_LABEL_SOURCE_BYTES, NUTRIENT_KEYS, parseNutritionLabel };
