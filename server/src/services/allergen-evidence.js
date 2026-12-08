const ALLERGEN_ALIASES = Object.freeze({
  alcohol: ['alcohol', 'rượu', 'bia', 'wine', 'beer'],
  beef: ['beef', 'thịt bò'],
  caffeine: ['caffeine', 'cà phê', 'cafe', 'trà đặc', 'coffee', 'espresso'],
  celery: ['celery', 'cần tây'],
  chicken: ['chicken', 'thịt gà'],
  chili: ['chili', 'chilli', 'ớt'],
  cilantro: ['cilantro', 'coriander', 'rau mùi', 'ngò rí'],
  fish: ['fish', 'cá', 'chả cá', 'lươn', 'trạch', 'nước mắm', 'eel'],
  crustaceans: ['crustacean', 'crustaceans', 'giáp xác', 'giáp xác (tôm, cua)', 'tôm', 'cua', 'ghẹ', 'bề bề', 'shrimp', 'prawn', 'crab'],
  molluscs: ['mollusc', 'molluscs', 'mollusk', 'mollusks', 'nhuyễn thể', 'nhuyễn thể (mực, sò, ốc)', 'mực', 'trai', 'hến', 'ngao', 'nghêu', 'sò', 'ốc', 'hàu', 'bạch tuộc', 'squid', 'clam'],
  seafood: ['seafood', 'shellfish', 'hải sản', 'trai', 'ghẹ', 'bề bề', 'hàu'],
  eggs: ['egg', 'eggs', 'trứng'],
  eggplant: ['eggplant', 'aubergine', 'cà tím'],
  garlic: ['garlic', 'tỏi'],
  soy: ['soy', 'soya', 'soybean', 'soybeans', 'đậu nành', 'đậu tương', 'đậu phụ', 'tào phớ', 'xì dầu', 'nước tương'],
  peanuts: ['peanut', 'peanuts', 'groundnut', 'lạc', 'đậu phộng'],
  milk: ['milk', 'dairy', 'sữa'],
  wheat: ['wheat', 'gluten', 'lúa mì', 'bột mì', 'bột mỳ', 'bánh mì', 'bánh mỳ'],
  mushroom: ['mushroom', 'nấm', 'mộc nhĩ'],
  nuts: ['nuts', 'hạt', 'các loại hạt'],
  onion: ['onion', 'shallot', 'scallion', 'hành', 'hành tây', 'hành lá', 'hành tím'],
  pork: ['pork', 'bacon', 'ham', 'thịt lợn', 'thịt heo', 'sườn', 'ba chỉ', 'nạc vai', 'chả quế'],
  shrimp: ['shrimp', 'prawn', 'tôm', 'tép'],
  tofu: ['tofu', 'đậu phụ', 'đậu hũ', 'tàu hũ', 'tào phớ'],
  sesame: ['sesame', 'vừng', 'mè'],
  tree_nuts: ['tree nut', 'tree nuts', 'hạt cây', 'hạnh nhân', 'hạt điều', 'óc chó', 'hạt dẻ'],
});

function normalizeLabel(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLocaleLowerCase('vi')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const ALIAS_TO_ALLERGEN = new Map();
for (const [allergen, aliases] of Object.entries(ALLERGEN_ALIASES)) {
  ALIAS_TO_ALLERGEN.set(normalizeLabel(allergen), allergen);
  for (const alias of aliases) ALIAS_TO_ALLERGEN.set(normalizeLabel(alias), allergen);
}

function canonicalizeAllergen(value) {
  return typeof value === 'string' ? ALIAS_TO_ALLERGEN.get(normalizeLabel(value)) || null : null;
}

function canonicalizeList(values) {
  if (!Array.isArray(values)) return null;
  const result = [];
  for (const value of values) {
    const allergen = canonicalizeAllergen(value);
    if (!allergen) return null;
    if (!result.includes(allergen)) result.push(allergen);
  }
  return result;
}

function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function acceptedEvidence(food, catalog) {
  const evidence = food?.allergenEvidence;
  if (!evidence || !Array.isArray(evidence.coveredAllergens)) return null;
  const coveredAllergens = canonicalizeList(evidence.coveredAllergens);
  const contains = canonicalizeList(evidence.contains);
  const mayContain = canonicalizeList(evidence.mayContain);
  const crossContactRisks = canonicalizeList(evidence.crossContactRisks);
  const foodContains = canonicalizeList(Array.isArray(food.allergens) ? food.allergens : []);
  const foodMayContain = canonicalizeList(Array.isArray(food.mayContainAllergens) ? food.mayContainAllergens : []);
  const foodCrossContact = canonicalizeList(Array.isArray(food.crossContactAllergens) ? food.crossContactAllergens : []);
  if (!coveredAllergens || !contains || !mayContain || !crossContactRisks
    || !foodContains || !foodMayContain || !foodCrossContact) return null;

  const provenance = evidence.provenance;
  const source = Array.isArray(catalog?.sources)
    ? catalog.sources.find(item => item?.id === provenance?.sourceId)
    : null;
  const hasTraceableRecord = typeof provenance?.sourceId === 'string' && provenance.sourceId.trim()
    && typeof provenance.sourceRecordId === 'string' && provenance.sourceRecordId.trim()
    && typeof provenance.edition === 'string' && provenance.edition.trim()
    && typeof provenance.method === 'string' && provenance.method.trim();

  if (evidence.status === 'synthetic-demo') {
    if (!['development-snapshot', 'prototype', 'synthetic-fixture'].includes(catalog?.status)
      || catalog?.environmentScope !== 'development-and-test-only'
      || source?.kind !== 'synthetic-fixture'
      || evidence.crossContactStatus !== 'synthetic-demo'
      || !hasTraceableRecord) return null;
  } else if (evidence.status === 'source-verified') {
    if (catalog?.status !== 'licensed'
      || source?.kind !== 'external'
      || source.rights?.redistributionStatus !== 'permitted'
      || evidence.crossContactStatus !== 'reviewed'
      || !hasTraceableRecord
      || typeof evidence.reviewedBy !== 'string' || !evidence.reviewedBy.trim()
      || !isIsoDate(evidence.reviewedOn)) return null;
  } else {
    return null;
  }

  const risks = [...contains, ...mayContain, ...crossContactRisks, ...foodContains, ...foodMayContain, ...foodCrossContact];
  return { evidence, coveredAllergens, risks };
}

function assessFoodAllergens(food, requestedAllergens, catalog) {
  const evidence = acceptedEvidence(food, catalog);
  if (!evidence) return 'unknown';
  if (!requestedAllergens.every(allergen => evidence.coveredAllergens.includes(allergen))) return 'unknown';
  return evidence.risks.some(allergen => requestedAllergens.includes(allergen)) ? 'blocked' : 'clear';
}

module.exports = { ALLERGEN_ALIASES, acceptedEvidence, assessFoodAllergens, canonicalizeAllergen, canonicalizeList, normalizeLabel };
