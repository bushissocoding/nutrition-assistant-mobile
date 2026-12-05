export const GROCERY_UNITS = [
  { key: 'g', label: 'g' },
  { key: 'kg', label: 'kg' },
  { key: 'ml', label: 'ml' },
  { key: 'l', label: 'l' },
  { key: 'piece', label: 'cái' },
  { key: 'bunch', label: 'bó' },
  { key: 'pack', label: 'gói' },
];

const {
  MEASUREMENT_GROUPS,
  MEASUREMENT_GROUP_ORDER,
  STEP_BY_UNIT,
  UNIT_LABELS,
  classifyFoodMeasurement,
  convertMetricAmount,
  mergeQuantities,
  subtractQuantities,
} = require('../../../../shared/domain/food-measurement.cjs');

const UNIT_BY_KEY = Object.fromEntries(GROCERY_UNITS.map(unit => [unit.key, unit]));
export const SUPPORTED_UNITS = new Set(GROCERY_UNITS.map(unit => unit.key));
const GROUP_ORDER_INDEX = Object.fromEntries(MEASUREMENT_GROUP_ORDER.map((group, index) => [group, index]));

export { mergeQuantities, subtractQuantities };

export function formatGroceryUnit(unit) {
  return UNIT_LABELS[unit] || UNIT_BY_KEY[unit]?.label || unit;
}

export function formatGroceryAmount(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value)) return '0';
  return String(Number(value.toFixed(3)));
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
  return classifyFoodMeasurement({
    name: item?.name,
    categoryId: item?.categoryId || item?.source?.categoryId,
  });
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
  const converted = convertMetricAmount(amount, fromUnit, toUnit);
  return converted === null ? null : String(converted);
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

export function isLowStockPantryItem(item) {
  return Boolean(item) && Number.isFinite(item.amount) && item.amount <= getStepDeltaForUnit(item.unit);
}

export function getLowStockPantryItems(pantryItems) {
  return (Array.isArray(pantryItems) ? pantryItems : []).filter(
    item => isLowStockPantryItem(item) && typeof item.foodId === 'string' && !isCustomGroceryFood(item),
  );
}

export function groupShoppingItemsByCategory(items) {
  const buckets = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    const measurement = getFoodMeasurement(item);
    const groupKey = MEASUREMENT_GROUPS[measurement.group] ? measurement.group : 'general';
    const title = measurement.categoryLabel || MEASUREMENT_GROUPS[groupKey]?.categoryLabel || 'Thực phẩm khác';
    if (!buckets.has(groupKey)) buckets.set(groupKey, { key: groupKey, title, data: [] });
    buckets.get(groupKey).data.push(item);
  }
  return [...buckets.values()].sort((left, right) => {
    const leftRank = GROUP_ORDER_INDEX[left.key] ?? 999;
    const rightRank = GROUP_ORDER_INDEX[right.key] ?? 999;
    return leftRank - rightRank;
  });
}

export function getPantryCoverageForItem(shoppingItem, pantryItems) {
  if (!shoppingItem?.foodId || !Array.isArray(pantryItems)) return null;
  const pantryItem = pantryItems.find(row => row.foodId === shoppingItem.foodId);
  if (!pantryItem) return null;
  const diff = subtractQuantities(shoppingItem.amount, shoppingItem.unit, pantryItem.amount, pantryItem.unit);
  return {
    pantryItem,
    compatible: diff.compatible,
    remainingNeededAmount: diff.compatible ? diff.remainingAmount : null,
    remainingNeededUnit: diff.compatible ? diff.unit : null,
    hasEnoughInPantry: diff.compatible ? diff.covered : false,
  };
}

export function buildCreateItemPayload(item) {
  if (!item?.foodId || isCustomGroceryFood(item)) return null;
  return { foodId: item.foodId, amount: item.amount, unit: item.unit };
}
