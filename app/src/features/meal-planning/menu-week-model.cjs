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

function getWeekDates(referenceDate, mode = 'current') {
  const date = asLocalDate(referenceDate);
  const monday = new Date(date);
  monday.setDate(date.getDate() - weekdayIndex(date) + (mode === 'next' ? 7 : 0));
  return Array.from({ length: 7 }, (_value, index) => {
    const day = new Date(monday);
    day.setDate(monday.getDate() + index);
    return day;
  });
}

function dateInWeek(referenceDate, mode, dayIndex) {
  if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex > 6) {
    throw new RangeError('Weekday index must be between 0 and 6.');
  }
  return getWeekDates(referenceDate, mode)[dayIndex];
}

function isDateEditable(mode, date, today = new Date()) {
  if (mode === 'next') return true;
  if (mode !== 'current') return false;
  return toDateKey(date) >= toDateKey(today);
}

function getMenuItemId(meal, index) {
  return String(meal?.id || `${meal?.slot || 'meal'}:${meal?.name || 'Món ăn'}:${index}`);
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
  dateInWeek,
  getMenuItemId,
  getWeekDates,
  isDateEditable,
  removeMenuItems,
  replaceMenuItemsWithSuggestions,
  toDateKey,
  weekdayIndex,
};
