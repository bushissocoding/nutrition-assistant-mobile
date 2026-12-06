const { FOOD_ID_PATTERN, parseFoodId } = require('./food-source');
const {
  classifyFoodMeasurement,
  formatAllowedUnitsLabel,
  isUnitAllowedForFood,
  mergeQuantities,
} = require('./food-measurement');

const UNITS = new Set(['g', 'kg', 'ml', 'l', 'piece', 'bunch', 'pack']);
const MAX_AMOUNT = 1_000_000;
const CUSTOM_NAME_MAX_LENGTH = 100;

class AccountGroceryValidationError extends Error {
  constructor(message, code = 'VALIDATION_ERROR', status = 400) {
    super(message);
    this.name = 'AccountGroceryValidationError';
    this.code = code;
    this.status = status;
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeGroceryAmount(value) {
  if (!isRecord(value) || Object.keys(value).some(key => !['amount', 'unit'].includes(key))
    || !Number.isFinite(value.amount) || value.amount <= 0 || value.amount > MAX_AMOUNT
    || typeof value.unit !== 'string' || !UNITS.has(value.unit)) {
    throw new AccountGroceryValidationError('amount hoặc unit của nguyên liệu không hợp lệ.');
  }
  const amount = Number(value.amount.toFixed(3));
  if (amount <= 0) throw new AccountGroceryValidationError('amount phải lớn hơn 0 đến 1.000.000.');
  return { amount, unit: value.unit };
}

function normalizePantryMutation(input, { allowCustom = true } = {}) {
  if (!isRecord(input)) throw new AccountGroceryValidationError('Nguyên liệu không hợp lệ.');
  if ('customName' in input) {
    if (!allowCustom) {
      throw new AccountGroceryValidationError('Chỉ được chọn thực phẩm có mã nguồn hợp lệ trong danh sách; nguồn và chủ sở hữu do máy chủ xác định.');
    }
    if (Object.keys(input).sort().join(',') !== 'amount,customName,unit'
      || typeof input.customName !== 'string'
      || !input.customName.trim()
      || input.customName.trim().length > CUSTOM_NAME_MAX_LENGTH
      || input.unit !== 'g') {
      throw new AccountGroceryValidationError(`Tên tự nhập phải dài từ 1 đến ${CUSTOM_NAME_MAX_LENGTH} ký tự và dùng đơn vị g.`);
    }
    return {
      customName: input.customName.normalize('NFC').trim().replace(/\s+/g, ' '),
      ...normalizeGroceryAmount({ amount: input.amount, unit: input.unit }),
    };
  }
  if (Object.keys(input).some(key => !['foodId', 'amount', 'unit'].includes(key))
    || typeof input.foodId !== 'string' || !FOOD_ID_PATTERN.test(input.foodId)) {
    throw new AccountGroceryValidationError('Chỉ được chọn thực phẩm có mã nguồn hợp lệ trong danh sách; nguồn và chủ sở hữu do máy chủ xác định.');
  }
  return { foodId: input.foodId, ...normalizeGroceryAmount({ amount: input.amount, unit: input.unit }) };
}

function validateFoodMeasurementUnit(food, unit) {
  const measurement = food?.measurement?.allowedUnits?.length ? food.measurement : classifyFoodMeasurement(food);
  if (!isUnitAllowedForFood(food, unit)) {
    throw new AccountGroceryValidationError(
      `Món "${food?.name || 'đã chọn'}" chỉ phù hợp đong theo: ${formatAllowedUnitsLabel(measurement.allowedUnits)}.`,
      'INVALID_MEASUREMENT_UNIT',
      400,
    );
  }
  return measurement;
}

function normalizeShoppingItemPatch(input) {
  const allowed = new Set(['amount', 'unit', 'purchased']);
  if (!isRecord(input) || Object.keys(input).length === 0 || Object.keys(input).some(key => !allowed.has(key))) {
    throw new AccountGroceryValidationError('Cần cung cấp thay đổi số lượng, đơn vị hoặc trạng thái mua.');
  }
  const patch = {};
  if ('amount' in input || 'unit' in input) {
    const amount = input.amount;
    const unit = input.unit;
    if (amount === undefined || unit === undefined) {
      throw new AccountGroceryValidationError('Khi sửa số lượng cần gửi đồng thời amount và unit.');
    }
    Object.assign(patch, normalizeGroceryAmount({ amount, unit }));
  }
  if ('purchased' in input) {
    if (typeof input.purchased !== 'boolean') throw new AccountGroceryValidationError('purchased phải là boolean.');
    patch.purchased = input.purchased;
  }
  return patch;
}

function normalizePantryItemPatch(input) {
  if (!isRecord(input) || Object.keys(input).length === 0 || Object.keys(input).some(key => !['amount', 'unit'].includes(key))) {
    throw new AccountGroceryValidationError('Kho nhà chỉ cho phép cập nhật số lượng và đơn vị.');
  }
  return normalizeGroceryAmount(input);
}

function normalizeShoppingBatchInput(input) {
  const allowed = new Set(['items', 'mergeExisting', 'replaceIncompatible']);
  if (!isRecord(input) || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 50
    || Object.keys(input).some(key => !allowed.has(key))) {
    throw new AccountGroceryValidationError('Danh sách thêm hàng loạt phải có 1–50 nguyên liệu hợp lệ.');
  }
  if (input.mergeExisting !== undefined && typeof input.mergeExisting !== 'boolean') {
    throw new AccountGroceryValidationError('mergeExisting phải là boolean.');
  }
  if (input.replaceIncompatible !== undefined && typeof input.replaceIncompatible !== 'boolean') {
    throw new AccountGroceryValidationError('replaceIncompatible phải là boolean.');
  }
  const deduped = new Map();
  for (const raw of input.items) {
    const normalized = normalizePantryMutation(raw, { allowCustom: false });
    const existing = deduped.get(normalized.foodId);
    if (!existing) {
      deduped.set(normalized.foodId, normalized);
      continue;
    }
    const merged = mergeQuantities(existing.amount, existing.unit, normalized.amount, normalized.unit);
    if (!merged || !merged.compatible) {
      throw new AccountGroceryValidationError(
        'Không thể gộp cùng một thực phẩm với hai đơn vị không tương thích trong cùng một yêu cầu.',
        'INCOMPATIBLE_MEASUREMENT_UNIT',
        400,
      );
    }
    deduped.set(normalized.foodId, { foodId: normalized.foodId, amount: merged.amount, unit: merged.unit });
  }
  return {
    items: [...deduped.values()],
    mergeExisting: input.mergeExisting !== false,
    replaceIncompatible: input.replaceIncompatible === true,
  };
}

function normalizeMarkAllPatch(input) {
  if (!isRecord(input) || Object.keys(input).length !== 1 || typeof input.purchased !== 'boolean') {
    throw new AccountGroceryValidationError('Cần cung cấp purchased là boolean.');
  }
  return { purchased: input.purchased };
}

function normalizeSyncPurchasedInput(input) {
  if (input === undefined) return { overwriteIncompatible: false };
  if (!isRecord(input) || Object.keys(input).some(key => key !== 'overwriteIncompatible')) {
    throw new AccountGroceryValidationError('Tham số đồng bộ vào kho không hợp lệ.');
  }
  if (input.overwriteIncompatible !== undefined && typeof input.overwriteIncompatible !== 'boolean') {
    throw new AccountGroceryValidationError('overwriteIncompatible phải là boolean.');
  }
  return { overwriteIncompatible: input.overwriteIncompatible === true };
}

function combineSavedPlanPortions(savedResult) {
  if (!savedResult || savedResult.status !== 'feasible' || !Array.isArray(savedResult.plan) || savedResult.plan.length === 0) {
    throw new AccountGroceryValidationError('Chỉ có thể tạo danh sách từ thực đơn đã lưu và khả thi.', 'PLAN_NOT_FEASIBLE', 409);
  }
  const items = new Map();
  for (const meal of savedResult.plan) {
    if (!Array.isArray(meal?.portions)) throw new AccountGroceryValidationError('Snapshot thực đơn không có thành phần hợp lệ.', 'PLAN_INVALID', 422);
    for (const portion of meal.portions) {
      const provenance = portion?.provenance;
      if (!parseFoodId(portion?.foodId)
        || typeof portion.food !== 'string' || !portion.food.trim() || portion.food.length > 500
        || !Number.isFinite(portion.grams) || portion.grams <= 0 || portion.grams > 5000
        || typeof provenance?.sourceId !== 'string' || !/^[A-Za-z][A-Za-z0-9._-]{0,63}$/.test(provenance.sourceId)
        || typeof provenance.sourceRecordId !== 'string'
        || typeof provenance.edition !== 'string' || typeof provenance.catalogVersion !== 'string') {
        throw new AccountGroceryValidationError('Snapshot có thành phần thiếu nguồn hoặc số lượng.', 'PLAN_INVALID', 422);
      }
      const source = { id: provenance.sourceId, recordId: provenance.sourceRecordId, edition: provenance.edition };
      const existing = items.get(portion.foodId);
      if (existing && (existing.name !== portion.food || JSON.stringify(existing.source) !== JSON.stringify(source)
        || existing.catalogVersion !== provenance.catalogVersion)) {
        throw new AccountGroceryValidationError('Cùng một thành phần có nguồn không thống nhất trong snapshot.', 'PLAN_INVALID', 422);
      }
      const amount = (existing?.amount || 0) + portion.grams;
      if (amount > MAX_AMOUNT) throw new AccountGroceryValidationError('Tổng số lượng thành phần vượt giới hạn.', 'PLAN_INVALID', 422);
      items.set(portion.foodId, {
        foodId: portion.foodId,
        name: portion.food,
        amount: Number(amount.toFixed(3)),
        unit: 'g',
        source,
        catalogVersion: provenance.catalogVersion,
      });
    }
  }
  if (!items.size) throw new AccountGroceryValidationError('Thực đơn không có thành phần để mua.', 'PLAN_INVALID', 422);
  return [...items.values()].sort((left, right) => left.foodId.localeCompare(right.foodId));
}

module.exports = {
  AccountGroceryValidationError,
  FOOD_ID_PATTERN,
  MAX_AMOUNT,
  UNITS,
  combineSavedPlanPortions,
  mergeQuantities,
  normalizeGroceryAmount,
  normalizeMarkAllPatch,
  normalizePantryItemPatch,
  normalizePantryMutation,
  normalizeShoppingBatchInput,
  normalizeShoppingItemPatch,
  normalizeSyncPurchasedInput,
  validateFoodMeasurementUnit,
};
