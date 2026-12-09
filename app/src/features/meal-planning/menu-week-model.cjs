function asLocalDate(value) {
  if (value instanceof Date) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }

  if (typeof value === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError('A valid local date is required.');
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function toDateKey(value) {
  const date = asLocalDate(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function weekdayIndex(value) {
  return (asLocalDate(value).getDay() + 6) % 7;
}

function weekOffsetValue(mode) {
  if (Number.isInteger(mode) && mode >= 0) return mode;
  return mode === 'next' ? 1 : 0;
}

function getWeekDates(referenceDate, mode = 'current') {
  const date = asLocalDate(referenceDate);
  const monday = new Date(date);
  monday.setDate(date.getDate() - weekdayIndex(date) + weekOffsetValue(mode) * 7);
  return Array.from({ length: 7 }, (_value, index) => {
    const day = new Date(monday);
    day.setDate(monday.getDate() + index);
    return day;
  });
}

const MAXIMUM_VISIBLE_WEEK_OFFSET = 1;

function getMaximumVisibleWeekOffset() {
  return MAXIMUM_VISIBLE_WEEK_OFFSET;
}

function dateInWeek(referenceDate, mode, dayIndex) {
  if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex > 6) {
    throw new RangeError('Weekday index must be between 0 and 6.');
  }
  return getWeekDates(referenceDate, mode)[dayIndex];
}

function isDateEditable(mode, date, today = new Date()) {
  if (weekOffsetValue(mode) > 0) return true;
  return toDateKey(date) >= toDateKey(today);
}

function getMenuItemId(meal, index) {
  return String(meal?.id || `${meal?.slot || 'meal'}:${meal?.name || 'Món ăn'}:${index}`);
}

function getMealDisplayItems(meals) {
  if (!Array.isArray(meals)) return [];
  return meals.flatMap((meal, parentIndex) => {
    const portions = Array.isArray(meal?.portions) ? meal.portions : [];
    if (!portions.length) {
      return [{ id: getMenuItemId(meal, parentIndex), meal, parentIndex, portion: null }];
    }
    return portions.map((portion, portionIndex) => {
      const portionKey = typeof portion?.foodId === 'string' && portion.foodId.trim()
        ? portion.foodId
        : String(portionIndex);
      const id = `${getMenuItemId(meal, parentIndex)}:${portionKey}`;
      const { referencePriceSummary, preparationTimeMinutes, instructions: mealInstructions, ...mealDetails } = meal;
      const dishName = portions.length > 1 ? (portion?.food || meal.name) : (meal.name || portion?.food);
      let dishInstructions = Array.isArray(portion?.instructions) && portion.instructions.length
        ? portion.instructions
        : [];
      if (!dishInstructions.length && Array.isArray(mealInstructions) && mealInstructions.length) {
        if (portions.length === 1) {
          dishInstructions = mealInstructions;
        } else {
          const targetName = String(portion?.food || '').trim().toLocaleLowerCase('vi-VN');
          const matched = targetName
            ? mealInstructions.filter(line => String(line || '').toLocaleLowerCase('vi-VN').includes(targetName))
            : [];
          dishInstructions = matched;
        }
      }
      const dishPrepTime = Number.isFinite(portion?.preparationTimeMinutes)
        ? portion.preparationTimeMinutes
        : portions.length === 1 ? preparationTimeMinutes : null;
      const dishRefPrice = portion?.referencePriceSummary || (portions.length === 1 ? referencePriceSummary : null);
      return {
        id,
        parentIndex,
        portion,
        meal: {
          ...mealDetails,
          id,
          name: dishName,
          portions: [portion],
          ...(dishInstructions.length ? { instructions: dishInstructions } : { instructions: [] }),
          ...(Number.isFinite(dishPrepTime) ? { preparationTimeMinutes: dishPrepTime } : {}),
          ...(portion?.nutrients ? { nutrients: portion.nutrients } : portions.length === 1 && meal.nutrients ? { nutrients: meal.nutrients } : {}),
          ...(dishRefPrice ? { referencePriceSummary: dishRefPrice } : {}),
        },
      };
    });
  });
}

function removeMealDisplayItems(meals, selectedItemIds) {
  if (!Array.isArray(meals)) return [];
  const selected = new Set(selectedItemIds || []);
  const allDisplayItems = getMealDisplayItems(meals);
  return meals.flatMap((meal, parentIndex) => {
    const portions = Array.isArray(meal?.portions) ? meal.portions : [];
    const displayItems = allDisplayItems.filter(item => item.parentIndex === parentIndex);
    if (!portions.length) return selected.has(displayItems[0]?.id) ? [] : [meal];

    const retained = displayItems
      .filter(item => !selected.has(item.id))
      .map(item => item.portion);
    if (!retained.length) return [];

    const nutrientKeys = ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG', 'fiberG', 'sodiumMg'];
    const hasPortionNutrients = retained.every(portion => nutrientKeys.every(key => Number.isFinite(portion?.nutrients?.[key])));
    const nutrients = hasPortionNutrients
      ? Object.fromEntries(nutrientKeys.map(key => [key, retained.reduce((sum, portion) => sum + portion.nutrients[key], 0)]))
      : Object.fromEntries(nutrientKeys.map(key => [key, null]));
    const retainedPrepMinutes = retained
      .map(portion => portion?.preparationTimeMinutes)
      .filter(value => Number.isFinite(value) && value > 0);
    const retainedPrices = retained
      .map(portion => portion?.referencePriceSummary)
      .filter(Boolean);
    const retainedRefPrice = retainedPrices.length === retained.length && retainedPrices.length > 0
      ? {
          lowVnd: Math.round(retainedPrices.reduce((sum, price) => sum + (Number.isFinite(price.lowVnd) ? price.lowVnd : 0), 0)),
          midpointVnd: Math.round(retainedPrices.reduce((sum, price) => sum + (
            Number.isFinite(price.midpointVnd)
              ? price.midpointVnd
              : Number.isFinite(price.lowVnd) && Number.isFinite(price.highVnd)
                ? (price.lowVnd + price.highVnd) / 2
                : 0
          ), 0)),
          highVnd: Math.round(retainedPrices.reduce((sum, price) => sum + (Number.isFinite(price.highVnd) ? price.highVnd : 0), 0)),
          unit: 'VND',
          budgetEligible: retainedPrices.every(price => price.budgetEligible === true),
        }
      : null;
    const {
      preparationTimeMinutes: _ignoredPrepTime,
      referencePriceSummary: _ignoredRefPrice,
      ...retainedMealFields
    } = meal;
    return [{
      ...retainedMealFields,
      name: retained.map(portion => portion?.food).filter(Boolean).join(' · ') || meal.name,
      portions: retained,
      nutrients,
      ...(retainedPrepMinutes.length ? { preparationTimeMinutes: Math.max(...retainedPrepMinutes) } : {}),
      ...(retainedRefPrice ? { referencePriceSummary: retainedRefPrice } : {}),
    }];
  });
}

const CORE_MEAL_SLOTS = Object.freeze(['Bữa sáng', 'Bữa trưa', 'Bữa tối']);

function getMealSignatures(menu, slots = null) {
  if (!Array.isArray(menu?.plan)) return [];
  return menu.plan.flatMap(meal => {
    const slot = meal?.slot === 'Bữa phụ sáng' || meal?.slot === 'Bữa phụ chiều' ? 'Bữa phụ' : meal?.slot;
    if (Array.isArray(slots) && !slots.includes(slot)) return [];
    const foodIds = [...new Set((Array.isArray(meal?.portions) ? meal.portions : [])
      .map(portion => portion?.foodId)
      .filter(id => typeof id === 'string' && id.trim()))].sort();
    return typeof slot === 'string' && foodIds.length
      ? [{ slot, foodIds }]
      : [];
  });
}

function getCoreMealSignatures(menu) {
  return getMealSignatures(menu, CORE_MEAL_SLOTS);
}

function getRecentMealDays(menus, date, numberOfDays = 2) {
  const day = asLocalDate(date);
  if (!Number.isInteger(numberOfDays) || numberOfDays < 1 || numberOfDays > 13) {
    throw new RangeError('Recent menu history must include between 1 and 13 days.');
  }
  return Array.from({ length: numberOfDays }, (_value, index) => index - numberOfDays).map(offset => {
    const previousDate = new Date(day);
    previousDate.setDate(day.getDate() + offset);
    const dateKey = toDateKey(previousDate);
    return { date: dateKey, meals: getCoreMealSignatures(menus?.[dateKey]) };
  });
}

function hashRequestPayload(payload) {
  const text = JSON.stringify(payload);
  let first = 0x811c9dc5;
  let second = 0x27d4eb2d;
  for (let index = 0; index < text.length; index += 1) {
    const character = text.charCodeAt(index);
    first = Math.imul(first ^ character, 0x01000193);
    second = Math.imul(second ^ (character + index), 0x85ebca6b);
  }
  return `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`;
}

function getWeekGenerationRequestKey(algorithmVersion, payload) {
  return `week-${algorithmVersion}-${hashRequestPayload(payload)}`;
}

function getMealDaysAroundDate(menus, date, numberOfDays = 13) {
  const day = asLocalDate(date);
  if (!Number.isInteger(numberOfDays) || numberOfDays < 1 || numberOfDays > 13) {
    throw new RangeError('Surrounding menu history must include between 1 and 13 days.');
  }
  return Array.from({ length: numberOfDays * 2 }, (_value, index) => index - numberOfDays)
    .map(offset => offset < 0 ? offset : offset + 1)
    .map(offset => {
      const nearbyDate = new Date(day);
      nearbyDate.setDate(day.getDate() + offset);
      const dateKey = toDateKey(nearbyDate);
      return { date: dateKey, meals: getCoreMealSignatures(menus?.[dateKey]) };
    });
}

function getRecentMealSignatures(menus, date) {
  const day = asLocalDate(date);
  return [-2, -1].flatMap(offset => {
    const previousDate = new Date(day);
    previousDate.setDate(day.getDate() + offset);
    return getMealSignatures(menus?.[toDateKey(previousDate)]);
  });
}

function getAdjacentMealSignatures(menus, date) {
  const day = asLocalDate(date);
  return [-2, -1, 1, 2].flatMap(offset => {
    const adjacentDate = new Date(day);
    adjacentDate.setDate(day.getDate() + offset);
    return getMealSignatures(menus?.[toDateKey(adjacentDate)]);
  });
}

function removeMenuItems(plan, selectedMealIds) {
  if (!plan || !Array.isArray(plan.plan)) return plan;
  const selected = new Set(selectedMealIds || []);
  const meals = plan.plan.filter((meal, index) => !selected.has(getMenuItemId(meal, index)));
  const nutrientKeys = ['energyKcal', 'proteinG', 'fatG', 'fiberG', 'carbohydrateG'];
  const dailyTotals = { ...plan.dailyTotals };

  for (const key of nutrientKeys) {
    const values = meals.map(meal => meal?.nutrients?.[key]);
    dailyTotals[key] = values.every(Number.isFinite)
      ? values.reduce((sum, value) => sum + value, 0)
      : null;
  }

  return { ...plan, plan: meals, dailyTotals };
}

function normalizedMealName(meal) {
  return String(meal?.name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('vi')
    .trim();
}

function replaceMenuItemsWithSuggestions(plan, selectedMealIds, excludedMeals = [], candidatesBySlot = {}) {
  if (!plan || !Array.isArray(plan.plan) || !selectedMealIds?.length) return null;

  const selectedIds = new Set(selectedMealIds);
  const selectedMeals = plan.plan.filter((meal, index) => selectedIds.has(getMenuItemId(meal, index)));
  if (!selectedMeals.length) return null;

  const nextExcludedMeals = [...excludedMeals, ...selectedMeals];
  const retainedMeals = plan.plan.filter((meal, index) => !selectedIds.has(getMenuItemId(meal, index)));
  const usedIds = new Set(retainedMeals.map((meal, index) => getMenuItemId(meal, index)));
  const usedNames = new Set(retainedMeals.map(normalizedMealName));

  for (const meal of nextExcludedMeals) {
    usedIds.add(getMenuItemId(meal, 0));
    usedNames.add(normalizedMealName(meal));
  }

  const replacements = new Map();
  for (const meal of selectedMeals) {
    const candidates = Array.isArray(candidatesBySlot[meal.slot]) ? candidatesBySlot[meal.slot] : [];
    const candidate = candidates.find((option, index) => {
      const id = getMenuItemId(option, index);
      const name = normalizedMealName(option);
      return option?.slot === meal.slot && id && name && !usedIds.has(id) && !usedNames.has(name);
    });
    if (!candidate) return null;
    const candidateIndex = candidates.indexOf(candidate);
    usedIds.add(getMenuItemId(candidate, candidateIndex));
    usedNames.add(normalizedMealName(candidate));
    replacements.set(meal, candidate);
  }

  const updatedMeals = plan.plan.map((meal, index) => (
    selectedIds.has(getMenuItemId(meal, index)) ? replacements.get(meal) : meal
  ));
  const nutrientKeys = ['energyKcal', 'proteinG', 'fatG', 'fiberG', 'carbohydrateG'];
  const dailyTotals = { ...plan.dailyTotals };
  for (const key of nutrientKeys) {
    const values = updatedMeals.map(meal => meal?.nutrients?.[key]);
    dailyTotals[key] = values.every(Number.isFinite)
      ? values.reduce((sum, value) => sum + value, 0)
      : null;
  }

  return {
    plan: { ...plan, plan: updatedMeals, dailyTotals },
    excludedMeals: nextExcludedMeals,
  };
}

module.exports = {
  CORE_MEAL_SLOTS,
  MAXIMUM_VISIBLE_WEEK_OFFSET,
  dateInWeek,
  getMenuItemId,
  getMealDisplayItems,
  removeMealDisplayItems,
  getMealSignatures,
  getCoreMealSignatures,
  getMealDaysAroundDate,
  getWeekGenerationRequestKey,
  getMaximumVisibleWeekOffset,
  getAdjacentMealSignatures,
  getRecentMealDays,
  getWeekDates,
  getRecentMealSignatures,
  isDateEditable,
  removeMenuItems,
  replaceMenuItemsWithSuggestions,
  toDateKey,
  weekdayIndex,
};
