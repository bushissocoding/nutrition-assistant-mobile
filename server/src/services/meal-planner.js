const { acceptedEvidence, assessFoodAllergens, canonicalizeAllergen } = require('./allergen-evidence');
const loadHighs = require('highs');
const {
  AVOIDED_INGREDIENT_BY_ID,
  AVOIDED_INGREDIENT_SET,
  MAX_SPECIAL_DIETS,
  SPECIAL_DIET_BY_ID,
  SPECIAL_DIET_SET,
  evaluateMealPersonalization,
  evaluatePlanPersonalization,
} = require('../../../shared/domain/personalization.cjs');
const { MEAL_PLANNER_ALGORITHM_VERSION } = require('../../../shared/domain/meal-planner-version.cjs');
const { classifyRecipeRoles, classifyMealPolicy, MAX_FIXED_SERVING_GRAMS } = require('../../../shared/domain/meal-roles.cjs');

const ALGORITHM_VERSION = MEAL_PLANNER_ALGORITHM_VERSION;
const CORE_MEAL_SLOTS = ['Bữa sáng', 'Bữa trưa', 'Bữa tối'];
const SNACK_MEAL_SLOTS = ['Bữa phụ'];
const MEAL_SLOTS = [...CORE_MEAL_SLOTS, ...SNACK_MEAL_SLOTS];
const MIN_PORTION_GRAMS = 20;
const MAX_PORTION_GRAMS = 500;
const MAX_PORTIONS_PER_MEAL = 5;
const MAX_PORTIONS_PER_DAY = 12;
const MIN_COMBO_STAPLE_GRAMS = 80;
const MAX_BREAKFAST_COMBO_DISHES = 2;
const MAX_NOODLE_BASED_MAIN_MEALS = 1;
const MAX_XOI_MAIN_MEALS = 1;
const NUTRIENTS = {
  energyKcal: { unit: 'kcal', maximum: 100000 },
  proteinG: { unit: 'g', maximum: 10000 },
  carbohydrateG: { unit: 'g', maximum: 10000 },
  fatG: { unit: 'g', maximum: 10000 },
  fiberG: { unit: 'g', maximum: 10000 },
  sodiumMg: { unit: 'mg', maximum: 1000000 }
};
const NUTRIENT_KEYS = Object.keys(NUTRIENTS);
const DEFAULT_TARGETS = {
  energyKcal: { min: 1500, max: 2000 },
  proteinG: { min: 50, max: 90 },
  carbohydrateG: { min: 180, max: 280 },
  fatG: { min: 45, max: 75 },
  fiberG: { min: 25, max: 35 },
  sodiumMg: { min: 0, max: 2000 }
};
const CORE_MEAL_MIN_ENERGY_SHARE = 0.15;
const CORE_MEAL_MAX_ENERGY_SHARE = 0.45;
const SNACK_MAX_ENERGY_SHARE = 0.2;
const DISCLAIMER = 'Ước tính minh họa từ dữ liệu mẫu có ghi nguồn; không chẩn đoán, điều trị hoặc thay thế chỉ định của chuyên gia y tế.';
const LIMITATIONS = [
  'Đây là gợi ý prototype, không phải thực đơn điều trị hay tư vấn dinh dưỡng cá nhân.',
  'Giá ngân sách là midpoint của khoảng ước tính độ tin cậy thấp theo từng thực phẩm, chỉ bật trong prototype phát triển/kiểm thử; không phải báo giá cửa hàng.',
  'Danh sách dị ứng chỉ phản ánh nhãn trong catalog và không bảo đảm loại trừ nhiễm chéo.',
  'Nguồn một số giá trị dinh dưỡng đối chiếu chưa giữ được mã bản ghi và phiên bản phát hành; xem provenance của từng thành phần.',
  'Phân bổ năng lượng theo bữa dùng giới hạn sàng lọc chung của prototype, không phải mục tiêu cá nhân; món có khẩu phần cố định vượt giới hạn sẽ không được chọn thay vì bị chia nhỏ.'
];
const ALLOWED_REQUEST_FIELDS = new Set([
  'contractVersion', 'budgetVnd', 'allergies', 'excludedFoodIds', 'recentMealSignatures', 'recentDaySignatures', 'fixedMeals', 'excludedMealSignatures', 'preferences', 'dietaryVariety', 'includeSnack', 'specialDiets', 'avoidedIngredients', 'targets', 'hardLimits'
]);
const MAX_RECENT_MEAL_SIGNATURES = 128;
const DIETARY_VARIETY_VALUES = new Set(['simple', 'balanced', 'varied']);
let highsPromise;

function isCompleteMealForSlot(food, slot) {
  const roles = food?.mealRoles || {};
  return roles.completeMeal === true && roles.protein === true;
}

function getHighs() {
  if (!highsPromise) highsPromise = loadHighs();
  return highsPromise;
}

function round(value) {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

function roundVnd(value) {
  return Math.round(value);
}

function normalizeLabel(value) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('vi').trim().replace(/\s+/g, ' ');
}

class MealPlanValidationError extends Error {
  constructor(issues) {
    super('Dữ liệu tạo thực đơn không hợp lệ.');
    this.name = 'MealPlanValidationError';
    this.code = 'INVALID_MEAL_PLAN_REQUEST';
    this.issues = issues;
  }
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateRanges(value, path, issues) {
  if (!isRecord(value)) {
    issues.push({ path, code: 'INVALID_TYPE', message: 'Trường phải là object.' });
    return {};
  }

  const result = {};
  for (const key of Object.keys(value).sort()) {
    const rangePath = `${path}.${key}`;
    const nutrient = NUTRIENTS[key];
    if (!nutrient) {
      issues.push({ path: rangePath, code: 'UNSUPPORTED_NUTRIENT', message: 'Chỉ tiêu dinh dưỡng không được hỗ trợ.' });
      continue;
    }
    const range = value[key];
    if (!isRecord(range)) {
      issues.push({ path: rangePath, code: 'INVALID_TYPE', message: 'Khoảng dinh dưỡng phải là object.' });
      continue;
    }
    const unknownRangeFields = Object.keys(range).filter(field => !['min', 'max', 'unit'].includes(field)).sort();
    for (const field of unknownRangeFields) issues.push({ path: `${rangePath}.${field}`, code: 'UNKNOWN_FIELD', message: 'Trường không được hỗ trợ.' });
    if (range.unit !== undefined && range.unit !== nutrient.unit) {
      issues.push({ path: `${rangePath}.unit`, code: 'INVALID_UNIT', message: `Đơn vị phải là ${nutrient.unit}.` });
    }
    if (range.min === undefined && range.max === undefined) {
      issues.push({ path: rangePath, code: 'MISSING_RANGE_BOUND', message: 'Cần có min hoặc max.' });
      continue;
    }

    const normalized = { unit: nutrient.unit };
    for (const bound of ['min', 'max']) {
      if (range[bound] === undefined) continue;
      const number = range[bound];
      if (typeof number !== 'number' || !Number.isFinite(number)) {
        issues.push({ path: `${rangePath}.${bound}`, code: 'INVALID_TYPE', message: 'Giá trị phải là số hữu hạn.' });
      } else if (number < 0 || number > nutrient.maximum) {
        issues.push({ path: `${rangePath}.${bound}`, code: 'OUT_OF_RANGE', message: 'Giá trị phải nằm trong miền cho phép.' });
      } else {
        normalized[bound] = number;
      }
    }
    if (normalized.min !== undefined && normalized.max !== undefined && normalized.min > normalized.max) {
      issues.push({ path: rangePath, code: 'INVALID_RANGE', message: 'Giới hạn min không được lớn hơn max.' });
    }
    result[key] = normalized;
  }
  return result;
}

function validateStringList(value, path, issues, { maxItems, maxLength }) {
  if (!Array.isArray(value)) {
    issues.push({ path, code: 'INVALID_TYPE', message: 'Trường phải là danh sách chuỗi.' });
    return [];
  }
  if (value.length > maxItems) issues.push({ path, code: 'TOO_MANY_ITEMS', message: `Danh sách không được vượt quá ${maxItems} mục.` });
  const result = [];
  value.forEach((item, index) => {
    const itemPath = `${path}[${index}]`;
    if (typeof item !== 'string') {
      issues.push({ path: itemPath, code: 'INVALID_TYPE', message: 'Giá trị phải là chuỗi.' });
      return;
    }
    const trimmed = item.trim();
    if (!trimmed) {
      issues.push({ path: itemPath, code: 'REQUIRED', message: 'Giá trị không được để trống.' });
    } else if (trimmed.length > maxLength) {
      issues.push({ path: itemPath, code: 'TOO_LONG', message: `Giá trị không được vượt quá ${maxLength} ký tự.` });
    } else if (!result.some(existing => normalizeLabel(existing) === normalizeLabel(trimmed))) {
      result.push(trimmed);
    }
  });
  return result;
}

function validateMealSignatureList(value, path, issues, maximum) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.push({ path, code: 'INVALID_TYPE', message: 'Món gần đây phải là danh sách.' });
    return [];
  }
  if (value.length > maximum) issues.push({ path, code: 'TOO_MANY_ITEMS', message: `Chỉ nhận tối đa ${maximum} món gần đây.` });
  const signatures = [];
  value.slice(0, maximum).forEach((signature, index) => {
    const signaturePath = `${path}[${index}]`;
    if (!isRecord(signature) || Object.keys(signature).some(key => !['slot', 'foodIds'].includes(key))) {
      issues.push({ path: signaturePath, code: 'INVALID_SHAPE', message: 'Món gần đây cần có slot và foodIds.' });
      return;
    }
    if (!MEAL_SLOTS.includes(signature.slot)) {
      issues.push({ path: `${signaturePath}.slot`, code: 'INVALID_ENUM', message: 'Bữa ăn không được hỗ trợ.' });
    }
    if (!Array.isArray(signature.foodIds) || signature.foodIds.length < 1 || signature.foodIds.length > MAX_PORTIONS_PER_MEAL) {
      issues.push({ path: `${signaturePath}.foodIds`, code: 'INVALID_LENGTH', message: 'Món gần đây phải có từ 1 đến 5 thực phẩm.' });
      return;
    }
    const foodIds = [];
    signature.foodIds.forEach((foodId, foodIndex) => {
      if (typeof foodId !== 'string' || !foodId.trim() || foodId.length > 100) {
        issues.push({ path: `${signaturePath}.foodIds[${foodIndex}]`, code: 'INVALID_VALUE', message: 'Mã thực phẩm không hợp lệ.' });
      } else if (!foodIds.includes(foodId)) {
        foodIds.push(foodId);
      }
    });
    if (foodIds.length && MEAL_SLOTS.includes(signature.slot)) signatures.push({ slot: signature.slot, foodIds: foodIds.sort() });
  });
  return signatures;
}

function validateRecentDaySignatures(value, issues) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.push({ path: 'recentDaySignatures', code: 'INVALID_TYPE', message: 'Thực đơn gần đây phải là danh sách.' });
    return [];
  }
  if (value.length > 28) issues.push({ path: 'recentDaySignatures', code: 'TOO_MANY_ITEMS', message: 'Chỉ nhận tối đa 28 thực đơn gần đây.' });
  const days = [];
  value.slice(0, 28).forEach((day, dayIndex) => {
    const path = `recentDaySignatures[${dayIndex}]`;
    if (!isRecord(day) || Object.keys(day).some(key => key !== 'meals')) {
      issues.push({ path, code: 'INVALID_SHAPE', message: 'Thực đơn gần đây cần có danh sách meals.' });
      return;
    }
    const meals = validateMealSignatureList(day.meals, `${path}.meals`, issues, MEAL_SLOTS.length);
    if (meals.length >= CORE_MEAL_SLOTS.length
      && CORE_MEAL_SLOTS.every(slot => meals.some(meal => meal.slot === slot))) days.push({ meals });
    else if (Array.isArray(day.meals) && day.meals.length !== 0) {
      issues.push({ path: `${path}.meals`, code: 'INCOMPLETE_DAY', message: 'Thực đơn gần đây phải có đủ ba bữa.' });
    }
  });
  return days;
}

function validateFixedMeals(value, issues) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.push({ path: 'fixedMeals', code: 'INVALID_TYPE', message: 'Các bữa cần giữ lại phải là danh sách.' });
    return [];
  }
  if (value.length > MEAL_SLOTS.length) issues.push({ path: 'fixedMeals', code: 'TOO_MANY_ITEMS', message: 'Số bữa cần giữ lại vượt giới hạn.' });
  const meals = [];
  value.slice(0, MEAL_SLOTS.length).forEach((meal, mealIndex) => {
    const path = `fixedMeals[${mealIndex}]`;
    if (!isRecord(meal) || Object.keys(meal).some(key => !['slot', 'portions'].includes(key))) {
      issues.push({ path, code: 'INVALID_SHAPE', message: 'Bữa cần giữ lại phải có slot và portions.' });
      return;
    }
    if (!MEAL_SLOTS.includes(meal.slot)) {
      issues.push({ path: `${path}.slot`, code: 'INVALID_ENUM', message: 'Bữa ăn không được hỗ trợ.' });
      return;
    }
    if (meals.some(existing => existing.slot === meal.slot)) {
      issues.push({ path: `${path}.slot`, code: 'DUPLICATE_SLOT', message: 'Không thể giữ lại một bữa nhiều lần.' });
    }
    if (!Array.isArray(meal.portions) || meal.portions.length < 1 || meal.portions.length > MAX_PORTIONS_PER_MEAL) {
      issues.push({ path: `${path}.portions`, code: 'INVALID_LENGTH', message: 'Bữa cần giữ lại phải có từ 1 đến 5 thành phần.' });
      return;
    }
    const portions = [];
    meal.portions.forEach((portion, portionIndex) => {
      const portionPath = `${path}.portions[${portionIndex}]`;
      if (!isRecord(portion) || Object.keys(portion).some(key => !['foodId', 'grams'].includes(key))) {
        issues.push({ path: portionPath, code: 'INVALID_SHAPE', message: 'Thành phần cần có foodId và grams.' });
        return;
      }
      if (typeof portion.foodId !== 'string' || !portion.foodId.trim() || portion.foodId.length > 100) {
        issues.push({ path: `${portionPath}.foodId`, code: 'INVALID_VALUE', message: 'Mã thực phẩm không hợp lệ.' });
        return;
      }
      if (!Number.isSafeInteger(portion.grams) || portion.grams < MIN_PORTION_GRAMS || portion.grams > MAX_FIXED_SERVING_GRAMS) {
        issues.push({ path: `${portionPath}.grams`, code: 'OUT_OF_RANGE', message: `Khẩu phần phải là số nguyên từ ${MIN_PORTION_GRAMS} đến ${MAX_FIXED_SERVING_GRAMS} g; món cố định phải đúng khối lượng gốc.` });
        return;
      }
      if (portions.some(existing => existing.foodId === portion.foodId)) {
        issues.push({ path: `${portionPath}.foodId`, code: 'DUPLICATE_FOOD', message: 'Thành phần trong cùng một bữa không được lặp.' });
        return;
      }
      portions.push({ foodId: portion.foodId, grams: portion.grams });
    });
    if (portions.length === meal.portions.length && MEAL_SLOTS.includes(meal.slot)
      && !meals.some(existing => existing.slot === meal.slot)) {
      meals.push({ slot: meal.slot, portions: portions.sort((left, right) => left.foodId.localeCompare(right.foodId)) });
    }
  });
  return meals;
}

function validateMealPlanRequest(input, { foods } = {}) {
  const issues = [];
  if (!isRecord(input)) {
    throw new MealPlanValidationError([{ path: '$', code: 'INVALID_TYPE', message: 'Request phải là object.' }]);
  }

  for (const field of Object.keys(input).filter(key => !ALLOWED_REQUEST_FIELDS.has(key)).sort()) {
    issues.push({ path: field, code: 'UNKNOWN_FIELD', message: 'Trường không được hỗ trợ.' });
  }
  if (input.contractVersion !== undefined && input.contractVersion !== 1) {
    issues.push({ path: 'contractVersion', code: 'UNSUPPORTED_VERSION', message: 'Chỉ hỗ trợ contractVersion 1.' });
  }

  let budgetVnd;
  if (input.budgetVnd !== undefined) {
    if (typeof input.budgetVnd !== 'number' || !Number.isFinite(input.budgetVnd)) {
      issues.push({ path: 'budgetVnd', code: 'INVALID_TYPE', message: 'Ngân sách phải là số hữu hạn tính bằng VND.' });
    } else if (!Number.isSafeInteger(input.budgetVnd) || input.budgetVnd < 0 || input.budgetVnd > 10000000) {
      issues.push({ path: 'budgetVnd', code: 'OUT_OF_RANGE', message: 'Ngân sách phải là số nguyên từ 0 đến 10000000 VND.' });
    } else {
      budgetVnd = input.budgetVnd;
    }
  }

  const allergies = input.allergies === undefined ? [] : validateStringList(input.allergies, 'allergies', issues, { maxItems: 20, maxLength: 80 });
  const excludedFoodIds = input.excludedFoodIds === undefined ? [] : validateStringList(input.excludedFoodIds, 'excludedFoodIds', issues, { maxItems: 100, maxLength: 100 });
  const recentMealSignatures = validateMealSignatureList(input.recentMealSignatures, 'recentMealSignatures', issues, MAX_RECENT_MEAL_SIGNATURES);
  const recentDaySignatures = validateRecentDaySignatures(input.recentDaySignatures, issues);
  const fixedMeals = validateFixedMeals(input.fixedMeals, issues);
  const excludedMealSignatures = validateMealSignatureList(input.excludedMealSignatures, 'excludedMealSignatures', issues, 100);
  if (Array.isArray(foods)) {
    const knownIds = new Set(foods.map(food => food?.id).filter(id => typeof id === 'string'));
    excludedFoodIds.forEach((foodId, index) => {
      if (!knownIds.has(foodId)) issues.push({ path: `excludedFoodIds[${index}]`, code: 'UNKNOWN_FOOD', message: 'Mã thực phẩm không có trong catalog.' });
    });
    recentMealSignatures.forEach((signature, index) => signature.foodIds.forEach((foodId, foodIndex) => {
      if (!knownIds.has(foodId)) issues.push({ path: `recentMealSignatures[${index}].foodIds[${foodIndex}]`, code: 'UNKNOWN_FOOD', message: 'Mã thực phẩm không có trong catalog.' });
    }));
    excludedMealSignatures.forEach((signature, index) => signature.foodIds.forEach((foodId, foodIndex) => {
      if (!knownIds.has(foodId)) issues.push({ path: `excludedMealSignatures[${index}].foodIds[${foodIndex}]`, code: 'UNKNOWN_FOOD', message: 'Mã thực phẩm không có trong catalog.' });
    }));
    recentDaySignatures.forEach((day, dayIndex) => day.meals.forEach((signature, mealIndex) => signature.foodIds.forEach((foodId, foodIndex) => {
      if (!knownIds.has(foodId)) issues.push({ path: `recentDaySignatures[${dayIndex}].meals[${mealIndex}].foodIds[${foodIndex}]`, code: 'UNKNOWN_FOOD', message: 'Mã thực phẩm không có trong catalog.' });
    })));
    fixedMeals.forEach((meal, mealIndex) => meal.portions.forEach((portion, portionIndex) => {
      if (!knownIds.has(portion.foodId)) issues.push({ path: `fixedMeals[${mealIndex}].portions[${portionIndex}].foodId`, code: 'UNKNOWN_FOOD', message: 'Mã thực phẩm không có trong catalog.' });
    }));
  }

  let preferences = '';
  if (input.preferences !== undefined) {
    if (typeof input.preferences !== 'string') issues.push({ path: 'preferences', code: 'INVALID_TYPE', message: 'Sở thích phải là chuỗi.' });
    else if (input.preferences.length > 200) issues.push({ path: 'preferences', code: 'TOO_LONG', message: 'Sở thích không được vượt quá 200 ký tự.' });
    else preferences = input.preferences.trim();
  }

  const dietaryVariety = input.dietaryVariety === undefined ? 'balanced' : input.dietaryVariety;
  if (!DIETARY_VARIETY_VALUES.has(dietaryVariety)) {
    issues.push({ path: 'dietaryVariety', code: 'INVALID_ENUM', message: 'Mức độ phong phú thực đơn không hợp lệ.' });
  }

  if (input.includeSnack !== undefined && typeof input.includeSnack !== 'boolean') {
    issues.push({ path: 'includeSnack', code: 'INVALID_TYPE', message: 'Lựa chọn bữa phụ phải là true hoặc false.' });
  }
  const includeSnack = input.includeSnack === true;

  function validateEnumList(value, path, allowed, maximum) {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      issues.push({ path, code: 'INVALID_TYPE', message: 'Trường phải là danh sách chuỗi.' });
      return [];
    }
    if (value.length > maximum) issues.push({ path, code: 'TOO_MANY_ITEMS', message: `Danh sách không được vượt quá ${maximum} mục.` });
    const result = [];
    value.forEach((item, index) => {
      if (typeof item !== 'string' || !allowed.has(item)) {
        issues.push({ path: `${path}[${index}]`, code: 'INVALID_ENUM', message: 'Lựa chọn không được hỗ trợ.' });
      } else if (result.includes(item)) {
        issues.push({ path: `${path}[${index}]`, code: 'DUPLICATE_ITEM', message: 'Không thể chọn trùng lựa chọn.' });
      } else {
        result.push(item);
      }
    });
    return result;
  }

  const specialDiets = validateEnumList(input.specialDiets, 'specialDiets', SPECIAL_DIET_SET, MAX_SPECIAL_DIETS);
  const avoidedIngredients = validateEnumList(input.avoidedIngredients, 'avoidedIngredients', AVOIDED_INGREDIENT_SET, AVOIDED_INGREDIENT_SET.size);

  const targets = input.targets === undefined ? {} : validateRanges(input.targets, 'targets', issues);
  const hardLimits = input.hardLimits === undefined ? {} : validateRanges(input.hardLimits, 'hardLimits', issues);
  if (issues.length) throw new MealPlanValidationError(issues);
  return { contractVersion: 1, ...(budgetVnd === undefined ? {} : { budgetVnd }), allergies, excludedFoodIds, recentMealSignatures, recentDaySignatures, fixedMeals, excludedMealSignatures, preferences, dietaryVariety, includeSnack, specialDiets, avoidedIngredients, targets, hardLimits };
}

function registeredProvenance(provenance, sources) {
  if (!provenance || typeof provenance.sourceId !== 'string' || typeof provenance.edition !== 'string' || !provenance.edition.trim() || typeof provenance.method !== 'string' || !provenance.method.trim()) return null;
  const source = sources.find(item => item.id === provenance.sourceId);
  if (!source) return null;
  return {
    sourceId: source.id,
    sourceName: source.name,
    sourceUrl: source.url || null,
    sourceRecordId: provenance.sourceRecordId || null,
    edition: provenance.edition,
    method: provenance.method
  };
}

function nutritionProvenance(food, sources) {
  const reference = registeredProvenance(food?.provenance?.groups?.nutrition, sources);
  if (!reference || typeof food.version !== 'string' || !food.version.trim()) return null;
  const servingReference = registeredProvenance(food?.provenance?.groups?.serving, sources);
  return {
    foodVersion: food.version,
    catalogVersion: null,
    sourceId: reference.sourceId,
    sourceName: reference.sourceName,
    sourceUrl: reference.sourceUrl,
    sourceRecordId: reference.sourceRecordId,
    edition: reference.edition,
    method: reference.method,
    reviewStatus: food.review?.status || 'unspecified',
    servingSource: servingReference
  };
}

function foodPrice(food, sources, catalog) {
  const price = food?.price;
  const provenance = registeredProvenance(price?.provenance, sources);
  const source = provenance && sources.find(item => item.id === provenance.sourceId);
  const traceableRecord = typeof provenance?.sourceRecordId === 'string'
    && provenance.sourceRecordId.trim()
    && !/unknown|not-recorded|uncaptured/i.test(provenance.edition);
  const validShape = price?.unit === 'VND'
    && price.basis === '100g'
    && Number.isSafeInteger(price.valueVndPer100g)
    && price.valueVndPer100g >= 0
    && typeof price.version === 'string'
    && price.version.trim()
    && provenance
    && traceableRecord;
  if (price?.status === 'estimated') {
    const demoEstimate = catalog?.status === 'development-snapshot'
      && catalog.environmentScope === 'development-and-test-only'
      && price.budgetEligible === true
      && price.estimateType === 'category-range-midpoint'
      && source?.kind === 'internal'
      && source.id === 'project-price-estimates';
    if (!validShape || !demoEstimate) return { value: null, unit: 'VND', status: 'missing', reason: 'Giá ước tính không có nguồn, đơn vị hoặc phiên bản hợp lệ.' };
    return {
      value: price.valueVndPer100g,
      unit: 'VND',
      status: 'estimated',
      basis: '100g',
      version: price.version,
      estimateType: price.estimateType,
      budgetEligible: true,
      provenance,
    };
  }
  const usableSource = (source?.kind === 'external' && source.rights?.redistributionStatus === 'permitted')
    || (catalog?.status === 'synthetic-fixture' && source?.kind === 'synthetic-fixture');
  if (!validShape || price.status !== 'reported' || !usableSource) {
    return { value: null, unit: 'VND', status: 'missing', reason: 'Chưa có giá có nguồn và phiên bản để đánh giá chi phí.' };
  }
  return { value: price.valueVndPer100g, unit: 'VND', status: 'reported', basis: '100g', version: price.version, provenance };
}

function emptyTotals() {
  return Object.fromEntries(NUTRIENT_KEYS.map(key => [key, 0]));
}

function addTotals(target, values) {
  for (const key of NUTRIENT_KEYS) target[key] += values[key];
  return target;
}

function finishTotals(values) {
  return Object.fromEntries(NUTRIENT_KEYS.map(key => [key, round(values[key])]));
}

function totalsForPortions(portions, foodById) {
  const totals = emptyTotals();
  for (const portion of portions) {
    const food = foodById.get(portion.foodId);
    for (const key of NUTRIENT_KEYS) totals[key] += food.per100g[key] * portion.grams / 100;
  }
  return finishTotals(totals);
}

function compareLimits(totals, hardLimits) {
  return Object.entries(hardLimits).every(([key, range]) =>
    (range.min === undefined || totals[key] >= range.min) &&
    (range.max === undefined || totals[key] <= range.max));
}

function targetPenalty(totals, targets) {
  let score = 0;
  for (const [key, range] of Object.entries(targets)) {
    if (range.min !== undefined && totals[key] < range.min) score += ((range.min - totals[key]) / Math.max(range.min, 1)) ** 2;
    if (range.max !== undefined && totals[key] > range.max) score += ((totals[key] - range.max) / Math.max(range.max, 1)) ** 2;
  }
  return Math.round(score * 1000000) / 1000000;
}

function parsePreferenceDirectives(preferences) {
  const positivePhrases = [];
  const negativeEntries = [];
  const segments = String(preferences || '').split(/[;\n.]+/).map(s => s.trim()).filter(Boolean);
  for (const segment of segments) {
    let inNegativeList = false;
    const clauses = segment.split(',').map(s => s.trim()).filter(Boolean);
    for (const clause of clauses) {
      const negMatch = clause.match(/^(?:không|ko|tránh|kiêng|đừng|bỏ|no|avoid|without)\s+(.+)$/iu);
      const posMatch = clause.match(/^(?:thích|ưu tiên|muốn|thêm|tăng|nhiều|cần)\s+(.+)$/iu);
      let target = clause;
      if (negMatch) {
        inNegativeList = true;
        target = negMatch[1].replace(/^(?:ăn|uống|dùng|món|đồ|thịt)\s+/iu, '').trim();
      } else if (posMatch) {
        inNegativeList = false;
        target = posMatch[1].replace(/^(?:ăn|uống|dùng|món|đồ)\s+/iu, '').trim();
      } else if (inNegativeList) {
        target = clause.replace(/^thịt\s+/iu, '').trim();
      }
      const phrase = normalizeLabel(target);
      if (phrase.length <= 1) continue;
      if (inNegativeList) negativeEntries.push({ phrase, raw: target });
      else positivePhrases.push(phrase);
    }
  }
  const positiveWords = positivePhrases.flatMap(phrase => phrase.split(/\s+/).filter(word => word.length > 1));
  const negativePhrases = [];
  const rawNegativeByPhrase = new Map();
  for (const entry of negativeEntries) {
    if (!rawNegativeByPhrase.has(entry.phrase)) {
      negativePhrases.push(entry.phrase);
      rawNegativeByPhrase.set(entry.phrase, entry.raw);
    }
  }
  const negativeWords = negativePhrases.flatMap(phrase => phrase.split(/\s+/).filter(word => word.length > 1));
  return {
    words: [...new Set(positiveWords)],
    phrases: [...new Set(positivePhrases)],
    negativeWords: [...new Set(negativeWords)],
    negativePhrases,
    rawNegativeByPhrase,
  };
}

function phraseMatchesText(normalizedText, phrase) {
  return (` ${normalizedText} `).includes(` ${phrase} `);
}

function preferenceMatches(meals, preferences) {
  const { words, phrases, negativePhrases, rawNegativeByPhrase } = parsePreferenceDirectives(preferences);
  const text = normalizeLabel(meals.flatMap(meal => [meal.name, ...meal.portions.flatMap(portion => [portion.food, ...(portion.aliases || [])])]).join(' '));
  const matched = words.filter(word => phraseMatchesText(text, word) || phrases.some(p => p.includes(word) && phraseMatchesText(text, p)));
  const violatedNegativeLabels = negativePhrases
    .filter(phrase => phraseMatchesText(text, phrase))
    .map(phrase => rawNegativeByPhrase.get(phrase) || phrase);
  return { words, matched, violatedNegativeLabels };
}

function isComboAccompanimentFood(food) {
  const roles = food?.mealRoles || {};
  if (roles.soup === true) return true;
  if (roles.vegetable !== true) return false;
  return !/^thit\b.*\bkho\b/.test(canonicalDishName(food));
}

function ingredientDiversity(meals) {
  const foodIds = meals.flatMap(meal => meal.portions.map(portion => portion.foodId));
  return { unique: new Set(foodIds).size, total: foodIds.length };
}

function dietaryVarietyPenalty(meals, dietaryVariety) {
  const diversity = ingredientDiversity(meals);
  if (dietaryVariety === 'simple') return diversity.unique;
  if (dietaryVariety === 'varied') return -diversity.unique;
  return Math.abs(diversity.unique - Math.ceil(diversity.total * 0.65));
}

function lpNumber(value) {
  return Number(value.toPrecision(12)).toString();
}

function lpExpression(terms) {
  const nonzero = terms.filter(term => Number.isFinite(term.coefficient) && term.coefficient !== 0);
  if (!nonzero.length) return '0';
  return nonzero.map((term, index) => {
    const sign = term.coefficient < 0 ? '-' : '+';
    const coefficient = lpNumber(Math.abs(term.coefficient));
    return `${index === 0 && sign === '+' ? '' : `${sign} `}${coefficient} ${term.name}`;
  }).join(' ');
}

function addConstraint(lines, name, terms, operator, bound) {
  lines.push(` ${name}: ${lpExpression(terms)} ${operator} ${lpNumber(bound)}`);
}

function mealEnergyBounds(slot, request) {
  if (request.mealEnergyDistribution !== true || request.hardLimits?.energyKcal) return {};
  const dailyReferenceMinimum = request.targets.energyKcal?.min ?? DEFAULT_TARGETS.energyKcal.min;
  if (CORE_MEAL_SLOTS.includes(slot)) {
    return {
      min: dailyReferenceMinimum * CORE_MEAL_MIN_ENERGY_SHARE,
      max: dailyReferenceMinimum * CORE_MEAL_MAX_ENERGY_SHARE,
    };
  }
  return { max: dailyReferenceMinimum * SNACK_MAX_ENERGY_SHARE };
}

function canonicalDishName(food) {
  return normalizeLabel(food?.name) || normalizeLabel(food?.id);
}

function buildFoodIndexesByDishName(foods) {
  const indexesByDishName = new Map();
  foods.forEach((food, index) => {
    const dishName = canonicalDishName(food);
    const indexes = indexesByDishName.get(dishName) || [];
    indexes.push(index);
    indexesByDishName.set(dishName, indexes);
  });
  return indexesByDishName;
}

function isBaseRiceFood(food) {
  const dishName = canonicalDishName(food);
  return food?.mealRoles?.staple === true
    && !food?.mealRoles?.protein
    && !food?.mealRoles?.completeMeal
    && /^com (?:te|trang|nam)(?: |$)/.test(dishName);
}

function isPlainSteamedRice(food) {
  const dishName = canonicalDishName(food);
  return food?.mealRoles?.staple === true
    && !food?.mealRoles?.protein
    && !food?.mealRoles?.completeMeal
    && /^com (?:te|trang)(?: |$)/.test(dishName);
}

function isCooldownExemptStaple(food, request, foods, relaxStapleCooldown) {
  if (relaxStapleCooldown && isBaseRiceFood(food)) return true;
  return request?.mealEnergyDistribution === true && Array.isArray(foods) && foods.length > 20 && isPlainSteamedRice(food);
}

function allowsDailyLunchDinnerRice(food, request, foods, relaxStapleCooldown) {
  if (relaxStapleCooldown && isBaseRiceFood(food)) return true;
  return request?.mealEnergyDistribution === true
    && Array.isArray(foods)
    && foods.length > 20
    && ((request.recentMealSignatures?.length || 0) > 0 || (request.recentDaySignatures?.length || 0) > 0)
    && isPlainSteamedRice(food);
}

function splitCooldownSignatures(signatures) {
  if (!Array.isArray(signatures) || !signatures.length) return { strictSignatures: [], relaxableOlderSignatures: [] };
  const breakfastIndices = signatures.reduce((acc, sig, idx) => (sig?.slot === 'Bữa sáng' ? [...acc, idx] : acc), []);
  if (breakfastIndices.length >= 2) {
    const splitAt = breakfastIndices[breakfastIndices.length - 1];
    return {
      strictSignatures: signatures.slice(splitAt),
      relaxableOlderSignatures: signatures.slice(0, splitAt),
    };
  }
  if (signatures.length >= 6) {
    const splitAt = Math.ceil(signatures.length / 2);
    return {
      strictSignatures: signatures.slice(splitAt),
      relaxableOlderSignatures: signatures.slice(0, splitAt),
    };
  }
  return { strictSignatures: signatures, relaxableOlderSignatures: [] };
}

function buildExcludedDishNamesBySlot(foods, request) {
  const bySlot = new Map(MEAL_SLOTS.map(slot => [slot, new Set()]));
  const excludedSignatures = Array.isArray(request?.excludedMealSignatures) ? request.excludedMealSignatures : [];
  if (!excludedSignatures.length) return bySlot;
  const foodById = new Map((foods || []).map(food => [food.id, food]));
  const fixedMeals = Array.isArray(request?.fixedMeals) ? request.fixedMeals : [];
  const fixedFoodIdsBySlot = new Map(fixedMeals.map(meal => [meal.slot, new Set((meal.portions || []).map(portion => portion.foodId))]));
  const allFixedFoodIds = new Set(fixedMeals.flatMap(meal => (meal.portions || []).map(portion => portion.foodId)));

  for (const signature of excludedSignatures) {
    if (!MEAL_SLOTS.includes(signature?.slot)) continue;
    for (const foodId of signature.foodIds || []) {
      const food = foodById.get(foodId);
      const dishName = food ? canonicalDishName(food) : null;
      if (!dishName) continue;
      if (!fixedFoodIdsBySlot.get(signature.slot)?.has(foodId)) {
        bySlot.get(signature.slot).add(dishName);
      }
      if (!allFixedFoodIds.has(foodId)) {
        for (const slot of MEAL_SLOTS) {
          if (!fixedFoodIdsBySlot.has(slot)) bySlot.get(slot).add(dishName);
        }
      }
    }
  }
  return bySlot;
}

function isFixedMealStructurallyComplete(meal, foodById) {
  const slot = meal?.slot;
  const portions = Array.isArray(meal?.portions) ? meal.portions : [];
  if (!portions.length || !MEAL_SLOTS.includes(slot)) return false;
  if (SNACK_MEAL_SLOTS.includes(slot)) return portions.length === 1 && foodById.get(portions[0].foodId)?.mealRoles?.snack === true;
  const items = portions.map(portion => ({ portion, food: foodById.get(portion.foodId) }));
  if (items.some(item => !item.food)) return false;
  const roles = items.map(item => item.food.mealRoles || {});
  if (!roles.some(role => role.protein === true)) return false;
  const completeIndexes = items.map((item, idx) => isCompleteMealForSlot(item.food, slot) ? idx : -1).filter(idx => idx >= 0);
  if (completeIndexes.length) return items.length === 1 && (slot !== 'Bữa sáng' || roles[0]?.protein === true);
  if (slot === 'Bữa sáng') {
    return items.length === MAX_BREAKFAST_COMBO_DISHES
      && roles.some(role => role.staple === true)
      && items.reduce((sum, item) => sum + (item.food.mealRoles?.staple ? item.portion.grams : 0), 0) >= MIN_COMBO_STAPLE_GRAMS;
  }
  return items.length >= 2
    && items.length <= 3
    && roles.some(role => role.staple === true)
    && items.some(item => isComboAccompanimentFood(item.food))
    && items.reduce((sum, item) => sum + (item.food.mealRoles?.staple ? item.portion.grams : 0), 0) >= MIN_COMBO_STAPLE_GRAMS;
}

function buildPastDishFrequency(recentDaySignatures, foodIndexesById, foods) {
  const freq = new Map();
  if (!Array.isArray(recentDaySignatures) || !recentDaySignatures.length) return freq;
  const total = recentDaySignatures.length;
  recentDaySignatures.forEach((day, idx) => {
    // Slightly stronger freshness weight for the most recent 4 days
    const recencyWeight = idx >= total - 4 ? 1.3 : 0.8;
    const seenToday = new Set();
    for (const sig of day.meals || []) {
      for (const foodId of sig.foodIds || []) {
        const foodIdx = foodIndexesById.get(foodId);
        if (foodIdx === undefined) continue;
        const food = foods[foodIdx];
        if (isBaseRiceFood(food)) continue;
        const dishName = canonicalDishName(food);
        if (seenToday.has(dishName)) continue;
        seenToday.add(dishName);
        freq.set(dishName, (freq.get(dishName) || 0) + recencyWeight);
      }
    }
  });
  return freq;
}

function buildMilp({ foods, request, goals, prices, includeHardLimits = true, includeBudget = true, objectiveMode = 'targets', preferencesRelaxed = false, relaxStapleCooldown = false, relaxOldestCooldownDay = false }) {
  const objective = [];
  const constraints = [];
  const integerVariables = [];
  const binaryVariables = [];
  const portionSelectionVariables = [];
  const foodIndexesById = new Map(foods.map((food, index) => [food.id, index]));
  const foodIndexesByDishName = buildFoodIndexesByDishName(foods);
  const pastDishFrequency = buildPastDishFrequency(request.recentDaySignatures, foodIndexesById, foods);
  const { phrases: preferencePhrases, negativePhrases } = parsePreferenceDirectives(request.preferences);
  const { strictSignatures, relaxableOlderSignatures } = relaxOldestCooldownDay
    ? splitCooldownSignatures(request.recentMealSignatures)
    : { strictSignatures: request.recentMealSignatures, relaxableOlderSignatures: [] };
  const olderCooldownDishNames = new Set();
  for (const signature of relaxableOlderSignatures) {
    for (const foodId of signature.foodIds || []) {
      const idx = foodIndexesById.get(foodId);
      if (idx === undefined) continue;
      const food = foods[idx];
      if (!isBaseRiceFood(food)) olderCooldownDishNames.add(canonicalDishName(food));
    }
  }
  const selectionPenalty = request.dietaryVariety === 'simple' ? 0.5 : request.dietaryVariety === 'varied' ? 0.02 : 0.1;
  const pastRepeatWeight = request.dietaryVariety === 'simple' ? 2.5 : request.dietaryVariety === 'varied' ? 24 : 15;

  foods.forEach((food, foodIndex) => {
    const normalizedFoodName = normalizeLabel([food.name, ...(food.aliases || [])].join(' '));
    const dishName = canonicalDishName(food);
    const matchedWords = preferencePhrases.filter(phrase => phraseMatchesText(normalizedFoodName, phrase)).length;
    const matchedNegativeWords = negativePhrases.filter(phrase => phraseMatchesText(normalizedFoodName, phrase)).length;
    const pastFreq = pastDishFrequency.get(dishName) || 0;
    const pastRepeatPenalty = (pastFreq + 0.55 * pastFreq * pastFreq) * pastRepeatWeight;
    const olderCooldownPenalty = olderCooldownDishNames.has(dishName) ? 45 : 0;
    const personalization = evaluateMealPersonalization({
      name: food.name,
      tags: food.tags,
      aliases: food.aliases || [],
      portions: [{ food: food.name, aliases: food.aliases || [] }],
    }, request);
    const violationCount = personalization.violatedDiets.length + personalization.violatedIngredients.length;
    const personalizationPenalty = violationCount * (preferencesRelaxed ? 50 : 1000000) + matchedNegativeWords * 25;
    const price = prices.get(food.id);
    MEAL_SLOTS.forEach((slot, mealIndex) => {
      const portion = `g_${foodIndex}_${mealIndex}`;
      const selected = `y_${foodIndex}_${mealIndex}`;
      integerVariables.push(portion);
      binaryVariables.push(selected);
      portionSelectionVariables.push(selected);
      const roles = food.mealRoles || {};
      const policy = food.mealPolicy;
      if (!policy.allowedSlots.includes(slot)) {
        addConstraint(constraints, `allowed_slot_${foodIndex}_${mealIndex}`, [{ name: selected, coefficient: 1 }], '=', 0);
      }
      if (SNACK_MEAL_SLOTS.includes(slot) && (roles.snack !== true || request.includeSnack !== true)) {
        addConstraint(constraints, `snack_food_only_${foodIndex}_${mealIndex}`, [{ name: selected, coefficient: 1 }], '=', 0);
      } else if (CORE_MEAL_SLOTS.includes(slot) && roles.snack === true && roles.completeMeal !== true) {
        addConstraint(constraints, `no_core_snack_${foodIndex}_${mealIndex}`, [{ name: selected, coefficient: 1 }], '=', 0);
      }
      const lunchXoiPenalty = slot === 'Bữa trưa' && /^xoi(?: |$)/.test(dishName) ? 120 : 0;
      const sweetXoiPenalty = /^xoi (?:dua|gac|do xanh|do den|vo)(?: |$)/.test(dishName) && roles.completeMeal !== true ? 400 : 0;
      const breakfastRicePenalty = slot === 'Bữa sáng' && isBaseRiceFood(food) ? 35 : 0;
      objective.push({ name: selected, coefficient: objectiveMode === 'cost'
        ? 0.000001
        : personalizationPenalty + (objectiveMode === 'feasibility' ? 0.000001 : selectionPenalty + pastRepeatPenalty + olderCooldownPenalty + lunchXoiPenalty + sweetXoiPenalty + breakfastRicePenalty - matchedWords * 0.02) + foodIndex * 0.000001 });
      if (objectiveMode === 'cost' && price) objective.push({ name: portion, coefficient: price.value / 100 });
      addConstraint(constraints, `portion_min_${foodIndex}_${mealIndex}`, [
        { name: portion, coefficient: 1 }, { name: selected, coefficient: -policy.minGrams }
      ], '>=', 0);
      addConstraint(constraints, `portion_max_${foodIndex}_${mealIndex}`, [
        { name: portion, coefficient: 1 }, { name: selected, coefficient: -policy.maxGrams }
      ], '<=', 0);
    });
  });

  for (let mealIndex = 0; mealIndex < MEAL_SLOTS.length; mealIndex += 1) {
    const selected = foods.map((_food, foodIndex) => ({ name: `y_${foodIndex}_${mealIndex}`, coefficient: 1 }));
    const slot = MEAL_SLOTS[mealIndex];
    const energyBounds = mealEnergyBounds(slot, request);
    const energyTerms = foods.map((food, foodIndex) => ({
      name: `g_${foodIndex}_${mealIndex}`,
      coefficient: food.per100g.energyKcal / 100,
    }));
    if (energyBounds.min !== undefined) addConstraint(constraints, `meal_energy_min_${mealIndex}`, energyTerms, '>=', energyBounds.min);
    if (energyBounds.max !== undefined) addConstraint(constraints, `meal_energy_max_${mealIndex}`, energyTerms, '<=', energyBounds.max);
    if (CORE_MEAL_SLOTS.includes(slot)) {
      addConstraint(constraints, `meal_min_${mealIndex}`, selected, '>=', 1);
      addConstraint(constraints, `meal_max_${mealIndex}`, selected, '<=', MAX_PORTIONS_PER_MEAL);
      const bowlMode = `mode_bowl_${mealIndex}`;
      const comboMode = `mode_combo_${mealIndex}`;
      binaryVariables.push(bowlMode, comboMode);
      addConstraint(constraints, `meal_mode_${mealIndex}`,
        [bowlMode, comboMode].map(name => ({ name, coefficient: 1 })), '=', 1);
      const roleSelection = role => foods.map((food, foodIndex) => ({
        name: `y_${foodIndex}_${mealIndex}`,
        coefficient: role === 'completeMeal'
          ? (isCompleteMealForSlot(food, slot) ? 1 : 0)
          : food.mealRoles?.[role] === true ? 1 : 0,
      }));
      addConstraint(constraints, `meal_bowl_role_${mealIndex}`,
        [...roleSelection('completeMeal'), { name: bowlMode, coefficient: -1 }], '=', 0);
      addConstraint(constraints, `meal_bowl_alone_${mealIndex}`,
        [...selected, { name: bowlMode, coefficient: MAX_PORTIONS_PER_MEAL - 1 }], '<=', MAX_PORTIONS_PER_MEAL);
      addConstraint(constraints, `meal_protein_${mealIndex}`, roleSelection('protein'), '>=', 1);
      addConstraint(constraints, `meal_combo_multiple_dishes_${mealIndex}`,
        [...selected, { name: comboMode, coefficient: -2 }], '>=', 0);
      addConstraint(constraints, `meal_combo_max_three_dishes_${mealIndex}`,
        [...selected, { name: comboMode, coefficient: MAX_PORTIONS_PER_MEAL - (slot === 'Bữa sáng' ? MAX_BREAKFAST_COMBO_DISHES : 3) }], '<=', MAX_PORTIONS_PER_MEAL);
      addConstraint(constraints, `meal_combo_total_mass_${mealIndex}`,
        [...foods.flatMap((food, foodIndex) => isCompleteMealForSlot(food, slot) ? [] : [{
          name: `g_${foodIndex}_${mealIndex}`, coefficient: 1,
        }]),
          { name: comboMode, coefficient: -650 }], '<=', 0);
      addConstraint(constraints, `meal_combo_staple_${mealIndex}`,
        [...roleSelection('staple'), { name: comboMode, coefficient: -1 }], '>=', 0);
      addConstraint(constraints, `meal_combo_staple_portion_${mealIndex}`,
        [...foods.flatMap((food, foodIndex) => food.mealRoles?.staple === true ? [{
          name: `g_${foodIndex}_${mealIndex}`, coefficient: 1,
        }] : []), { name: comboMode, coefficient: -MIN_COMBO_STAPLE_GRAMS }], '>=', 0);
      addConstraint(constraints, `meal_combo_protein_${mealIndex}`,
        [...roleSelection('protein'), { name: comboMode, coefficient: -1 }], '>=', 0);
      const accompanimentTerms = foods.map((food, foodIndex) => ({
        name: `y_${foodIndex}_${mealIndex}`,
        coefficient: isComboAccompanimentFood(food) ? 1 : 0,
      }));
      if (slot !== 'Bữa sáng') {
        addConstraint(constraints, `meal_combo_accompaniment_${mealIndex}`,
          [...accompanimentTerms, { name: comboMode, coefficient: -1 }], '>=', 0);
      }
      if (foods.length > 20) {
        const SAME_MEAL_INGREDIENT_GUARDS = ['cu cai', 'rau muong', 'muop dang', 'bi xanh', 'bi do', 'dau phu', 'su hao', 'khoai tay'];
        for (const key of SAME_MEAL_INGREDIENT_GUARDS) {
          const matchingTerms = foods.flatMap((food, foodIndex) => {
            if (isCompleteMealForSlot(food, slot)) return [];
            return phraseMatchesText(canonicalDishName(food), key) ? [{ name: `y_${foodIndex}_${mealIndex}`, coefficient: 1 }] : [];
          });
          if (matchingTerms.length > 1) {
            addConstraint(constraints, `meal_no_dup_${key.replace(/\s+/g, '_')}_${mealIndex}`, matchingTerms, '<=', 1);
          }
        }
      }
    } else {
      addConstraint(constraints, `meal_max_${mealIndex}`, selected, '<=', 1);
      addConstraint(constraints, `meal_min_${mealIndex}`, selected, '>=', request.includeSnack ? 1 : 0);
    }
  }

  [...foodIndexesByDishName.entries()].forEach(([dishName, indexes], dishIndex) => {
    if (indexes.some(idx => allowsDailyLunchDinnerRice(foods[idx], request, foods, relaxStapleCooldown))) {
      // Allow plain white rice once per meal slot (up to twice daily: lunch & dinner) without breaking daily dish variety.
      MEAL_SLOTS.forEach((_slot, mealIndex) => {
        const terms = indexes.map(foodIndex => ({ name: `y_${foodIndex}_${mealIndex}`, coefficient: 1 }));
        addConstraint(constraints, `dish_once_per_slot_${dishIndex}_${mealIndex}`, terms, '<=', 1);
      });
      return;
    }
    const terms = indexes.flatMap(foodIndex => MEAL_SLOTS.map((_slot, mealIndex) => ({
      name: `y_${foodIndex}_${mealIndex}`,
      coefficient: 1,
    })));
    addConstraint(constraints, `dish_once_per_day_${dishIndex}`, terms, '<=', 1);
  });
  request.fixedMeals.forEach((meal, fixedMealIndex) => {
    const mealIndex = MEAL_SLOTS.indexOf(meal.slot);
    const fixedGramsByFoodId = new Map(meal.portions.map(portion => [portion.foodId, portion.grams]));
    foods.forEach((food, foodIndex) => {
      addConstraint(constraints, `fixed_meal_${fixedMealIndex}_${foodIndex}`,
        [{ name: `g_${foodIndex}_${mealIndex}`, coefficient: 1 }],
        '=',
        fixedGramsByFoodId.get(food.id) || 0);
    });
  });
  strictSignatures.forEach((signature, signatureIndex) => {
    if (!MEAL_SLOTS.includes(signature.slot)) return;
    const dishNames = [...new Set(signature.foodIds
      .map(foodId => foodIndexesById.get(foodId))
      .filter(index => index !== undefined)
      .filter(index => !isCooldownExemptStaple(foods[index], request, foods, relaxStapleCooldown))
      .map(index => canonicalDishName(foods[index])))];
    dishNames.forEach((dishName, dishIndex) => {
      const indexes = foodIndexesByDishName.get(dishName) || [];
      MEAL_SLOTS.forEach((_slot, mealIndex) => {
        addConstraint(constraints, `recent_meal_${signatureIndex}_${dishIndex}_${mealIndex}`,
          indexes.map(foodIndex => ({ name: `y_${foodIndex}_${mealIndex}`, coefficient: 1 })),
          '<=', 0);
      });
    });
  });
  const excludedDishNamesBySlot = buildExcludedDishNamesBySlot(foods, request);
  MEAL_SLOTS.forEach((slot, mealIndex) => {
    const excludedNames = [...(excludedDishNamesBySlot.get(slot) || [])];
    excludedNames.forEach((dishName, dishIndex) => {
      const indexes = foodIndexesByDishName.get(dishName) || [];
      if (!indexes.length) return;
      addConstraint(constraints, `excluded_meal_${mealIndex}_${dishIndex}`,
        indexes.map(foodIndex => ({ name: `y_${foodIndex}_${mealIndex}`, coefficient: 1 })),
        '<=', 0);
    });
  });
  request.recentDaySignatures.forEach((day, dayIndex) => {
    const dishSelections = day.meals.flatMap(signature => {
      const mealIndex = MEAL_SLOTS.indexOf(signature.slot);
      const dishNames = [...new Set(signature.foodIds
        .map(foodId => foodIndexesById.get(foodId))
        .filter(index => index !== undefined)
        .map(index => canonicalDishName(foods[index])))];
      return dishNames.map(dishName => ({ mealIndex, indexes: foodIndexesByDishName.get(dishName) || [] }));
    });
    const terms = dishSelections.flatMap(({ mealIndex, indexes }) => indexes.map(foodIndex => ({
      name: `y_${foodIndex}_${mealIndex}`,
      coefficient: 1,
    })));
    if (dishSelections.length) addConstraint(constraints, `recent_day_${dayIndex}`, terms, '<=', dishSelections.length - 1);
  });
  addConstraint(constraints, 'day_max_portions', portionSelectionVariables.map(name => ({ name, coefficient: 1 })), '<=', MAX_PORTIONS_PER_DAY);
  const noodleMealSelections = foods.flatMap((food, foodIndex) => food.mealRoles?.noodleBased === true
    ? CORE_MEAL_SLOTS.map(slot => ({ name: `y_${foodIndex}_${MEAL_SLOTS.indexOf(slot)}`, coefficient: 1 }))
    : []);
  addConstraint(constraints, 'day_max_noodle_based_meals', noodleMealSelections, '<=', MAX_NOODLE_BASED_MAIN_MEALS);
  const xoiMealSelections = foods.flatMap((food, foodIndex) => /^xoi(?: |$)/.test(canonicalDishName(food))
    ? CORE_MEAL_SLOTS.map(slot => ({ name: `y_${foodIndex}_${MEAL_SLOTS.indexOf(slot)}`, coefficient: 1 }))
    : []);
  addConstraint(constraints, 'day_max_xoi_meals', xoiMealSelections, '<=', MAX_XOI_MAIN_MEALS);

  for (const nutrient of NUTRIENT_KEYS) {
    const nutrientTerms = foods.flatMap((food, foodIndex) => MEAL_SLOTS.map((_slot, mealIndex) => ({
      name: `g_${foodIndex}_${mealIndex}`,
      coefficient: food.per100g[nutrient] / 100,
    })));
    if (includeHardLimits) {
      const hardRange = request.hardLimits[nutrient];
      if (hardRange?.min !== undefined) addConstraint(constraints, `hard_min_${nutrient}`, nutrientTerms, '>=', hardRange.min);
      if (hardRange?.max !== undefined) addConstraint(constraints, `hard_max_${nutrient}`, nutrientTerms, '<=', hardRange.max);
    }
    if (objectiveMode !== 'targets' && objectiveMode !== 'feasibility') continue;
    const target = goals[nutrient];
    if (target.min !== undefined) {
      const deviation = `target_under_${nutrient}`;
      objective.push({ name: deviation, coefficient: 1000 / Math.max(target.min, 1) });
      addConstraint(constraints, `target_min_${nutrient}`, [...nutrientTerms, { name: deviation, coefficient: 1 }], '>=', target.min);
    }
    if (target.max !== undefined) {
      const deviation = `target_over_${nutrient}`;
      objective.push({ name: deviation, coefficient: 1000 / Math.max(target.max, 1) });
      addConstraint(constraints, `target_max_${nutrient}`, [...nutrientTerms, { name: deviation, coefficient: -1 }], '<=', target.max);
    }
  }

  if (includeBudget && request.budgetVnd !== undefined) {
    const budgetTerms = foods.flatMap((food, foodIndex) => MEAL_SLOTS.map((_slot, mealIndex) => ({
      name: `g_${foodIndex}_${mealIndex}`,
      coefficient: prices.get(food.id).value / 100,
    })));
    addConstraint(constraints, 'daily_budget', budgetTerms, '<=', request.budgetVnd);
  }

  const lines = [
    'Minimize',
    ` objective: ${lpExpression(objective)}`,
    'Subject To',
    ...constraints,
    'Generals',
    ...integerVariables.map(name => ` ${name}`),
    'Binary',
    ...binaryVariables.map(name => ` ${name}`),
    'End',
  ];
  return lines.join('\n');
}

async function solveMilp(options) {
  const highs = await getHighs();
  const result = highs.solve(buildMilp(options), {
    output_flag: false,
    time_limit: 15,
    mip_rel_gap: options.objectiveMode === 'feasibility' ? 0.05 : 0,
  });
  return { status: result.Status, result };
}

function makeMeal(slot, selectedFoods, foodById, prices, sources, catalog, optimizationMode) {
  const nutrientUnits = catalog.nutrientUnits || Object.fromEntries(Object.entries(NUTRIENTS).map(([key, value]) => [key, value.unit]));
  const portions = [];
  for (const item of selectedFoods) {
    const food = foodById.get(item.foodId);
    if (!food || !Number.isSafeInteger(item.grams) || item.grams < food.mealPolicy.minGrams
      || (food.mealPolicy.portionMode === 'fixed' ? item.grams !== food.mealPolicy.fixedGrams : item.grams > food.mealPolicy.maxGrams)) return { unavailableCode: 'PLANNER_SOLUTION_INVALID' };
    if (NUTRIENT_KEYS.some(key => !Number.isFinite(food.per100g?.[key]))) return { unavailableCode: 'NUTRIENT_DATA_UNAVAILABLE' };
    const provenance = nutritionProvenance(food, sources);
    if (!provenance) return { unavailableCode: 'NUTRIENT_PROVENANCE_UNAVAILABLE' };
    provenance.catalogVersion = catalog.version;
    portions.push({
      foodId: food.id,
      food: food.name,
      grams: item.grams,
      unit: 'g',
      portionMode: food.mealPolicy.portionMode,
      household: provenance.servingSource ? food.serving?.household || null : null,
      aliases: food.aliases || [],
      allergens: food.allergens || [],
      nutrients: totalsForPortions([{ foodId: food.id, grams: item.grams }], foodById),
      provenance
    });
  }
  const mealPriceItems = selectedFoods.map(item => ({ item, price: prices.get(item.foodId) }));
  const hasCompletePrice = mealPriceItems.every(entry => entry.price?.value !== null && entry.price?.value !== undefined);
  const estimated = mealPriceItems.some(entry => entry.price?.status === 'estimated');
  const cost = hasCompletePrice
    ? roundVnd(mealPriceItems.reduce((total, entry) => total + entry.price.value * entry.item.grams / 100, 0))
    : null;
  const mealPrice = hasCompletePrice
    ? {
      value: cost,
      unit: 'VND',
      status: estimated ? 'estimated' : 'reported',
      basis: 'selected-portions',
      ...(estimated ? { estimateType: 'category-range-midpoint', budgetEligible: true } : {}),
      provenance: mealPriceItems.map(({ price }) => price.provenance),
    }
    : { value: null, unit: 'VND', status: 'missing', reason: 'Chưa có giá có nguồn và phiên bản cho tất cả thực phẩm trong bữa.' };
  const sourceRefs = portions.map(portion => ({ foodId: portion.foodId, ...portion.provenance }));
  const selectedRoles = selectedFoods.map(item => foodById.get(item.foodId)?.mealRoles || {});
  const mealRoles = {
    staple: selectedRoles.some(roles => roles.staple === true),
    protein: selectedRoles.some(roles => roles.protein === true),
    vegetable: selectedRoles.some(roles => roles.vegetable === true),
    soup: selectedRoles.some(roles => roles.soup === true),
    completeMeal: selectedFoods.some(item => isCompleteMealForSlot(foodById.get(item.foodId), slot)),
    dessert: selectedRoles.some(roles => roles.dessert === true),
    snack: selectedRoles.some(roles => roles.snack === true),
  };
  const rolePattern = mealRoles.completeMeal ? 'complete-meal'
    : mealRoles.staple && mealRoles.protein && (mealRoles.vegetable || mealRoles.soup) ? 'staple-protein-side'
      : 'flexible';
  const warnings = [];
  if (mealPrice.status === 'missing') warnings.push({ code: 'PRICE_DATA_UNAVAILABLE', message: mealPrice.reason });
  if (mealPrice.status === 'estimated') warnings.push({ code: 'PRICE_IS_ESTIMATE', message: 'Chi phí là midpoint ước tính theo nhóm trong prototype, không phải báo giá tại cửa hàng.' });
  if (sourceRefs.some(source => source.sourceRecordId === null || /unknown|not-recorded|uncaptured/i.test(source.edition) || source.reviewStatus === 'needs-source-verification')) {
    warnings.push({ code: 'NUTRIENT_SOURCE_LIMITATION', message: 'Một số giá trị đối chiếu chưa có mã nguồn/bản phát hành truy hồi được hoặc chưa được xác minh.' });
  }
  if (sourceRefs.some(source => source.servingSource === null)) {
    warnings.push({ code: 'SERVING_SOURCE_LIMITATION', message: 'Một số mô tả khẩu phần gia đình chưa có nguồn được ghi nhận nên chỉ hiển thị khối lượng gram.' });
  }
  const provenanceWarnings = warnings.map(warning => warning.code);
  return {
    id: `milp-${MEAL_SLOTS.indexOf(slot) + 1}`,
    slot,
    name: portions.map(portion => portion.food).join(' · '),
    mealRoles,
    rolePattern,
    instructions: [],
    portions: portions.map(({ aliases, allergens, ...portion }) => portion),
    nutrients: totalsForPortions(portions, foodById),
    nutrientUnits,
    estimatedCostVnd: mealPrice.value,
    ...(mealPrice.status === 'estimated' ? { priceEstimateType: mealPrice.estimateType } : {}),
    price: mealPrice,
    explanation: 'Thực phẩm và khẩu phần được chọn trực tiếp bằng tối ưu hóa MILP từ giá trị dinh dưỡng trong catalog; kết quả không phải hướng dẫn điều trị.',
    warnings,
    provenance: { catalogVersion: catalog.version, foods: sourceRefs },
    selectionReasons: [
      optimizationMode === 'targets'
        ? { code: 'MILP_OPTIMAL_SELECTION', message: `Solver MILP đã tối ưu các khẩu phần gram cho ${slot}.` }
        : { code: 'MILP_FEASIBLE_SELECTION', message: `Solver MILP đã tìm được khẩu phần khả thi cho ${slot}; chưa chứng minh tối ưu theo mục tiêu dinh dưỡng.` },
      { code: 'HARD_CONSTRAINTS_APPLIED', message: 'Dị ứng, thực phẩm loại trừ và hardLimits được giữ như ràng buộc cứng.' },
      ...(provenanceWarnings.length ? [{ code: 'SOURCE_LIMITATIONS', message: 'Xem cảnh báo nguồn và phiên bản của bữa ăn.' }] : [])
    ]
  };
}

function infeasibleResult(base, code, message, details = []) {
  return { ...base, status: 'infeasible', planFeasible: false, infeasibility: { code, message, details } };
}

function unavailableResult(base, code, message, details = []) {
  return { ...base, status: 'unavailable', planFeasible: false, unavailability: { code, message, details } };
}

function hasMinimalSlotViability(candidateFoods, request, prices, { relaxStapleCooldown = false, relaxOldestCooldownDay = false } = {}) {
  if (!candidateFoods.length) return false;
  const candidateIds = new Set(candidateFoods.map(food => food.id));
  if (request.fixedMeals.some(meal => meal.portions.some(portion => !candidateIds.has(portion.foodId)))) return false;

  const candidateById = new Map(candidateFoods.map(food => [food.id, food]));
  const blockedDishNames = new Set();
  const { strictSignatures } = relaxOldestCooldownDay
    ? splitCooldownSignatures(request.recentMealSignatures)
    : { strictSignatures: request.recentMealSignatures || [] };
  for (const signature of strictSignatures) {
    for (const foodId of signature.foodIds || []) {
      const food = candidateById.get(foodId);
      if (!food) continue;
      if (isCooldownExemptStaple(food, request, candidateFoods, relaxStapleCooldown)) continue;
      blockedDishNames.add(canonicalDishName(food));
    }
  }
  const activeFoods = candidateFoods.filter(food => !blockedDishNames.has(canonicalDishName(food)));
  const excludedDishNamesBySlot = buildExcludedDishNamesBySlot(candidateFoods, request);

  let minSlotCostSum = 0;
  for (const slot of CORE_MEAL_SLOTS) {
    const excludedForSlot = excludedDishNamesBySlot.get(slot) || new Set();
    const slotFoods = activeFoods.filter(food => food.mealPolicy?.allowedSlots?.includes(slot)
      && !excludedForSlot.has(canonicalDishName(food)));
    if (!slotFoods.length) return false;
    const energyBounds = mealEnergyBounds(slot, request);
    const fitsEnergy = food => {
      const kcalPer100 = food.per100g.energyKcal;
      const minE = kcalPer100 * food.mealPolicy.minGrams / 100;
      const maxE = kcalPer100 * food.mealPolicy.maxGrams / 100;
      if (energyBounds.min !== undefined && maxE < energyBounds.min) return false;
      if (energyBounds.max !== undefined && minE > energyBounds.max) return false;
      return true;
    };
    const hasComplete = slotFoods.some(food => isCompleteMealForSlot(food, slot) && fitsEnergy(food));
    const hasStaple = slotFoods.some(food => food.mealRoles?.staple === true);
    const hasProtein = slotFoods.some(food => food.mealRoles?.protein === true);
    const needsSide = slot !== 'Bữa sáng';
    const hasSide = !needsSide || slotFoods.some(food => isComboAccompanimentFood(food));
    if (!hasComplete && !(hasStaple && hasProtein && hasSide)) return false;

    if (request.budgetVnd !== undefined) {
      const minFoodCost = food => (prices.get(food.id)?.value ?? 0) * food.mealPolicy.minGrams / 100;
      const completeCost = Math.min(...slotFoods.filter(f => isCompleteMealForSlot(f, slot) && fitsEnergy(f)).map(minFoodCost), Infinity);
      const comboCost = hasStaple && hasProtein && hasSide
        ? Math.min(...slotFoods.filter(f => f.mealRoles?.staple === true).map(minFoodCost))
          + Math.min(...slotFoods.filter(f => f.mealRoles?.protein === true).map(minFoodCost))
          + (needsSide ? Math.min(...slotFoods.filter(f => isComboAccompanimentFood(f)).map(minFoodCost)) : 0)
        : Infinity;
      const cheapest = Math.min(completeCost, comboCost);
      if (!Number.isFinite(cheapest)) return false;
      minSlotCostSum += cheapest;
    }
  }
  if (request.includeSnack) {
    const snackFoods = candidateFoods.filter(food => food.mealPolicy?.allowedSlots?.includes('Bữa phụ') && food.mealRoles?.snack === true);
    if (!snackFoods.length) return false;
    if (request.budgetVnd !== undefined) {
      const minSnackCost = Math.min(...snackFoods.map(food => (prices.get(food.id)?.value ?? 0) * food.mealPolicy.minGrams / 100));
      if (Number.isFinite(minSnackCost)) minSlotCostSum += minSnackCost;
    }
  }
  if (request.budgetVnd !== undefined && minSlotCostSum > request.budgetVnd + 1e-6) return false;
  return true;
}

function buildRelaxationSubsets(avoidedIngredients) {
  if (!Array.isArray(avoidedIngredients) || !avoidedIngredients.length) return [];
  const subsets = [];
  if (avoidedIngredients.length > 1) {
    for (let dropIdx = 0; dropIdx < avoidedIngredients.length; dropIdx += 1) {
      subsets.push(avoidedIngredients.filter((_, idx) => idx !== dropIdx));
    }
  }
  subsets.push([]);
  return subsets;
}

function buildBaseResult(request, catalog, blockedFoodIds) {
  const targets = Object.fromEntries(Object.entries(DEFAULT_TARGETS).map(([key, range]) => [key, { ...range, unit: NUTRIENTS[key].unit }]));
  for (const [key, range] of Object.entries(request.targets)) targets[key] = { ...range, unit: NUTRIENTS[key].unit };
  return {
    contractVersion: 1,
    status: 'unavailable',
    planFeasible: false,
    plan: [],
    dailyTotals: null,
    estimatedCostVnd: null,
    score: null,
    grocery: [],
    goals: targets,
    hardLimits: request.hardLimits,
    constraintsApplied: {
      allergies: request.allergies,
      excludedFoodIds: [...new Set([...request.excludedFoodIds, ...blockedFoodIds])].sort(),
      specialDiets: request.specialDiets,
      avoidedIngredients: request.avoidedIngredients,
    },
    warnings: [],
    disclaimer: DISCLAIMER,
    limitations: [...LIMITATIONS],
    metadata: {
      catalogVersion: catalog?.version || null,
      algorithmVersion: ALGORITHM_VERSION,
      dietaryVariety: request.dietaryVariety,
      includeSnack: request.includeSnack,
      personalizationFingerprint: JSON.stringify({
        dietaryVariety: request.dietaryVariety,
        includeSnack: request.includeSnack,
        specialDiets: [...request.specialDiets].sort(),
        avoidedIngredients: [...request.avoidedIngredients].sort(),
      }),
      nutrientUnits: catalog?.nutrientUnits || Object.fromEntries(Object.entries(NUTRIENTS).map(([key, value]) => [key, value.unit]))
    }
  };
}

async function generatePlan(input, { solve = solveMilp, mealEnergyDistribution = false } = {}) {
  const foods = Array.isArray(input?.foods) ? input.foods.map(food => ({
    ...food,
    mealRoles: food.mealRoles || classifyRecipeRoles(food),
    mealPolicy: classifyMealPolicy(food),
  })) : undefined;
  const rawRequest = input?.request || Object.fromEntries(
    [...ALLOWED_REQUEST_FIELDS].filter(field => Object.hasOwn(input || {}, field)).map(field => [field, input[field]])
  );
  const request = validateMealPlanRequest(rawRequest, { foods });
  request.mealEnergyDistribution = mealEnergyDistribution === true;
  const catalog = input?.catalog;
  const sources = Array.isArray(catalog?.sources) ? catalog.sources : [];
  const foodById = new Map((foods || []).filter(food => typeof food?.id === 'string').map(food => [food.id, food]));
  const normalizedAllergies = request.allergies.map(canonicalizeAllergen);
  const recognizedAllergens = new Set((foods || []).flatMap(food => acceptedEvidence(food, catalog)?.coveredAllergens || []));
  const blockedFoodIds = [];
  const allergenDataUnavailableFoodIds = [];
  for (const food of foods || []) {
    if (!request.allergies.length) continue;
    const assessment = assessFoodAllergens(food, normalizedAllergies, catalog);
    if (assessment === 'blocked') blockedFoodIds.push(food.id);
    else if (assessment === 'unknown') allergenDataUnavailableFoodIds.push(food.id);
  }
  const excludedByAllergenIds = [...new Set([...blockedFoodIds, ...allergenDataUnavailableFoodIds])].sort();
  const base = buildBaseResult(request, catalog, excludedByAllergenIds);

  if (!foods?.length || !sources.length || typeof catalog?.version !== 'string' || !catalog.version.trim()) {
    return unavailableResult(base, 'CATALOG_DATA_UNAVAILABLE', 'Chưa có đủ thực phẩm, catalog hoặc registry nguồn để tạo thực đơn.');
  }
  const unsupportedAllergies = request.allergies.filter((allergy, index) => !normalizedAllergies[index]
    || !recognizedAllergens.has(normalizedAllergies[index]));
  if (unsupportedAllergies.length) {
    return unavailableResult(base, 'ALLERGEN_NOT_COVERED', 'Catalog không phân loại được một hoặc nhiều dị ứng đã khai báo; không tạo thực đơn.', unsupportedAllergies.map(allergen => ({ allergen })));
  }
  const invalidNutrition = foods.filter(food => NUTRIENT_KEYS.some(key => !Number.isFinite(food?.per100g?.[key])));
  const invalidProvenance = foods.filter(food => NUTRIENT_KEYS.every(key => Number.isFinite(food?.per100g?.[key])) && !nutritionProvenance(food, sources));
  let candidates = foods.filter(food => NUTRIENT_KEYS.every(key => Number.isFinite(food?.per100g?.[key]))
    && nutritionProvenance(food, sources)
    && !request.excludedFoodIds.includes(food.id)
    && (food.mealPolicy.portionMode !== 'fixed' || food.mealPolicy.fixedGrams !== null)
    && food.mealPolicy.allowedSlots.some(slot => request.includeSnack || !SNACK_MEAL_SLOTS.includes(slot))
    && !blockedFoodIds.includes(food.id)
    && !allergenDataUnavailableFoodIds.includes(food.id))
    .sort((left, right) => left.id.localeCompare(right.id));
  if (!candidates.length) {
    if (invalidProvenance.length && invalidProvenance.length === foods.length) return unavailableResult(base, 'NUTRIENT_PROVENANCE_UNAVAILABLE', 'Thực phẩm không có đủ nguồn và phiên bản dinh dưỡng có thể truy vết.');
    if (invalidNutrition.length && invalidNutrition.length === foods.length) return unavailableResult(base, 'NUTRIENT_DATA_UNAVAILABLE', 'Thực phẩm không có đủ sáu dưỡng chất cần thiết để tối ưu.');
    return infeasibleResult(base, 'NO_SAFE_MEAL_FOR_SLOT', 'Không còn thực phẩm đủ điều kiện để tạo ba bữa đầy đủ.', MEAL_SLOTS.map(slot => ({ slot })));
  }

  let prices = new Map(candidates.map(food => [food.id, foodPrice(food, sources, catalog)]));
  if (request.budgetVnd !== undefined) {
    candidates = candidates.filter(food => prices.get(food.id)?.value !== null);
    if (!candidates.length) return unavailableResult(base, 'PRICE_DATA_UNAVAILABLE', 'Chưa có giá có nguồn và phiên bản cho các thực phẩm cần xét ngân sách.');
    prices = new Map(candidates.map(food => [food.id, prices.get(food.id)]));
  }
  const allEligibleCandidates = candidates;
  const allEligiblePrices = new Map(prices);
  const foodMatchesPersonalization = (food, avoidedSubset) => evaluateMealPersonalization({
    name: food.name,
    tags: food.tags,
    aliases: food.aliases || [],
    portions: [{ food: food.name, aliases: food.aliases || [], recipeIngredients: food.recipeIngredients || [] }],
  }, { ...request, avoidedIngredients: avoidedSubset }).compatible;
  const dietCompatibleCandidates = allEligibleCandidates.filter(food => foodMatchesPersonalization(food, []));
  if (!dietCompatibleCandidates.length && request.specialDiets.length) {
    return infeasibleResult(base, 'SPECIAL_DIET_UNSATISFIABLE', 'Danh mục hiện tại không có đủ món để đáp ứng chế độ ăn đã chọn; thực đơn chưa được tạo.', request.specialDiets.map(diet => ({ diet })));
  }
  const preferenceCompatibleCandidates = dietCompatibleCandidates.filter(food => foodMatchesPersonalization(food, request.avoidedIngredients));
  const canRelaxPreferences = request.avoidedIngredients.length > 0
    && preferenceCompatibleCandidates.length < dietCompatibleCandidates.length;
  let preferencesRelaxed = canRelaxPreferences && preferenceCompatibleCandidates.length === 0;
  if (preferenceCompatibleCandidates.length) {
    candidates = preferenceCompatibleCandidates;
    prices = new Map(candidates.map(food => [food.id, allEligiblePrices.get(food.id)]));
  } else if (request.specialDiets.length) {
    candidates = dietCompatibleCandidates;
    prices = new Map(candidates.map(food => [food.id, allEligiblePrices.get(food.id)]));
  }
  const relaxPreferences = (avoidedSubset = []) => {
    candidates = dietCompatibleCandidates.filter(food => foodMatchesPersonalization(food, avoidedSubset));
    prices = new Map(candidates.map(food => [food.id, allEligiblePrices.get(food.id)]));
    preferencesRelaxed = true;
  };
  const availableCandidateIds = new Set(candidates.map(food => food.id));
  let unavailableFixedMeal = request.fixedMeals.find(meal => meal.portions.some(portion => !availableCandidateIds.has(portion.foodId)));
  if (unavailableFixedMeal && canRelaxPreferences && !preferencesRelaxed) {
    relaxPreferences([]);
    unavailableFixedMeal = request.fixedMeals.find(meal => meal.portions.some(portion => !new Set(candidates.map(food => food.id)).has(portion.foodId)));
  }
  if (unavailableFixedMeal) {
    return infeasibleResult(base, 'RETAINED_MEAL_UNAVAILABLE', 'Không thể giữ nguyên món đã chọn trong điều kiện dữ liệu, dị ứng hoặc ngân sách hiện tại.', [{ slot: unavailableFixedMeal.slot }]);
  }

  const usingDefaultSolver = solve === solveMilp;
  let relaxStapleCooldown = false;
  let relaxOldestCooldownDay = false;
  const hasMultiDayCooldown = splitCooldownSignatures(request.recentMealSignatures).relaxableOlderSignatures.length > 0;
  const runModel = options => solve({
    foods: candidates,
    request,
    goals: base.goals,
    prices,
    preferencesRelaxed,
    relaxStapleCooldown,
    relaxOldestCooldownDay,
    ...options,
  });
  let solved;
  const strictViable = !usingDefaultSolver || hasMinimalSlotViability(candidates, request, prices, { relaxStapleCooldown: false, relaxOldestCooldownDay: false });
  if (strictViable) {
    try {
      solved = await runModel({ includeHardLimits: true, includeBudget: true });
    } catch (error) {
      return unavailableResult(base, 'MILP_SOLVER_UNAVAILABLE', 'Không thể khởi chạy solver MILP để tạo thực đơn.', [{ reason: error?.message || 'Solver initialization failed.' }]);
    }
  } else {
    solved = { status: 'Infeasible', result: null };
  }
  if (solved.status === 'Infeasible' && request.recentMealSignatures.length && !relaxStapleCooldown) {
    relaxStapleCooldown = true;
    const riceRelaxedViable = !usingDefaultSolver || hasMinimalSlotViability(candidates, request, prices, { relaxStapleCooldown: true, relaxOldestCooldownDay: false });
    if (riceRelaxedViable) {
      try { solved = await runModel({ includeHardLimits: true, includeBudget: true }); }
      catch (error) {
        return unavailableResult(base, 'MILP_SOLVER_UNAVAILABLE', 'Không thể khởi chạy solver MILP với cơm trắng hàng ngày.', [{ reason: error?.message || 'Staple cooldown retry failed.' }]);
      }
    }
  }
  if (solved.status === 'Infeasible' && hasMultiDayCooldown && !relaxOldestCooldownDay) {
    relaxOldestCooldownDay = true;
    const oneDayStrictViable = !usingDefaultSolver || hasMinimalSlotViability(candidates, request, prices, { relaxStapleCooldown: true, relaxOldestCooldownDay: true });
    if (oneDayStrictViable) {
      try { solved = await runModel({ includeHardLimits: true, includeBudget: true }); }
      catch (error) {
        return unavailableResult(base, 'MILP_SOLVER_UNAVAILABLE', 'Không thể tìm phương án với giới hạn không lặp món ngày liền trước.', [{ reason: error?.message || 'Cooldown relaxation failed.' }]);
      }
    }
  }
  if (solved.status === 'Infeasible' && canRelaxPreferences && !preferencesRelaxed) {
    const subsets = buildRelaxationSubsets(request.avoidedIngredients);
    for (const subset of subsets) {
      relaxPreferences(subset);
      relaxStapleCooldown = false;
      relaxOldestCooldownDay = false;
      const subsetStrictViable = !usingDefaultSolver || hasMinimalSlotViability(candidates, request, prices, { relaxStapleCooldown: false, relaxOldestCooldownDay: false });
      if (!subsetStrictViable) {
        relaxStapleCooldown = request.recentMealSignatures.length > 0;
        if (usingDefaultSolver && !hasMinimalSlotViability(candidates, request, prices, { relaxStapleCooldown, relaxOldestCooldownDay: false })) {
          relaxOldestCooldownDay = hasMultiDayCooldown;
          if (!relaxOldestCooldownDay || !hasMinimalSlotViability(candidates, request, prices, { relaxStapleCooldown, relaxOldestCooldownDay: true })) continue;
        }
      }
      try { solved = await runModel({ includeHardLimits: true, includeBudget: true }); }
      catch (error) {
        return unavailableResult(base, 'MILP_SOLVER_UNAVAILABLE', 'Không thể tìm phương án sau khi nới sở thích mềm.', [{ reason: error?.message || 'Preference fallback failed.' }]);
      }
      if (solved.status === 'Infeasible' && request.recentMealSignatures.length && !relaxStapleCooldown) {
        relaxStapleCooldown = true;
        if (!usingDefaultSolver || hasMinimalSlotViability(candidates, request, prices, { relaxStapleCooldown: true, relaxOldestCooldownDay: false })) {
          try { solved = await runModel({ includeHardLimits: true, includeBudget: true }); }
          catch (error) {
            return unavailableResult(base, 'MILP_SOLVER_UNAVAILABLE', 'Không thể tìm phương án sau khi nới sở thích mềm.', [{ reason: error?.message || 'Preference fallback failed.' }]);
          }
        }
      }
      if (solved.status === 'Infeasible' && hasMultiDayCooldown && !relaxOldestCooldownDay) {
        relaxOldestCooldownDay = true;
        if (!usingDefaultSolver || hasMinimalSlotViability(candidates, request, prices, { relaxStapleCooldown: true, relaxOldestCooldownDay: true })) {
          try { solved = await runModel({ includeHardLimits: true, includeBudget: true }); }
          catch (error) {
            return unavailableResult(base, 'MILP_SOLVER_UNAVAILABLE', 'Không thể tìm phương án sau khi nới sở thích mềm.', [{ reason: error?.message || 'Preference cooldown fallback failed.' }]);
          }
        }
      }
      if (solved.status !== 'Infeasible') break;
    }
  }
  let optimizationMode = 'targets';
  if (solved.status !== 'Optimal' && solved.status !== 'Infeasible') {
    const incumbent = extractSelection(solved.result, candidates);
    if (selectionMeetsConstraints(incumbent, candidates, request, prices, { relaxStapleCooldown, relaxOldestCooldownDay })) {
      optimizationMode = 'feasible-incumbent';
    } else {
      let feasible;
      try { feasible = await runModel({ includeHardLimits: true, includeBudget: true, objectiveMode: 'feasibility' }); }
      catch (error) {
        return unavailableResult(base, 'MILP_SOLVER_UNAVAILABLE', 'Không thể tìm phương án khả thi cho thực đơn.', [{ reason: error?.message || 'Feasibility fallback failed.' }]);
      }
      if (feasible.status === 'Infeasible' && canRelaxPreferences && !preferencesRelaxed) {
        const subsets = buildRelaxationSubsets(request.avoidedIngredients);
        for (const subset of subsets) {
          relaxPreferences(subset);
          relaxStapleCooldown = request.recentMealSignatures.length > 0;
          relaxOldestCooldownDay = hasMultiDayCooldown;
          if (usingDefaultSolver && !hasMinimalSlotViability(candidates, request, prices, { relaxStapleCooldown, relaxOldestCooldownDay })) continue;
          try { feasible = await runModel({ includeHardLimits: true, includeBudget: true, objectiveMode: 'feasibility' }); }
          catch (error) {
            return unavailableResult(base, 'MILP_SOLVER_UNAVAILABLE', 'Không thể tìm phương án sau khi nới sở thích mềm.', [{ reason: error?.message || 'Preference feasibility fallback failed.' }]);
          }
          if (feasible.status !== 'Infeasible') break;
        }
      }
      const fallbackSelection = extractSelection(feasible.result, candidates);
      if (feasible.status === 'Infeasible') {
        solved = feasible;
      } else if (selectionMeetsConstraints(fallbackSelection, candidates, request, prices, { relaxStapleCooldown, relaxOldestCooldownDay })) {
        solved = feasible;
        optimizationMode = 'feasibility-fallback';
      } else {
        return unavailableResult(base, 'MILP_SOLVER_INCOMPLETE', 'Solver MILP chưa tìm được phương án đầy đủ đáp ứng các giới hạn bắt buộc trong thời hạn chạy.', [{ solverStatus: feasible.status }]);
      }
    }
  }

  if (solved.status === 'Infeasible' && request.budgetVnd !== undefined) {
    let withoutBudget;
    try { withoutBudget = await runModel({ includeHardLimits: true, includeBudget: false, objectiveMode: 'feasibility' }); }
    catch (error) { return unavailableResult(base, 'MILP_SOLVER_UNAVAILABLE', 'Không thể kiểm tra tính khả thi của ngân sách.', [{ reason: error?.message || 'Solver failed.' }]); }
    if (withoutBudget.status === 'Optimal') {
      let minimumCost;
      try { minimumCost = await runModel({ includeHardLimits: true, includeBudget: false, objectiveMode: 'cost' }); }
      catch (error) { return unavailableResult(base, 'MILP_SOLVER_UNAVAILABLE', 'Không thể tính chi phí tối thiểu có nguồn.', [{ reason: error?.message || 'Solver failed.' }]); }
      const minimumSelection = minimumCost.status === 'Optimal' ? extractSelection(minimumCost.result, candidates) : null;
      const minimumCostVnd = minimumSelection
        ? roundVnd(minimumSelection.flat().reduce((total, item) => total + prices.get(item.foodId).value * item.grams / 100, 0))
        : null;
      return infeasibleResult(base, 'BUDGET_TOO_LOW', 'Không có tổ hợp đáp ứng đồng thời ngân sách và hardLimits.', [{ budgetVnd: request.budgetVnd, minimumSourcedCostVnd: minimumCostVnd, unit: 'VND' }]);
    }
    if (withoutBudget.status !== 'Infeasible') {
      return unavailableResult(base, 'MILP_SOLVER_INCOMPLETE', 'Solver MILP chưa xác minh được tính khả thi khi bỏ giới hạn ngân sách.', [{ solverStatus: withoutBudget.status }]);
    }
  }

  if (solved.status === 'Infeasible') {
    if (Object.keys(request.hardLimits).length) {
      let withoutHardLimits;
      try { withoutHardLimits = await runModel({ includeHardLimits: false, includeBudget: false, objectiveMode: 'feasibility' }); }
      catch (error) { return unavailableResult(base, 'MILP_SOLVER_UNAVAILABLE', 'Không thể xác minh tính khả thi của hardLimits.', [{ reason: error?.message || 'Solver failed.' }]); }
      if (withoutHardLimits.status === 'Optimal') {
        return infeasibleResult(base, 'HARD_LIMITS_UNSATISFIABLE', 'Không có tổ hợp thực phẩm và khẩu phần nào đáp ứng mọi hardLimits đã gửi.', Object.entries(request.hardLimits).map(([nutrient, range]) => ({ nutrient, ...range })));
      }
      if (withoutHardLimits.status !== 'Infeasible') {
        return unavailableResult(base, 'MILP_SOLVER_INCOMPLETE', 'Solver MILP chưa xác minh được tính khả thi khi bỏ hardLimits.', [{ solverStatus: withoutHardLimits.status }]);
      }
    }
    return infeasibleResult(base, 'NO_SAFE_MEAL_FOR_SLOT', 'Không có phương án MILP đầy đủ đáp ứng các điều kiện bắt buộc; không trả thực đơn một phần.', MEAL_SLOTS.map(slot => ({ slot })));
  }
  if (solved.status !== 'Optimal' && optimizationMode === 'targets') {
    return unavailableResult(base, 'MILP_SOLVER_INCOMPLETE', 'Solver MILP chưa chứng minh được phương án tối ưu trong thời hạn chạy; chưa trả kế hoạch.', [{ solverStatus: solved.status }]);
  }

  const selectedByMeal = extractSelection(solved.result, candidates);
  if (!selectionMeetsConstraints(selectedByMeal, candidates, request, prices, { relaxStapleCooldown, relaxOldestCooldownDay })) return unavailableResult(base, 'MILP_SOLUTION_INVALID', 'Solver MILP trả về nghiệm không đầy đủ; không tạo kế hoạch một phần.');
  const candidateById = new Map(candidates.map(food => [food.id, food]));
  const meals = MEAL_SLOTS.map((slot, mealIndex) => makeMeal(slot, selectedByMeal[mealIndex], candidateById, prices, sources, catalog, optimizationMode))
    .filter(meal => meal.portions.length > 0);
  if (meals.some(meal => meal.unavailableCode)) return unavailableResult(base, 'MILP_SOLUTION_INVALID', 'Nghiệm MILP có thực phẩm không đủ dữ liệu nguồn hoặc dinh dưỡng.');
  const dailyTotals = finishTotals(selectedByMeal.flat().reduce((totals, portion) => {
    const food = candidateById.get(portion.foodId);
    for (const nutrient of NUTRIENT_KEYS) totals[nutrient] += food.per100g[nutrient] * portion.grams / 100;
    return totals;
  }, emptyTotals()));
  if (!compareLimits(dailyTotals, request.hardLimits)) return unavailableResult(base, 'MILP_SOLUTION_INVALID', 'Nghiệm MILP không vượt qua bước xác nhận lại hardLimits.');
  const preference = preferenceMatches(meals, request.preferences);
  const personalization = evaluatePlanPersonalization(meals, request);
  const score = targetPenalty(dailyTotals, base.goals);
  const allSelectedFoodsPriced = selectedByMeal.flat().every(item => Number.isFinite(prices.get(item.foodId)?.value));
  const totalCost = allSelectedFoodsPriced
    ? roundVnd(selectedByMeal.flat().reduce((total, item) => total + prices.get(item.foodId).value * item.grams / 100, 0))
    : null;
  if (request.budgetVnd !== undefined && (totalCost === null || totalCost > request.budgetVnd)) {
    return unavailableResult(base, 'MILP_SOLUTION_INVALID', 'Nghiệm MILP không vượt qua bước xác nhận lại ngân sách.');
  }
  const warnings = [];
  if (optimizationMode !== 'targets') {
    warnings.push({
      code: 'TARGET_OPTIMIZATION_INCOMPLETE',
      message: 'Phương án đáp ứng các giới hạn bắt buộc nhưng solver chưa chứng minh tối ưu theo mục tiêu dinh dưỡng.',
    });
  }
  const missingPrice = meals.some(meal => meal.estimatedCostVnd === null);
  if (missingPrice) warnings.push({ code: 'PRICE_DATA_UNAVAILABLE', message: 'Chi phí chưa thể ước tính do chưa có nguồn giá; không áp dụng ngân sách.' });
  if (meals.some(meal => meal.warnings.some(warning => warning.code === 'NUTRIENT_SOURCE_LIMITATION'))) {
    warnings.push({ code: 'NUTRIENT_SOURCE_LIMITATION', message: 'Một số nguồn dinh dưỡng chưa có mã bản ghi/bản phát hành truy hồi được hoặc chưa được xác minh.' });
  }
  if (meals.some(meal => meal.price.status === 'estimated')) {
    warnings.push({ code: 'BUDGET_USES_ESTIMATES', message: 'Chi phí và giới hạn ngân sách dùng midpoint của các khoảng giá ước tính theo từng thực phẩm; đây không phải báo giá hiện tại.' });
  }
  for (const [nutrient, range] of Object.entries(base.goals)) {
    const actual = dailyTotals[nutrient];
    if ((range.min !== undefined && actual < range.min) || (range.max !== undefined && actual > range.max)) {
      warnings.push({
        code: 'SOFT_TARGET_UNMET', nutrient, unit: range.unit,
        actual, min: range.min ?? null, max: range.max ?? null,
        message: `Mục tiêu mềm ${nutrient} chưa đạt: ${actual} ${range.unit}; khoảng mong muốn ${range.min ?? '—'}–${range.max ?? '—'} ${range.unit}.`
      });
    }
  }
  if (personalization.violatedDietIds.length) {
    const names = personalization.violatedDietIds.map(id => SPECIAL_DIET_BY_ID[id]?.title || id);
    warnings.push({
      code: 'SPECIAL_DIET_UNMET',
      diets: personalization.violatedDietIds,
      message: `Danh mục hiện tại chưa đủ món phù hợp với lựa chọn: ${names.join(', ')}.`,
    });
  }
  if (personalization.violatedIngredientIds.length) {
    const names = personalization.violatedIngredientIds.map(id => AVOIDED_INGREDIENT_BY_ID[id]?.label || id);
    warnings.push({
      code: 'AVOIDED_INGREDIENT_UNMET',
      ingredients: personalization.violatedIngredientIds,
      message: `Danh mục hiện tại chưa thể tránh hoàn toàn: ${names.join(', ')}.`,
    });
  }
  const effectiveSoftRelaxed = preferencesRelaxed || preference.violatedNegativeLabels.length > 0;
  if (preferencesRelaxed && (personalization.violatedDietIds.length || personalization.violatedIngredientIds.length)) {
    const names = [
      ...personalization.violatedDietIds.map(id => SPECIAL_DIET_BY_ID[id]?.title || id),
      ...personalization.violatedIngredientIds.map(id => AVOIDED_INGREDIENT_BY_ID[id]?.label || id),
      ...preference.violatedNegativeLabels,
    ];
    warnings.push({
      code: 'SOFT_PREFERENCES_RELAXED',
      diets: personalization.violatedDietIds,
      ingredients: personalization.violatedIngredientIds,
      message: `Không tìm được thực đơn khả thi khi giữ đủ sở thích; thực đơn đã tạm bỏ qua sở thích tránh ${names.join(', ')} và có món chứa thành phần này.`,
    });
  } else if (preference.violatedNegativeLabels.length) {
    warnings.push({
      code: 'SOFT_PREFERENCES_RELAXED',
      diets: [],
      ingredients: [],
      message: `Không tìm được thực đơn khả thi khi tránh mọi thành phần theo sở thích; thực đơn đã tạm nới sở thích tránh ${preference.violatedNegativeLabels.join(', ')}.`,
    });
  }
  if (preference.words.length && preference.matched.length < preference.words.length) {
    const unmet = preference.words.filter(word => !preference.matched.includes(word));
    warnings.push({ code: 'PREFERENCE_UNMET', message: `Không thể áp dụng đầy đủ sở thích: ${unmet.join(', ')}.` });
  }
  if (preference.violatedNegativeLabels.length) {
    warnings.push({ code: 'PREFERENCE_UNMET', message: `Không thể tránh hoàn toàn theo sở thích: ${preference.violatedNegativeLabels.join(', ')}.` });
  }
  const plan = meals.map(meal => ({
    ...meal,
    warnings: [...meal.warnings, ...warnings.filter(warning => ['SOFT_TARGET_UNMET', 'PREFERENCE_UNMET', 'SPECIAL_DIET_UNMET', 'AVOIDED_INGREDIENT_UNMET', 'SOFT_PREFERENCES_RELAXED'].includes(warning.code))]
  }));
  const groceryTotals = new Map();
  for (const meal of plan) for (const portion of meal.portions) groceryTotals.set(portion.foodId, (groceryTotals.get(portion.foodId) || 0) + portion.grams);
  const grocery = [...groceryTotals.entries()].map(([foodId, grams]) => ({ foodId, name: candidateById.get(foodId).name, grams: round(grams), unit: 'g' }));

  return {
    ...base,
    status: 'feasible',
    planFeasible: true,
    plan,
    dailyTotals,
    estimatedCostVnd: totalCost,
    score,
    grocery,
    warnings,
    metadata: {
      ...base.metadata,
      solver: 'HiGHS',
      solverStatus: solved.status,
      optimizationMode,
      softPreferencesRelaxed: effectiveSoftRelaxed,
      candidateFoodCount: candidates.length,
      integerPortionUnit: 'g',
      portionBoundsGrams: { min: MIN_PORTION_GRAMS, max: MAX_PORTION_GRAMS },
      fixedPortionPolicy: 'original-prepared-serving-mass',
    }
  };
}

function extractSelection(result, foods) {
  if (!result?.Columns) return null;
  return MEAL_SLOTS.map((_slot, mealIndex) => foods.flatMap((food, foodIndex) => {
    const rawGrams = result.Columns[`g_${foodIndex}_${mealIndex}`]?.Primal || 0;
    const grams = Math.round(rawGrams);
    if (grams < MIN_PORTION_GRAMS) return [];
    return [{ foodId: food.id, grams: Math.abs(rawGrams - grams) <= 0.000001 ? grams : rawGrams }];
  }));
}

async function generatePlanWithRetainedMeals(input, options) {
  const request = input?.request || input || {};
  const fixedMeals = Array.isArray(request.fixedMeals) ? request.fixedMeals : [];
  const result = await generatePlan(input, options);
  if (!fixedMeals.length) return result;
  if (result.status === 'feasible') {
    result.metadata.replacementMode = 'retained-meals';
    return result;
  }
  if (result.status !== 'infeasible') return result;

  const rawFoods = Array.isArray(input?.foods) ? input.foods.map(food => ({
    ...food,
    mealRoles: food.mealRoles || classifyRecipeRoles(food),
  })) : [];
  const foodById = new Map(rawFoods.map(food => [food.id, food]));
  const completeFixedMeals = fixedMeals.filter(meal => isFixedMealStructurallyComplete(meal, foodById));
  if (completeFixedMeals.length > 0 && completeFixedMeals.length < fixedMeals.length) {
    const partialFixedInput = input?.request
      ? { ...input, request: { ...request, fixedMeals: completeFixedMeals } }
      : { ...input, fixedMeals: completeFixedMeals };
    const partialResult = await generatePlan(partialFixedInput, options);
    if (partialResult.status === 'feasible') {
      partialResult.metadata.replacementMode = 'retained-meals';
      return partialResult;
    }
    if (partialResult.status !== 'infeasible') return partialResult;
  }

  const fullDayInput = input?.request
    ? { ...input, request: { ...request, fixedMeals: [] } }
    : { ...input, fixedMeals: [] };
  const fallback = await generatePlan(fullDayInput, options);
  if (fallback.metadata) fallback.metadata.replacementMode = 'full-day-fallback';
  return fallback;
}

function selectionMeetsConstraints(selection, foods, request, prices, { relaxStapleCooldown = false, relaxOldestCooldownDay = false } = {}) {
  if (!Array.isArray(selection) || selection.length !== MEAL_SLOTS.length) return false;
  if (selection.some((items, index) => !Array.isArray(items)
    || (CORE_MEAL_SLOTS.includes(MEAL_SLOTS[index]) && (items.length < 1 || items.length > MAX_PORTIONS_PER_MEAL))
    || (SNACK_MEAL_SLOTS.includes(MEAL_SLOTS[index]) && items.length !== (request.includeSnack ? 1 : 0)))) return false;
  if (selection.reduce((count, items) => count + items.length, 0) > MAX_PORTIONS_PER_DAY) return false;
  const foodById = new Map(foods.map(food => [food.id, food]));
  const selectedDishNames = new Set();
  const selectedNonRiceDishNames = new Set();
  const selectedDishNamesByMeal = selection.map(() => new Set());
  for (const [mealIndex, items] of selection.entries()) {
    if (CORE_MEAL_SLOTS.includes(MEAL_SLOTS[mealIndex])) {
      const slot = MEAL_SLOTS[mealIndex];
      const roles = items.map(item => foodById.get(item.foodId)?.mealRoles || {});
      if (!roles.some(role => role.protein)) return false;
      const completeMealIndexes = items
        .map((item, index) => isCompleteMealForSlot(foodById.get(item.foodId), slot) ? index : -1)
        .filter(index => index >= 0);
      if (completeMealIndexes.length) {
        if (items.length !== 1) return false;
        if (slot === 'Bữa sáng' && roles[0]?.protein !== true) return false;
      } else if (slot === 'Bữa sáng') {
        if (items.length !== MAX_BREAKFAST_COMBO_DISHES || !roles.some(role => role.staple) || !roles.some(role => role.protein)) return false;
      } else if (items.length < 2 || !roles.some(role => role.staple) || !roles.some(role => role.protein)
        || !items.some(item => isComboAccompanimentFood(foodById.get(item.foodId)))) return false;
      if (!completeMealIndexes.length
        && items.reduce((total, item) => total + (foodById.get(item.foodId)?.mealRoles?.staple ? item.grams : 0), 0) < MIN_COMBO_STAPLE_GRAMS) return false;
      if (roles.some(role => role.snack && !role.completeMeal)) return false;
    }
    const mealDishNames = new Set();
    for (const item of items) {
      const food = foodById.get(item.foodId);
      if (!food) return false;
      const dishName = canonicalDishName(food);
      if (allowsDailyLunchDinnerRice(food, request, foods, relaxStapleCooldown)) {
        if (mealDishNames.has(dishName)) return false;
        mealDishNames.add(dishName);
      } else if (selectedDishNames.has(dishName)) {
        return false;
      }
      if (!isCooldownExemptStaple(food, request, foods, relaxStapleCooldown)) {
        selectedNonRiceDishNames.add(dishName);
      }
      selectedDishNames.add(dishName);
      selectedDishNamesByMeal[mealIndex].add(dishName);
    }
  }
  const { strictSignatures } = relaxOldestCooldownDay
    ? splitCooldownSignatures(request.recentMealSignatures)
    : { strictSignatures: request.recentMealSignatures };
  for (const signature of strictSignatures) {
    if (!MEAL_SLOTS.includes(signature.slot)) return false;
    const recentDishNames = new Set(signature.foodIds
      .map(foodId => foodById.get(foodId))
      .filter(Boolean)
      .filter(food => !isCooldownExemptStaple(food, request, foods, relaxStapleCooldown))
      .map(canonicalDishName));
    const checkSet = (relaxStapleCooldown || (request.mealEnergyDistribution === true && foods.length > 20))
      ? selectedNonRiceDishNames
      : selectedDishNames;
    const repeatsRecentDish = [...recentDishNames].some(name => checkSet.has(name));
    if (repeatsRecentDish) return false;
  }
  const excludedDishNamesBySlot = buildExcludedDishNamesBySlot(foods, request);
  for (const [mealIndex, items] of selection.entries()) {
    const excludedForSlot = excludedDishNamesBySlot.get(MEAL_SLOTS[mealIndex]) || new Set();
    if (items.some(item => excludedForSlot.has(canonicalDishName(foodById.get(item.foodId))))) return false;
  }
  for (const day of request.recentDaySignatures) {
    const matchesEveryMeal = day.meals.every(signature => {
      const mealIndex = MEAL_SLOTS.indexOf(signature.slot);
      const expectedFoods = signature.foodIds.map(foodId => foodById.get(foodId));
      if (expectedFoods.some(food => !food)) return false;
      return expectedFoods.every(food => selectedDishNamesByMeal[mealIndex].has(canonicalDishName(food)));
    });
    if (matchesEveryMeal) return false;
  }
  for (const fixedMeal of request.fixedMeals) {
    const mealIndex = MEAL_SLOTS.indexOf(fixedMeal.slot);
    if (mealIndex < 0) return false;
    const selected = selection[mealIndex]
      .map(({ foodId, grams }) => ({ foodId, grams }))
      .sort((left, right) => left.foodId.localeCompare(right.foodId));
    if (JSON.stringify(selected) !== JSON.stringify(fixedMeal.portions)) return false;
  }

  const totals = emptyTotals();
  let totalCost = 0;
  let noodleBasedMealCount = 0;
  let xoiMealCount = 0;
  for (const [mealIndex, items] of selection.entries()) {
    let mealEnergy = 0;
    let mealHasNoodles = false;
    let mealHasXoi = false;
    for (const item of items) {
      const food = foodById.get(item.foodId);
      if (!food || !Number.isSafeInteger(item.grams) || item.grams < food.mealPolicy.minGrams) return false;
      const policy = food.mealPolicy;
      if (!policy.allowedSlots.includes(MEAL_SLOTS[mealIndex])) return false;
      if (CORE_MEAL_SLOTS.includes(MEAL_SLOTS[mealIndex]) && food.mealRoles?.noodleBased === true) mealHasNoodles = true;
      if (CORE_MEAL_SLOTS.includes(MEAL_SLOTS[mealIndex]) && /^xoi(?: |$)/.test(canonicalDishName(food))) mealHasXoi = true;
      if (policy.portionMode === 'fixed' ? item.grams !== policy.fixedGrams : item.grams > policy.maxGrams) return false;
      if (SNACK_MEAL_SLOTS.includes(MEAL_SLOTS[mealIndex]) && food.mealRoles?.snack !== true) return false;
      for (const nutrient of NUTRIENT_KEYS) {
        const value = food.per100g?.[nutrient];
        if (!Number.isFinite(value)) return false;
        const amount = value * item.grams / 100;
        totals[nutrient] += amount;
        if (nutrient === 'energyKcal') mealEnergy += amount;
      }
      if (request.budgetVnd !== undefined) {
        const price = prices.get(item.foodId)?.value;
        if (!Number.isFinite(price)) return false;
        totalCost += price * item.grams / 100;
      }
    }
    const bounds = mealEnergyBounds(MEAL_SLOTS[mealIndex], request);
    if (bounds.min !== undefined && mealEnergy < bounds.min) return false;
    if (bounds.max !== undefined && mealEnergy > bounds.max) return false;
    if (mealHasNoodles) noodleBasedMealCount += 1;
    if (mealHasXoi) xoiMealCount += 1;
  }

  if (noodleBasedMealCount > MAX_NOODLE_BASED_MAIN_MEALS) return false;
  if (xoiMealCount > MAX_XOI_MAIN_MEALS) return false;
  if (!compareLimits(finishTotals(totals), request.hardLimits)) return false;
  if (request.budgetVnd !== undefined && totalCost > request.budgetVnd) return false;
  return true;
}

module.exports = {
  ALGORITHM_VERSION,
  DEFAULT_TARGETS,
  NUTRIENT_KEYS,
  MealPlanValidationError,
  dietaryVarietyPenalty,
  generatePlan,
  generatePlanWithRetainedMeals,
  validateMealPlanRequest,
};
