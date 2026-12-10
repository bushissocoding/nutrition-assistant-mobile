const UNIT_LABELS = Object.freeze({
  g: 'g',
  kg: 'kg',
  ml: 'ml',
  l: 'l',
  piece: 'cái',
  bunch: 'bó',
  pack: 'gói',
});

const MAX_GROCERY_AMOUNT = 1_000_000;

const STEP_BY_UNIT = Object.freeze({
  g: 100,
  kg: 0.5,
  ml: 100,
  l: 0.5,
  piece: 1,
  bunch: 1,
  pack: 1,
});

const MEASUREMENT_GROUP_ORDER = Object.freeze([
  'leafy_vegetable',
  'vegetable_produce',
  'fruit',
  'meat_seafood',
  'egg',
  'dairy_packaged',
  'liquid_drink',
  'liquid_ingredient',
  'grain_dry',
  'canned_food',
  'snack_packaged',
  'prepared',
  'general',
]);

const MEASUREMENT_GROUPS = Object.freeze({
  leafy_vegetable: {
    group: 'leafy_vegetable',
    categoryLabel: 'Rau lá',
    defaultUnit: 'bunch',
    allowedUnits: ['bunch', 'g', 'kg', 'pack'],
  },
  vegetable_produce: {
    group: 'vegetable_produce',
    categoryLabel: 'Rau củ & nấm',
    defaultUnit: 'g',
    allowedUnits: ['g', 'kg', 'piece', 'pack'],
  },
  fruit: {
    group: 'fruit',
    categoryLabel: 'Trái cây',
    defaultUnit: 'kg',
    allowedUnits: ['kg', 'g', 'piece', 'pack'],
  },
  liquid_drink: {
    group: 'liquid_drink',
    categoryLabel: 'Đồ uống & sữa lỏng',
    defaultUnit: 'ml',
    allowedUnits: ['ml', 'l', 'pack'],
  },
  liquid_ingredient: {
    group: 'liquid_ingredient',
    categoryLabel: 'Nước dùng & chất lỏng',
    defaultUnit: 'ml',
    allowedUnits: ['ml', 'l', 'pack'],
  },
  dairy_packaged: {
    group: 'dairy_packaged',
    categoryLabel: 'Chế phẩm từ sữa',
    defaultUnit: 'pack',
    allowedUnits: ['pack', 'g', 'piece'],
  },
  meat_seafood: {
    group: 'meat_seafood',
    categoryLabel: 'Thịt & hải sản',
    defaultUnit: 'g',
    allowedUnits: ['g', 'kg', 'pack'],
  },
  canned_food: {
    group: 'canned_food',
    categoryLabel: 'Đồ hộp',
    defaultUnit: 'piece',
    allowedUnits: ['piece', 'pack', 'g'],
  },
  egg: {
    group: 'egg',
    categoryLabel: 'Trứng',
    defaultUnit: 'piece',
    allowedUnits: ['piece', 'pack', 'g'],
  },
  grain_dry: {
    group: 'grain_dry',
    categoryLabel: 'Ngũ cốc & đồ khô',
    defaultUnit: 'g',
    allowedUnits: ['g', 'kg', 'pack'],
  },
  snack_packaged: {
    group: 'snack_packaged',
    categoryLabel: 'Bánh kẹo & đồ ăn vặt',
    defaultUnit: 'pack',
    allowedUnits: ['pack', 'piece', 'g'],
  },
  prepared: {
    group: 'prepared',
    categoryLabel: 'Món chế biến',
    defaultUnit: 'piece',
    allowedUnits: ['piece', 'g', 'pack'],
  },
  general: {
    group: 'general',
    categoryLabel: 'Thực phẩm khác',
    defaultUnit: 'g',
    allowedUnits: ['g', 'kg', 'piece', 'pack'],
  },
});

const CATEGORY_ID_HINTS = Object.freeze({
  '6960cd340d785b5b9b096b23': 'canned_food',
  '69512ee4ea942b05c00be6f9': 'fruit',
  '694e0ba833b9141877035c73': 'prepared',
  '6948cdd43d56d2ec5501e203': 'snack_packaged',
  '69042a7bd96ee1f60a01394a': 'snack_packaged',
  '67e39a99ab34d0b66a08bd32': 'prepared',
  '67dbeb385cc65069b7081292': 'prepared',
  '67dbebd75cc65069b7081293': 'prepared',
  '6904338a86c15418dd0d5e02': 'prepared',
  '6878691a58852296a403c549': 'prepared',
  '69422894dcd46a3f1606db32': 'prepared',
  '6942262cc9271bbdd4040153': 'prepared',
});

function phraseRegex(phrases) {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${phrases.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
}

const PREPARED_PATTERN = phraseRegex([
  'xào', 'luộc', 'nướng', 'chiên', 'rán', 'nấu', 'kho', 'om', 'rim', 'rang', 'hấp',
  'quay', 'nhồi', 'tẩm', 'sốt', 'nộm', 'gỏi', 'salad', 'canh', 'súp', 'soup', 'lẩu',
  'cơm', 'phở', 'bún', 'miến', 'hủ tiếu', 'mỳ', 'mì', 'cháo', 'xôi', 'chè', 'tào phớ',
  'nem', 'chả', 'cuốn', 'pizza', 'burger', 'sushi', 'hot-dog', 'bò bía', 'hoa quả dầm',
  'suất', 'bình dân', 'muối', 'tần', 'lã vọng', 'thăng long chảo', 'xíu mại', 'xé phay',
  'tái chanh', 'bánh mỳ', 'bánh đa', 'bánh dày', 'bánh cuốn', 'bánh giò', 'bánh xèo',
  'bánh tôm', 'bánh tiêu', 'bánh nếp', 'bánh gối', 'bánh khúc', 'bánh bột lọc',
  'bánh chưng', 'bánh tét', 'bánh rán mặn', 'trứng vịt lộn', 'trứng ngải cứu',
  'trứng gà ngải cứu', 'bánh',
]);

const LEAFY_PATTERN = phraseRegex([
  'rau muống', 'rau cải', 'cải bó xôi', 'cải ngọt', 'cải thìa', 'cải cúc', 'cải xanh',
  'cải xoăn', 'rau ngót', 'rau dền', 'mồng tơi', 'xà lách', 'cần tây', 'hành lá',
  'hành hoa', 'ngải cứu', 'rau thơm', 'rau má', 'rau đay', 'rau mùng tơi', 'rau rút',
  'rau kinh giới', 'tía tô', 'diếp cá', 'giá đỗ', 'hoa thiên lý',
]);

const PRODUCE_PATTERN = phraseRegex([
  'củ đậu', 'cà chua', 'dưa chuột', 'dưa leo', 'bắp cải', 'su hào', 'su su', 'cà rốt',
  'khoai tây', 'bí đỏ', 'bí xanh', 'bí đao', 'mướp', 'nấm', 'cà pháo', 'hành củ',
  'kiệu', 'măng', 'đậu phụ', 'đậu hũ', 'đậu cô ve', 'củ cải',
]);

const DRIED_OR_SNACK_PATTERN = phraseRegex([
  'khô', 'sấy', 'mứt', 'kẹo', 'sô cô la', 'socola', 'bim bim', 'thạch', 'snack',
  'bánh quy', 'bánh gạo', 'bánh sữa', 'bánh đậu xanh', 'bánh cốm', 'bánh bỏng gạo',
  'bánh rán đường', 'custas', 'kem',
]);

const FRUIT_PATTERN = phraseRegex([
  'xoài', 'chuối', 'táo tây', 'táo ta', 'vải thiều', 'thanh long', 'vú sữa', 'sầu riêng',
  'măng cụt', 'dưa hấu', 'dưa lê', 'dưa vàng', 'bưởi', 'cam', 'quýt', 'nhãn', 'mít',
  'ổi', 'nho', 'lê', 'kiwi', 'na', 'chôm chôm', 'đu đủ', 'đào', 'mận', 'quả bơ', 'bơ sáp',
]);

const EGG_PATTERN = phraseRegex([
  'trứng gà', 'trứng vịt', 'trứng chim cút', 'trứng cút',
]);

const DRINK_PATTERN = phraseRegex([
  'nước mía', 'nước ép', 'nước trà', 'nước chanh leo', 'trà hoa cúc', 'trà cúc', 'trà sữa',
  'cà phê', 'sinh tố', 'sữa tươi', 'sữa bò tươi', 'sữa đậu nành', 'sữa dê', 'sữa milo',
  'sữa ngô', 'sữa chua uống',
]);

const LIQUID_INGREDIENT_PATTERN = phraseRegex([
  'nước dùng', 'nước cốt', 'nước hầm', 'nước luộc', 'sữa gạo',
]);

const DAIRY_PACKAGED_PATTERN = phraseRegex([
  'phô mai', 'váng sữa', 'sữa đặc', 'sữa bột', 'sữa chua',
]);

const GRAIN_PATTERN = phraseRegex([
  'gạo', 'nếp', 'yến mạch', 'oats', 'ngũ cốc', 'bột mỳ', 'bột gạo', 'hạt điều', 'hạt sen',
]);

const MEAT_SEAFOOD_PATTERN = phraseRegex([
  'thịt lợn', 'thịt bò', 'thịt gà', 'thịt vịt', 'thịt ngan', 'cá ngừ sống', 'cá hồi',
  'cá thu', 'tôm', 'cua', 'mực', 'ngao', 'sò', 'ốc', 'hàu', 'xúc xích', 'giò',
]);

const CANNED_PATTERN = phraseRegex(['hộp', 'đóng hộp']);

function normalizeText(value) {
  return String(value || '').normalize('NFC').trim().replace(/\s+/g, ' ');
}

function formatAllowedUnitsLabel(allowedUnits) {
  return (allowedUnits || []).map(unit => UNIT_LABELS[unit] || unit).join(', ');
}

function resolveGroupKey(food) {
  const name = normalizeText(food?.name || food?.name_vi || food?.nameEnglish || '');
  const categoryId = food?.categoryId ? String(food.categoryId) : '';
  const hasCanned = CANNED_PATTERN.test(name);
  const hasDairyPackaged = DAIRY_PACKAGED_PATTERN.test(name);
  const hasDrink = DRINK_PATTERN.test(name);
  const hasLiquidIngredient = LIQUID_INGREDIENT_PATTERN.test(name);
  const hasSnack = DRIED_OR_SNACK_PATTERN.test(name);
  const isPrepared = PREPARED_PATTERN.test(name);

  if (categoryId && CATEGORY_ID_HINTS[categoryId]) {
    const hinted = CATEGORY_ID_HINTS[categoryId];
    if (hinted === 'fruit' && hasSnack) return 'snack_packaged';
    if (hinted === 'prepared' && EGG_PATTERN.test(name) && phraseRegex(['2 quả', 'luộc', 'lộn']).test(name) && !isPrepared) return 'egg';
    return hinted;
  }

  if (hasCanned && !hasDrink && !hasDairyPackaged) return 'canned_food';
  if (hasLiquidIngredient) return 'liquid_ingredient';
  if (hasDrink && !phraseRegex(['kẹo', 'bánh', 'kem', 'trứng']).test(name)) return 'liquid_drink';
  if (hasDairyPackaged) return 'dairy_packaged';
  if (hasSnack) return 'snack_packaged';

  if (!isPrepared) {
    if (LEAFY_PATTERN.test(name)) return 'leafy_vegetable';
    if (PRODUCE_PATTERN.test(name)) return 'vegetable_produce';
    if (FRUIT_PATTERN.test(name)) return 'fruit';
    if (EGG_PATTERN.test(name)) return 'egg';
    if (GRAIN_PATTERN.test(name)) return 'grain_dry';
    if (MEAT_SEAFOOD_PATTERN.test(name)) return 'meat_seafood';
  }

  if (isPrepared) return 'prepared';
  if (LEAFY_PATTERN.test(name)) return 'leafy_vegetable';
  if (PRODUCE_PATTERN.test(name)) return 'vegetable_produce';
  if (FRUIT_PATTERN.test(name)) return 'fruit';
  if (GRAIN_PATTERN.test(name)) return 'grain_dry';
  if (MEAT_SEAFOOD_PATTERN.test(name)) return 'meat_seafood';
  return 'general';
}

function classifyFoodMeasurement(food) {
  const key = resolveGroupKey(food);
  const spec = MEASUREMENT_GROUPS[key] || MEASUREMENT_GROUPS.general;
  const allowedUnits = [...spec.allowedUnits];
  return Object.freeze({
    group: spec.group,
    categoryLabel: spec.categoryLabel,
    defaultUnit: spec.defaultUnit,
    allowedUnits: Object.freeze(allowedUnits),
    stepByUnit: Object.freeze(Object.fromEntries(allowedUnits.map(unit => [unit, STEP_BY_UNIT[unit]]))),
    unitHint: `Đong theo: ${formatAllowedUnitsLabel(allowedUnits)}`,
  });
}

function isUnitAllowedForFood(food, unit) {
  const measurement = food?.measurement?.allowedUnits?.length ? food.measurement : classifyFoodMeasurement(food);
  return measurement.allowedUnits.includes(unit);
}

function areMetricPair(firstUnit, secondUnit, baseUnit, largeUnit) {
  return (firstUnit === baseUnit && secondUnit === largeUnit)
    || (firstUnit === largeUnit && secondUnit === baseUnit);
}

function convertMetricAmount(amount, fromUnit, toUnit) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (fromUnit === toUnit) return Number(value.toFixed(3));
  if (areMetricPair(fromUnit, toUnit, 'g', 'kg') || areMetricPair(fromUnit, toUnit, 'ml', 'l')) {
    const baseAmount = fromUnit === 'kg' || fromUnit === 'l' ? value * 1000 : value;
    const converted = toUnit === 'kg' || toUnit === 'l' ? baseAmount / 1000 : baseAmount;
    return Number(converted.toFixed(3));
  }
  return null;
}

function mergeQuantities(existingAmount, existingUnit, incomingAmount, incomingUnit) {
  const first = Number(existingAmount);
  const second = Number(incomingAmount);
  if (!Number.isFinite(first) || first <= 0 || !Number.isFinite(second) || second <= 0) {
    return null;
  }
  if (existingUnit === incomingUnit) {
    return {
      compatible: true,
      amount: Math.min(MAX_GROCERY_AMOUNT, Math.max(0.001, Number((first + second).toFixed(3)))),
      unit: existingUnit,
    };
  }
  const isMass = areMetricPair(existingUnit, incomingUnit, 'g', 'kg');
  const isVolume = areMetricPair(existingUnit, incomingUnit, 'ml', 'l');
  if (isMass || isVolume) {
    const targetUnit = isMass
      ? (existingUnit === 'kg' || incomingUnit === 'kg' ? 'kg' : 'g')
      : (existingUnit === 'l' || incomingUnit === 'l' ? 'l' : 'ml');
    const convertedFirst = convertMetricAmount(first, existingUnit, targetUnit);
    const convertedSecond = convertMetricAmount(second, incomingUnit, targetUnit);
    return {
      compatible: true,
      amount: Math.min(MAX_GROCERY_AMOUNT, Math.max(0.001, Number((convertedFirst + convertedSecond).toFixed(3)))),
      unit: targetUnit,
    };
  }
  return {
    compatible: false,
    amount: Math.min(MAX_GROCERY_AMOUNT, Number(second.toFixed(3))),
    unit: incomingUnit,
  };
}

function subtractQuantities(neededAmount, neededUnit, availableAmount, availableUnit) {
  const needed = Number(neededAmount);
  const available = Number(availableAmount);
  if (!Number.isFinite(needed) || needed <= 0 || !Number.isFinite(available) || available <= 0) {
    return { compatible: false };
  }
  const availableInNeeded = convertMetricAmount(available, availableUnit, neededUnit);
  if (availableInNeeded === null) return { compatible: false };
  const remainingAmount = Math.max(0, Number((needed - availableInNeeded).toFixed(3)));
  return {
    compatible: true,
    availableInNeededUnit: availableInNeeded,
    remainingAmount,
    unit: neededUnit,
    covered: remainingAmount <= 0,
  };
}

function isAssumedWaterIngredient(name, foodId = '') {
  const normalizedId = String(foodId || '').trim().toLowerCase();
  if (
    normalizedId.startsWith('ingredient:nuoc-hap-thu-')
    || normalizedId.startsWith('ingredient:nuoc-loc-')
    || normalizedId.startsWith('ingredient:nuoc-sach-')
  ) {
    return true;
  }
  const normalizedName = normalizeText(name);
  if (!normalizedName) return false;
  if (/^nuoc(?: (?:loc|sach|dun soi|dun soi de nguoi|soi|soi de nguoi|lanh|nong|am|may|uong|tinh khiet))?$/.test(normalizedName)) {
    return true;
  }
  return /^nuoc hap thu\b|^nuoc (?:dung de )?nau (?:com|gao)\b/.test(normalizedName);
}

module.exports = {
  MAX_GROCERY_AMOUNT,
  MEASUREMENT_GROUPS,
  MEASUREMENT_GROUP_ORDER,
  STEP_BY_UNIT,
  UNIT_LABELS,
  classifyFoodMeasurement,
  convertMetricAmount,
  formatAllowedUnitsLabel,
  isAssumedWaterIngredient,
  isUnitAllowedForFood,
  mergeQuantities,
  subtractQuantities,
};
