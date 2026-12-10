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
  isAssumedWaterIngredient,
  mergeQuantities,
} = require('../../../../shared/domain/food-measurement.cjs');

const UNIT_BY_KEY = Object.fromEntries(GROCERY_UNITS.map(unit => [unit.key, unit]));
export const SUPPORTED_UNITS = new Set(GROCERY_UNITS.map(unit => unit.key));
const GROUP_ORDER_INDEX = Object.fromEntries(MEASUREMENT_GROUP_ORDER.map((group, index) => [group, index]));

export { mergeQuantities };

export function formatGroceryUnit(unit) {
  return UNIT_LABELS[unit] || UNIT_BY_KEY[unit]?.label || unit;
}

export function formatGroceryAmount(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value < 0) return '0';
  const rounded = Math.round(value);
  if (value > 0 && rounded === 0) return 'dưới 1';
  return String(rounded);
}

export function roundGroceryAmount(amount) {
  const value = Number(String(amount ?? '').replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.max(1, Math.round(value));
}

export function getMaxMenuDateKey(weeklyMenus = {}) {
  const keys = Object.keys(weeklyMenus || {})
    .filter(key => /^\d{4}-\d{2}-\d{2}$/.test(key) && weeklyMenus[key])
    .sort();
  return keys.length ? keys[keys.length - 1] : null;
}

export function getFoodMeasurement(item) {
  const apiMeasurement = item?.measurement || item?.source?.measurement;
  if (apiMeasurement && Array.isArray(apiMeasurement.allowedUnits) && apiMeasurement.allowedUnits.length > 0) {
    const allowedUnits = apiMeasurement.allowedUnits.filter(unit => SUPPORTED_UNITS.has(unit));
    if (allowedUnits.length > 0) {
      const defaultUnit = allowedUnits.includes(apiMeasurement.defaultUnit) ? apiMeasurement.defaultUnit : allowedUnits[0];
      const rawHint = typeof apiMeasurement.unitHint === 'string' && !apiMeasurement.unitHint.startsWith('Đơn vị được ghi nhận')
        ? apiMeasurement.unitHint
        : '';
      return {
        group: apiMeasurement.group || 'general',
        categoryLabel: apiMeasurement.categoryLabel || item?.category || 'Thực phẩm',
        defaultUnit,
        allowedUnits,
        unitHint: rawHint || `Đong theo: ${allowedUnits.map(formatGroceryUnit).join(', ')}`,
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
  const list = (Array.isArray(items) ? items : []).filter(
    item => !isAssumedWaterIngredient(item?.foodName || item?.name, item?.foodId),
  );
  if (filter === 'pending') return list.filter(item => !item.purchased);
  if (filter === 'purchased') return list.filter(item => item.purchased);
  return list;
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

function parseDateKey(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function formatLocalDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function shiftDateKey(dateKey, deltaDays) {
  const date = parseDateKey(dateKey) || new Date();
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + deltaDays);
  return formatLocalDateKey(next);
}

export function formatDisplayDate(dateKey) {
  const date = parseDateKey(dateKey);
  if (!date) return String(dateKey || '');
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

export function clampGroceryDateRange({ startDate, endDate, todayKey, maxMenuDate = '' } = {}) {
  const safeToday = parseDateKey(todayKey) ? todayKey : formatLocalDateKey(new Date());
  const rawStart = parseDateKey(startDate) ? startDate : safeToday;
  let nextStart = rawStart < safeToday ? safeToday : rawStart;
  if (maxMenuDate && parseDateKey(maxMenuDate) && maxMenuDate >= safeToday && nextStart > maxMenuDate) {
    nextStart = maxMenuDate;
  }
  const rawEnd = parseDateKey(endDate) ? endDate : nextStart;
  let nextEnd = rawEnd < nextStart ? nextStart : rawEnd;
  if (maxMenuDate && parseDateKey(maxMenuDate) && maxMenuDate >= nextStart && nextEnd > maxMenuDate) {
    nextEnd = maxMenuDate;
  }
  return { startDate: nextStart, endDate: nextEnd };
}

export function listDateKeysInRange(startDateKey, endDateKey) {
  const start = parseDateKey(startDateKey);
  const end = parseDateKey(endDateKey);
  if (!start || !end || start > end) return [];
  const keys = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  let guard = 0;
  while (cursor <= end && guard < 62) {
    keys.push(formatLocalDateKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
    guard += 1;
  }
  return keys;
}

function normalizeMealSlotKey(slot) {
  if (slot === 'Bữa phụ sáng' || slot === 'Bữa phụ chiều') return 'Bữa phụ';
  return slot;
}

export function extractSelfCookedIngredients({ weeklyMenus = {}, homeCookedMeals = {}, startDate, endDate }) {
  const dateKeys = listDateKeysInRange(startDate, endDate);
  const byFoodId = new Map();
  const mealEntries = [];

  for (const dateKey of dateKeys) {
    const menu = weeklyMenus?.[dateKey];
    const cookedSlots = homeCookedMeals?.[dateKey];
    if (!menu || !Array.isArray(menu.plan) || !cookedSlots) continue;

    for (const meal of menu.plan) {
      const slotKey = normalizeMealSlotKey(meal?.slot);
      const isCooked = Boolean(cookedSlots[meal?.slot] || (slotKey && cookedSlots[slotKey]));
      if (!isCooked) continue;

      const portions = Array.isArray(meal.portions) ? meal.portions : [];
      const portionIds = [];
      for (const portion of portions) {
        if (Array.isArray(portion?.recipeIngredients) && portion.recipeIngredients.length > 0) {
          for (const ingredient of portion.recipeIngredients) {
            if (ingredient?.groceryEligible === false || ingredient?.stockPolicy === 'assumed-household-staple') continue;
            if (isAssumedWaterIngredient(ingredient?.name, ingredient?.foodId)) continue;
            const foodId = ingredient?.foodId;
            const amount = Number(ingredient?.shoppingAmount ?? ingredient?.amount ?? ingredient?.grams);
            const unit = ingredient?.shoppingUnit || ingredient?.unit || 'g';
            if (typeof foodId !== 'string' || !foodId.trim() || !Number.isFinite(amount) || amount <= 0) continue;
            portionIds.push(`${foodId}:${amount}:${unit}`);
            const existing = byFoodId.get(foodId);
            if (!existing) {
              byFoodId.set(foodId, { foodId, amount: Number(amount.toFixed(3)), unit });
            } else {
              const merged = mergeQuantities(existing.amount, existing.unit, amount, unit);
              if (merged?.compatible) {
                byFoodId.set(foodId, { foodId, amount: merged.amount, unit: merged.unit });
              }
            }
          }
        } else if (typeof portion?.foodId === 'string' && portion.foodId.trim()) {
          const amount = Number(portion?.grams ?? portion?.amount ?? 100);
          const unit = portion?.unit || 'g';
          if (!Number.isFinite(amount) || amount <= 0) continue;
          portionIds.push(`${portion.foodId}:${amount}:${unit}`);
          const existing = byFoodId.get(portion.foodId);
          if (!existing) {
            byFoodId.set(portion.foodId, { foodId: portion.foodId, amount: Number(amount.toFixed(3)), unit });
          } else {
            const merged = mergeQuantities(existing.amount, existing.unit, amount, unit);
            if (merged?.compatible) {
              byFoodId.set(portion.foodId, { foodId: portion.foodId, amount: merged.amount, unit: merged.unit });
            }
          }
        }
      }

      mealEntries.push(`${dateKey}:${slotKey}:${meal.id || meal.name}:${portionIds.join(',')}`);
    }
  }

  const items = [...byFoodId.values()].sort((a, b) => a.foodId.localeCompare(b.foodId));
  return {
    items,
    cookedMealCount: mealEntries.length,
    signature: mealEntries.length ? JSON.stringify({ startDate, endDate, mealEntries }) : '',
  };
}
