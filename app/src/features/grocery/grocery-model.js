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
  STEP_BY_UNIT,
  UNIT_LABELS,
  classifyFoodMeasurement,
} = require('../../../../shared/domain/food-measurement.cjs');

const UNIT_BY_KEY = Object.fromEntries(GROCERY_UNITS.map(unit => [unit.key, unit]));
export const SUPPORTED_UNITS = new Set(GROCERY_UNITS.map(unit => unit.key));

export function formatGroceryUnit(unit) {
  return UNIT_LABELS[unit] || UNIT_BY_KEY[unit]?.label || unit;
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
