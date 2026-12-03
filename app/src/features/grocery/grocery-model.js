export const GROCERY_UNITS = [
  { key: 'g', label: 'g' },
  { key: 'kg', label: 'kg' },
  { key: 'ml', label: 'ml' },
  { key: 'l', label: 'l' },
  { key: 'piece', label: 'cái' },
  { key: 'bunch', label: 'bó' },
  { key: 'pack', label: 'gói' },
];

const UNIT_BY_KEY = Object.fromEntries(GROCERY_UNITS.map(unit => [unit.key, unit]));
const UNIT_LABELS = Object.fromEntries(GROCERY_UNITS.map(unit => [unit.key, unit.label]));
export const SUPPORTED_UNITS = new Set(GROCERY_UNITS.map(unit => unit.key));

const STEP_BY_UNIT = {
  g: 100,
  kg: 0.5,
  ml: 100,
  l: 0.5,
  piece: 1,
  bunch: 1,
  pack: 1,
};

function phraseRegex(phrases) {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${phrases.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
}

const PREPARED_PATTERN = phraseRegex([
  'xào', 'luộc', 'nướng', 'chiên', 'rán', 'nấu', 'kho', 'om', 'rim', 'rang', 'hấp',
  'quay', 'nhồi', 'tẩm', 'sốt', 'nộm', 'gỏi', 'salad', 'canh', 'súp', 'soup', 'lẩu',
  'cơm', 'phở', 'bún', 'miến', 'hủ tiếu', 'mỳ', 'mì', 'cháo', 'xôi', 'chè', 'tào phớ',
  'nem', 'chả', 'cuốn', 'pizza', 'burger', 'sushi', 'hot-dog', 'bò bía', 'hoa quả dầm',
  'suất', 'bình dân', 'muối', 'tần', 'bánh mỳ', 'bánh đa', 'bánh dày', 'bánh cuốn',
  'bánh giò', 'bánh xèo', 'bánh tôm', 'bánh tiêu', 'bánh nếp', 'bánh',
]);
const LEAFY_PATTERN = phraseRegex([
  'rau muống', 'rau cải', 'cải bó xôi', 'cải ngọt', 'cải thìa', 'cải cúc', 'cải xanh',
  'cải xoăn', 'rau ngót', 'rau dền', 'mồng tơi', 'xà lách', 'cần tây', 'hành lá',
  'hành hoa', 'ngải cứu', 'rau thơm', 'rau má', 'rau đay', 'giá đỗ', 'hoa thiên lý',
]);
const PRODUCE_PATTERN = phraseRegex([
  'củ đậu', 'cà chua', 'dưa chuột', 'dưa leo', 'bắp cải', 'su hào', 'su su', 'cà rốt',
  'khoai tây', 'bí đỏ', 'bí xanh', 'bí đao', 'mướp', 'nấm', 'cà pháo', 'hành củ',
  'kiệu', 'măng', 'đậu phụ', 'đậu hũ', 'củ cải',
]);
const DRIED_OR_SNACK_PATTERN = phraseRegex([
  'khô', 'sấy', 'mứt', 'kẹo', 'sô cô la', 'socola', 'bim bim', 'thạch', 'snack', 'kem', 'custas',
]);
const FRUIT_PATTERN = phraseRegex([
  'xoài', 'chuối', 'táo tây', 'táo ta', 'vải thiều', 'thanh long', 'vú sữa', 'sầu riêng',
  'măng cụt', 'dưa hấu', 'dưa lê', 'dưa vàng', 'bưởi', 'cam', 'quýt', 'nhãn', 'mít',
  'ổi', 'nho', 'lê', 'kiwi', 'na', 'chôm chôm', 'đu đủ', 'đào', 'mận', 'quả bơ',
]);
const EGG_PATTERN = phraseRegex(['trứng gà', 'trứng vịt', 'trứng chim cút', 'trứng cút']);
const DRINK_PATTERN = phraseRegex([
  'nước mía', 'nước ép', 'nước trà', 'nước chanh leo', 'trà hoa cúc', 'trà cúc', 'trà sữa',
  'cà phê', 'sinh tố', 'sữa tươi', 'sữa bò tươi', 'sữa đậu nành', 'sữa dê', 'sữa milo',
  'sữa ngô', 'sữa chua uống',
]);
const DAIRY_PACKAGED_PATTERN = phraseRegex(['phô mai', 'váng sữa', 'sữa đặc', 'sữa bột', 'sữa chua']);
const GRAIN_PATTERN = phraseRegex(['gạo', 'nếp', 'yến mạch', 'oats', 'ngũ cốc', 'bột mỳ', 'bột gạo', 'rice']);
const MEAT_SEAFOOD_PATTERN = phraseRegex([
  'thịt lợn', 'thịt bò', 'thịt gà', 'thịt vịt', 'thịt ngan', 'cá ngừ sống', 'cá hồi',
  'cá thu', 'tôm', 'cua', 'mực', 'ngao', 'sò', 'ốc', 'hàu', 'giò',
]);
const CANNED_PATTERN = phraseRegex(['hộp', 'đóng hộp']);

const FALLBACK_SPECS = {
  leafy_vegetable: { group: 'leafy_vegetable', categoryLabel: 'Rau lá', defaultUnit: 'bunch', allowedUnits: ['bunch', 'g', 'kg', 'pack'] },
  vegetable_produce: { group: 'vegetable_produce', categoryLabel: 'Rau củ & nấm', defaultUnit: 'g', allowedUnits: ['g', 'kg', 'piece', 'pack'] },
  fruit: { group: 'fruit', categoryLabel: 'Trái cây', defaultUnit: 'kg', allowedUnits: ['kg', 'g', 'piece', 'pack'] },
  liquid_drink: { group: 'liquid_drink', categoryLabel: 'Đồ uống & sữa lỏng', defaultUnit: 'ml', allowedUnits: ['ml', 'l', 'pack'] },
  dairy_packaged: { group: 'dairy_packaged', categoryLabel: 'Chế phẩm từ sữa', defaultUnit: 'pack', allowedUnits: ['pack', 'g', 'piece'] },
  meat_seafood: { group: 'meat_seafood', categoryLabel: 'Thịt & hải sản', defaultUnit: 'g', allowedUnits: ['g', 'kg', 'pack'] },
  canned_food: { group: 'canned_food', categoryLabel: 'Đồ hộp', defaultUnit: 'piece', allowedUnits: ['piece', 'pack', 'g'] },
  egg: { group: 'egg', categoryLabel: 'Trứng', defaultUnit: 'piece', allowedUnits: ['piece', 'pack', 'g'] },
  grain_dry: { group: 'grain_dry', categoryLabel: 'Ngũ cốc & đồ khô', defaultUnit: 'g', allowedUnits: ['g', 'kg', 'pack'] },
  snack_packaged: { group: 'snack_packaged', categoryLabel: 'Bánh kẹo & đồ ăn vặt', defaultUnit: 'pack', allowedUnits: ['pack', 'piece', 'g'] },
  prepared: { group: 'prepared', categoryLabel: 'Món chế biến', defaultUnit: 'piece', allowedUnits: ['piece', 'g', 'pack'] },
  general: { group: 'general', categoryLabel: 'Thực phẩm khác', defaultUnit: 'g', allowedUnits: ['g', 'kg', 'piece', 'pack'] },
};

function inferFallbackGroup(name) {
  const label = String(name || '').normalize('NFC').trim().replace(/\s+/g, ' ');
  if (CANNED_PATTERN.test(label) && !DRINK_PATTERN.test(label) && !DAIRY_PACKAGED_PATTERN.test(label)) return 'canned_food';
  if (DRINK_PATTERN.test(label) && !phraseRegex(['kẹo', 'bánh', 'kem', 'trứng']).test(label)) return 'liquid_drink';
  if (DAIRY_PACKAGED_PATTERN.test(label)) return 'dairy_packaged';
  if (DRIED_OR_SNACK_PATTERN.test(label)) return 'snack_packaged';
  const prepared = PREPARED_PATTERN.test(label);
  if (!prepared) {
    if (LEAFY_PATTERN.test(label)) return 'leafy_vegetable';
    if (PRODUCE_PATTERN.test(label)) return 'vegetable_produce';
    if (FRUIT_PATTERN.test(label)) return 'fruit';
    if (EGG_PATTERN.test(label)) return 'egg';
    if (GRAIN_PATTERN.test(label)) return 'grain_dry';
    if (MEAT_SEAFOOD_PATTERN.test(label)) return 'meat_seafood';
  }
  if (prepared) return 'prepared';
  if (LEAFY_PATTERN.test(label)) return 'leafy_vegetable';
  if (PRODUCE_PATTERN.test(label)) return 'vegetable_produce';
  if (FRUIT_PATTERN.test(label)) return 'fruit';
  if (GRAIN_PATTERN.test(label)) return 'grain_dry';
  if (MEAT_SEAFOOD_PATTERN.test(label)) return 'meat_seafood';
  return 'general';
}

export function formatGroceryUnit(unit) {
  return UNIT_LABELS[unit] || unit;
}

export function getFoodMeasurement(item) {
  const apiMeasurement = item?.measurement || item?.source?.measurement;
  if (apiMeasurement && Array.isArray(apiMeasurement.allowedUnits) && apiMeasurement.allowedUnits.length > 0) {
    const allowedUnits = apiMeasurement.allowedUnits.filter(unit => SUPPORTED_UNITS.has(unit));
    if (allowedUnits.length > 0) {
      const defaultUnit = allowedUnits.includes(apiMeasurement.defaultUnit) ? apiMeasurement.defaultUnit : allowedUnits[0];
      return {
        group: apiMeasurement.group || 'general',
        categoryLabel: apiMeasurement.categoryLabel || item?.category || 'Thực phẩm',
        defaultUnit,
        allowedUnits,
        unitHint: apiMeasurement.unitHint || `Đong theo: ${allowedUnits.map(formatGroceryUnit).join(', ')}`,
      };
    }
  }
  const spec = FALLBACK_SPECS[inferFallbackGroup(item?.name)] || FALLBACK_SPECS.general;
  return {
    ...spec,
    unitHint: `Đong theo: ${spec.allowedUnits.map(formatGroceryUnit).join(', ')}`,
  };
}

export function getAllowedUnitOptions(item) {
  const measurement = getFoodMeasurement(item);
  return measurement.allowedUnits.map(key => UNIT_BY_KEY[key]).filter(Boolean);
}

export function getDefaultAmountForUnit(unit) {
  return unit === 'g' || unit === 'ml' ? '100' : '1';
}

export function getStepDeltaForUnit(unit) {
  return STEP_BY_UNIT[unit] || 1;
}

export function convertAmountBetweenUnits(amount, fromUnit, toUnit) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (fromUnit === toUnit) return String(value);
  const metricPair = new Set([fromUnit, toUnit]);
  if (metricPair.has('g') && metricPair.has('kg') || metricPair.has('ml') && metricPair.has('l')) {
    const baseAmount = fromUnit === 'kg' || fromUnit === 'l' ? value * 1000 : value;
    const converted = toUnit === 'kg' || toUnit === 'l' ? baseAmount / 1000 : baseAmount;
    return String(Number(converted.toFixed(3)));
  }
  return null;
}

export function isCustomGroceryFood(item) {
  return typeof item?.foodId === 'string' && item.foodId.startsWith('custom:')
    || item?.source?.id === 'USER-ENTERED';
}

export function filterShoppingItems(items, filter) {
  const list = Array.isArray(items) ? items : [];
  if (filter === 'pending') return list.filter(item => !item.purchased);
  if (filter === 'purchased') return list.filter(item => item.purchased);
  return list;
}

export function buildCreateItemPayload(item) {
  if (!item?.foodId || isCustomGroceryFood(item)) return null;
  return { foodId: item.foodId, amount: item.amount, unit: item.unit };
}
