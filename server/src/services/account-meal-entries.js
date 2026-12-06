const { calculateFood } = require('./nutrition');
const { createDateFormatter, localDateKey, normalizeConsumedAt } = require('./meal-entries');
const { parseFoodId } = require('./food-source');
const { createHash } = require('node:crypto');
const { NUTRIENTS } = require('./food-catalog');

const NUTRIENT_KEYS = ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG', 'fiberG', 'sodiumMg'];
const MEAL_TYPES = new Set(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']);
const MEAL_SOURCES = new Set(['eat_out', 'home_cooked']);
const MAX_FOOD_PRICE_VND = 100000000;
const ENTRY_FIELDS = new Set(['foodId', 'nutritionLabel', 'portion', 'mealType', 'consumedAt', 'timeZone', 'notes', 'foodPriceVnd', 'mealSource']);
const LABEL_NUTRIENT_KEYS = Object.keys(NUTRIENTS);
const USER_LABEL_SOURCE = {
  id: 'user-entered-label',
  label: 'Nhãn dinh dưỡng do người dùng nhập, chưa xác minh',
  edition: 'user-confirmed-unverified',
};

class AccountMealEntryValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AccountMealEntryValidationError';
    this.code = 'VALIDATION_ERROR';
    this.status = 400;
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeNutritionLabel(input) {
  const fields = new Set(['name', 'ingredients', 'netWeightG', 'basisAmountG', 'nutrients']);
  if (!isRecord(input) || Object.keys(input).some(key => !fields.has(key))
    || [...fields].some(key => !Object.hasOwn(input, key))) {
    throw new AccountMealEntryValidationError('nutritionLabel thiếu trường hoặc có trường không được hỗ trợ.');
  }
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const ingredients = typeof input.ingredients === 'string' ? input.ingredients.trim() : null;
  const netWeightG = input.netWeightG;
  const basisAmountG = input.basisAmountG;
  if (!name || name.length > 160 || ingredients === null || ingredients.length > 2000) {
    throw new AccountMealEntryValidationError('Tên món cần từ 1 đến 160 ký tự và thành phần không quá 2000 ký tự.');
  }
  if (!Number.isFinite(netWeightG) || netWeightG < 0.001 || netWeightG > 5000
    || !Number.isFinite(basisAmountG) || basisAmountG < 0.001 || basisAmountG > 5000) {
    throw new AccountMealEntryValidationError('Khối lượng tịnh và cơ sở dinh dưỡng cần từ 0,001 đến 5000 g.');
  }
  const round3 = value => Math.round((value + Number.EPSILON) * 1000) / 1000;
  const roundedNetWeightG = round3(netWeightG);
  const roundedBasisAmountG = round3(basisAmountG);
  if (roundedNetWeightG < 0.001 || roundedNetWeightG > 5000 || roundedBasisAmountG < 0.001 || roundedBasisAmountG > 5000) {
    throw new AccountMealEntryValidationError('Khối lượng tịnh và cơ sở dinh dưỡng cần từ 0,001 đến 5000 g.');
  }
  if (!isRecord(input.nutrients) || Object.keys(input.nutrients).some(key => !LABEL_NUTRIENT_KEYS.includes(key))
    || LABEL_NUTRIENT_KEYS.some(key => !Object.hasOwn(input.nutrients, key))) {
    throw new AccountMealEntryValidationError('nutritionLabel.nutrients cần đủ các chỉ số được hỗ trợ.');
  }
  const nutrients = {};
  for (const key of LABEL_NUTRIENT_KEYS) {
    const value = input.nutrients[key];
    if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
      throw new AccountMealEntryValidationError(`nutritionLabel.nutrients.${key} cần là số không âm hoặc null.`);
    }
    const roundedValue = value === null ? null : round3(value);
    const per100g = roundedValue === null ? null : round3((roundedValue * 100) / roundedBasisAmountG);
    if (per100g !== null && per100g > NUTRIENTS[key].max) {
      throw new AccountMealEntryValidationError(`nutritionLabel.nutrients.${key} vượt giới hạn trên cơ sở 100 g.`);
    }
    nutrients[key] = roundedValue;
  }
  if (nutrients.energyKcal === null) {
    throw new AccountMealEntryValidationError('nutritionLabel cần có năng lượng theo kcal hoặc kJ đã quy đổi.');
  }
  return {
    name,
    ingredients,
    netWeightG: roundedNetWeightG,
    basisAmountG: roundedBasisAmountG,
    nutrients,
  };
}

function userLabelDigest(label) {
  return createHash('sha256').update(JSON.stringify(label)).digest('hex');
}

function createUserLabelFood(input) {
  const label = normalizeNutritionLabel(input);
  const recordId = userLabelDigest(label);
  const source = { ...USER_LABEL_SOURCE, recordId };
  const per100gValues = Object.fromEntries(LABEL_NUTRIENT_KEYS.map(key => {
    const value = label.nutrients[key];
    const converted = value === null ? null : Math.round((value * 100 / label.basisAmountG + Number.EPSILON) * 1000) / 1000;
    return [key, {
      value: converted,
      unit: NUTRIENTS[key].unit,
      status: converted === null ? 'missing' : 'reported',
      ...(converted === null ? { reason: 'Not provided on the user-confirmed package label.' } : {}),
    }];
  }));
  const labelValues = Object.fromEntries(LABEL_NUTRIENT_KEYS.map(key => [key, {
    value: label.nutrients[key],
    unit: NUTRIENTS[key].unit,
    status: label.nutrients[key] === null ? 'missing' : 'reported',
  }]));
  return {
    id: `user-label:${recordId}`,
    recordId,
    name: label.name,
    ingredients: label.ingredients,
    netWeightG: label.netWeightG,
    nutrition: { basis: { amount: 100, unit: 'g' }, values: per100gValues },
    labelNutrition: { basis: { amount: label.basisAmountG, unit: 'g' }, values: labelValues },
    source,
    catalogVersion: 'user-entered-label-v1',
  };
}

function normalizeAccountMealEntryInput(input, now = new Date()) {
  if (!isRecord(input) || Object.keys(input).some(key => !ENTRY_FIELDS.has(key))) {
    throw new AccountMealEntryValidationError('Nội dung nhật ký không hợp lệ hoặc có trường không được hỗ trợ.');
  }
  if (['portion', 'mealType', 'consumedAt', 'timeZone'].some(key => !(key in input))) {
    throw new AccountMealEntryValidationError('Thiếu thông tin bắt buộc của bản ghi bữa ăn.');
  }
  const hasNutritionLabel = Object.hasOwn(input, 'nutritionLabel');
  let nutritionLabel;
  let foodId;
  if (hasNutritionLabel) {
    if (Object.hasOwn(input, 'foodId')) throw new AccountMealEntryValidationError('Không thể kết hợp nutritionLabel với foodId.');
    nutritionLabel = normalizeNutritionLabel(input.nutritionLabel);
    foodId = `user-label:${userLabelDigest(nutritionLabel)}`;
  } else {
    if (!parseFoodId(input.foodId)) throw new AccountMealEntryValidationError('foodId phải là mã thực phẩm có nguồn hợp lệ.');
    foodId = input.foodId;
  }
  if (!isRecord(input.portion) || Object.keys(input.portion).some(key => !['amount', 'unit'].includes(key))
    || !Number.isFinite(input.portion.amount) || input.portion.amount <= 0 || input.portion.amount > 5000 || input.portion.unit !== 'g') {
    throw new AccountMealEntryValidationError('portion cần amount lớn hơn 0 đến 5000 và unit là g.');
  }
  if (!MEAL_TYPES.has(input.mealType)) throw new AccountMealEntryValidationError('mealType không hợp lệ.');
  let formatter;
  try { formatter = createDateFormatter(input.timeZone); }
  catch (error) { throw new AccountMealEntryValidationError(error.message); }
  let consumedAt;
  try { consumedAt = normalizeConsumedAt(input.consumedAt); }
  catch (error) { throw new AccountMealEntryValidationError(error.message); }
  const requestedDate = input.consumedAt.slice(0, 10);
  if (localDateKey(formatter, consumedAt) !== requestedDate) {
    throw new AccountMealEntryValidationError('Ngày và múi giờ phải khớp với thời điểm bữa ăn.');
  }
  if (requestedDate > localDateKey(formatter, now)) {
    throw new AccountMealEntryValidationError('Không thể ghi nhật ký cho ngày chưa đến.');
  }
  if (input.notes !== undefined && input.notes !== null && typeof input.notes !== 'string') {
    throw new AccountMealEntryValidationError('notes phải là chuỗi hoặc null.');
  }
  const notes = typeof input.notes === 'string' ? input.notes.trim() : '';
  if (notes.length > 500) throw new AccountMealEntryValidationError('notes không được dài quá 500 ký tự.');
  const rawPrice = input.foodPriceVnd;
  const foodPriceVnd = rawPrice === undefined || rawPrice === null ? null
    : typeof rawPrice === 'string' && /^\d{1,9}$/.test(rawPrice) ? Number(rawPrice) : rawPrice;
  if (foodPriceVnd !== null && (!Number.isSafeInteger(foodPriceVnd) || foodPriceVnd < 0 || foodPriceVnd > MAX_FOOD_PRICE_VND)) {
    throw new AccountMealEntryValidationError(`foodPriceVnd phải là số đồng từ 0 đến ${MAX_FOOD_PRICE_VND}, hoặc null.`);
  }
  const mealSource = input.mealSource === undefined || input.mealSource === null ? null : input.mealSource;
  if (mealSource !== null && !MEAL_SOURCES.has(mealSource)) {
    throw new AccountMealEntryValidationError('mealSource phải là eat_out, home_cooked hoặc null.');
  }
  const portionGrams = Number(input.portion.amount.toFixed(3));
  if (portionGrams <= 0) throw new AccountMealEntryValidationError('portion cần amount ít nhất 0,001 g.');
  return {
    foodId,
    ...(hasNutritionLabel ? { nutritionLabel } : {}),
    portion: { amount: portionGrams, unit: 'g' },
    mealType: input.mealType,
    consumedAt,
    timeZone: input.timeZone,
    notes: notes || null,
    foodPriceVnd,
    mealSource,
  };
}

function entryFromFood(input, food, id, createdAt, previous = {}) {
  if (!food || food.id !== input.foodId || typeof food.catalogVersion !== 'string' || !food.catalogVersion.trim()
    || !food.nutrition?.values || typeof food.source?.id !== 'string' || !food.source.id.trim()
    || !food.source.recordId || !food.source.edition) {
    throw new AccountMealEntryValidationError('Không có bản ghi dinh dưỡng có nguồn khớp với foodId.');
  }
  return {
    id,
    foodId: food.id,
    foodName: food.name,
    portion: { ...input.portion },
    mealType: input.mealType,
    foodPriceVnd: input.foodPriceVnd,
    mealSource: input.mealSource,
    consumedAt: input.consumedAt,
    timeZone: input.timeZone,
    notes: input.notes,
    nutrients: calculateFood(food, input.portion.amount),
    source: structuredClone(food.source),
    catalogVersion: food.catalogVersion,
    foodSnapshot: structuredClone(food),
    createdAt: previous.createdAt || new Date(createdAt).toISOString(),
    updatedAt: new Date(createdAt).toISOString(),
  };
}

function createAccountMealEntry(input, food, id, now = new Date()) {
  return entryFromFood(input, food, id, now, {});
}

function updateAccountMealEntry(current, input, food, now = new Date()) {
  return entryFromFood(input, food, current.id, now, current);
}

function aggregateMealEntries(entries) {
  if (!entries.length) return { hasEntries: false, totals: null };
  const totals = Object.fromEntries(NUTRIENT_KEYS.map(key => [key, 0]));
  for (const entry of entries) {
    for (const key of NUTRIENT_KEYS) {
      const value = entry.nutrients?.[key];
      if (!Number.isFinite(value) || totals[key] === null) totals[key] = null;
      else totals[key] += value;
    }
  }
  for (const key of NUTRIENT_KEYS) if (Number.isFinite(totals[key])) totals[key] = Math.round((totals[key] + Number.EPSILON) * 10) / 10;
  return { hasEntries: true, totals };
}

function aggregateSpending(entries) {
  const spending = { totalVnd: 0, eatOutVnd: 0, homeCookedVnd: 0, pricedEntries: 0 };
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.foodPriceVnd) || entry.foodPriceVnd < 0) continue;
    if (entry.mealSource !== 'eat_out' && entry.mealSource !== 'home_cooked') continue;
    spending.totalVnd += entry.foodPriceVnd;
    spending[entry.mealSource === 'eat_out' ? 'eatOutVnd' : 'homeCookedVnd'] += entry.foodPriceVnd;
    spending.pricedEntries += 1;
  }
  return spending;
}

function buildNutritionReport({ entries, dates, timeZone }) {
  const formatter = createDateFormatter(timeZone);
  const grouped = new Map(dates.map(date => [date, []]));
  for (const entry of entries) {
    const date = localDateKey(formatter, entry.consumedAt);
    grouped.get(date)?.push(entry);
  }
  const days = dates.map(date => ({ date, ...aggregateMealEntries(grouped.get(date)), spending: aggregateSpending(grouped.get(date)) }));
  const sourceMap = new Map();
  for (const entry of entries) {
    const source = entry.source;
    if (source?.id && source?.recordId) sourceMap.set(`${source.id}:${source.recordId}:${source.edition}`, {
      id: source.id,
      label: source.label,
      recordId: source.recordId,
      edition: source.edition,
      catalogVersion: entry.catalogVersion,
    });
  }
  return { reportVersion: 1, timeZone, days, sources: [...sourceMap.values()] };
}

module.exports = {
  AccountMealEntryValidationError,
  NUTRIENT_KEYS,
  aggregateMealEntries,
  aggregateSpending,
  buildNutritionReport,
  createAccountMealEntry,
  createUserLabelFood,
  normalizeNutritionLabel,
  normalizeAccountMealEntryInput,
  updateAccountMealEntry,
};
