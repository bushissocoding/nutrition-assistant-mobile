import {
  dateInWeek,
  getMealDisplayItems,
  getMenuItemId,
  getMealSignatures,
  getWeekDates,
  getMaximumVisibleWeekOffset,
  getRecentMealDays,
  getMealDaysAroundDate,
  getWeekGenerationRequestKey,
  getRecentMealSignatures,
  isDateEditable,
  removeMenuItems,
  removeMealDisplayItems,
  replaceMenuItemsWithSuggestions,
  toDateKey,
  weekdayIndex,
} from './menu-week-model.cjs';

describe('menu week model', () => {
  const reference = new Date(2026, 11, 2);
  const today = new Date(2026, 11, 2);

  test('builds Monday to Sunday for the current and following week', () => {
    expect(getWeekDates(reference, 'current').map(toDateKey)).toEqual([
      '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06',
    ]);
    expect(getWeekDates(reference, 'next').map(toDateKey)).toEqual([
      '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13',
    ]);
  });

  test('uses stable idempotency keys that change when weekly inputs change', () => {
    const payload = { weekStart: '2026-12-07', includeSnack: false, budgetVnd: 400000 };
    const key = getWeekGenerationRequestKey('meal-planner-milp-v4', payload);

    expect(getWeekGenerationRequestKey('meal-planner-milp-v4', payload)).toBe(key);
    expect(getWeekGenerationRequestKey('meal-planner-milp-v4', { ...payload, includeSnack: true })).not.toBe(key);
    expect(getWeekGenerationRequestKey('meal-planner-milp-v4', { ...payload, budgetVnd: 450000 })).not.toBe(key);
    expect(key.length).toBeLessThan(128);
  });

  test('keeps the selected weekday when switching between week modes', () => {
    expect(toDateKey(dateInWeek(reference, 'next', weekdayIndex(reference)))).toBe('2026-12-09');
    expect(toDateKey(dateInWeek(reference, 'current', weekdayIndex(reference)))).toBe('2026-12-02');
  });

  test('limits visible navigation to the current week and the next week', () => {
    expect(getMaximumVisibleWeekOffset(new Date(2026, 10, 13))).toBe(1);
    expect(getMaximumVisibleWeekOffset(new Date(2026, 11, 6))).toBe(1);
    expect(toDateKey(getWeekDates(reference, getMaximumVisibleWeekOffset(reference))[0])).toBe('2026-12-07');
  });

  test('collects recipe signatures only from the two preceding calendar days', () => {
    const menus = {
      '2026-11-29': { plan: [{ slot: 'Bữa tối', portions: [{ foodId: 'old-food' }] }] },
      '2026-11-30': { plan: [{ slot: 'Bữa sáng', portions: [{ foodId: 'rice' }, { foodId: 'egg' }] }] },
      '2026-12-01': { plan: [{ slot: 'Bữa trưa', portions: [{ foodId: 'fish' }] }] },
      '2026-12-02': { plan: [{ slot: 'Bữa tối', portions: [{ foodId: 'today-food' }] }] },
    };

    expect(getRecentMealSignatures(menus, '2026-12-02')).toEqual([
      { slot: 'Bữa sáng', foodIds: ['egg', 'rice'] },
      { slot: 'Bữa trưa', foodIds: ['fish'] },
    ]);
    expect(getRecentMealSignatures(menus, '2026-12-03')).toEqual([
      { slot: 'Bữa trưa', foodIds: ['fish'] },
      { slot: 'Bữa tối', foodIds: ['today-food'] },
    ]);
    expect(getRecentMealDays(menus, '2026-12-07')).toEqual([
      { date: '2026-12-05', meals: [] },
      { date: '2026-12-06', meals: [] },
    ]);
  });

  test('collects both prior and following day menus for edits without including the selected day', () => {
    const menus = {};
    for (let offset = -13; offset <= 13; offset += 1) {
      if (!offset) continue;
      const date = new Date(2026, 11, 2 + offset);
      menus[toDateKey(date)] = { plan: [{ slot: 'Bữa sáng', portions: [{ foodId: `food-${offset}` }] }] };
    }

    const days = getMealDaysAroundDate(menus, '2026-12-02');
    expect(days).toHaveLength(26);
    expect(days[0].date).toBe('2026-11-19');
    expect(days[12].date).toBe('2026-12-01');
    expect(days[13].date).toBe('2026-12-03');
    expect(days[25].date).toBe('2026-12-15');
    expect(days.some(day => day.date === '2026-12-02')).toBe(false);
  });

  test('locks past days only in the current week', () => {
    expect(isDateEditable('current', new Date(2026, 11, 1), today)).toBe(false);
    expect(isDateEditable('current', today, today)).toBe(true);
    expect(isDateEditable('current', new Date(2026, 11, 3), today)).toBe(true);
    expect(isDateEditable('next', new Date(2026, 11, 8), today)).toBe(true);
  });

  test('removes only checked meals and preserves plan metadata', () => {
    const plan = {
      status: 'feasible',
      metadata: { catalogVersion: 'catalog-1' },
      dailyTotals: { energyKcal: 430, proteinG: 12, carbohydrateG: 70, fatG: 9, fiberG: 5 },
      plan: [
        { id: 'breakfast', slot: 'Bữa sáng', name: 'Trứng và bánh mì', nutrients: { energyKcal: 130, proteinG: 2, carbohydrateG: 25, fatG: 1, fiberG: 2 } },
        { id: 'lunch', slot: 'Bữa trưa', name: 'Tô salad', nutrients: { energyKcal: 300, proteinG: 10, carbohydrateG: 45, fatG: 8, fiberG: 3 } },
      ],
    };

    const updated = removeMenuItems(plan, ['breakfast']);
    expect(updated.plan).toEqual([plan.plan[1]]);
    expect(updated.metadata).toEqual(plan.metadata);
    expect(updated.dailyTotals).toEqual({ energyKcal: 300, proteinG: 10, carbohydrateG: 45, fatG: 8, fiberG: 3 });
    expect(getMenuItemId({ slot: 'Bữa tối', name: 'Canh bí' }, 2)).toBe('Bữa tối:Canh bí:2');
  });

  test('splits multi-dish meal slots into independently addressable display cards', () => {
    const items = getMealDisplayItems([
      {
        id: 'milp-1',
        slot: 'Bữa sáng',
        name: 'Bánh mì · Trứng',
        portions: [
          { foodId: 'bread', food: 'Bánh mì', grams: 80, nutrients: { energyKcal: 210 } },
          { foodId: 'egg', food: 'Trứng', grams: 50, nutrients: { energyKcal: 70 } },
        ],
        nutrients: { energyKcal: 280 },
      },
    ]);

    expect(items.map(item => item.meal.name)).toEqual(['Bánh mì', 'Trứng']);
    expect(items.map(item => item.meal.slot)).toEqual(['Bữa sáng', 'Bữa sáng']);
    expect(items.map(item => item.meal.nutrients.energyKcal)).toEqual([210, 70]);
    expect(new Set(items.map(item => item.id)).size).toBe(2);
    expect(items.every(item => item.meal.portions.length === 1)).toBe(true);
  });

  test('removes one displayed dish while retaining the other dishes and their summed nutrients, time, and reference price', () => {
    const meals = [{
      id: 'milp-1',
      slot: 'Bữa sáng',
      name: 'Bánh mì · Trứng',
      preparationTimeMinutes: 20,
      referencePriceSummary: { lowVnd: 16000, midpointVnd: 20000, highVnd: 24000, unit: 'VND', budgetEligible: true },
      portions: [
        {
          foodId: 'bread',
          food: 'Bánh mì',
          grams: 80,
          preparationTimeMinutes: 20,
          referencePriceSummary: { lowVnd: 10000, midpointVnd: 12000, highVnd: 14000, unit: 'VND', budgetEligible: true },
          nutrients: { energyKcal: 210, proteinG: 8, carbohydrateG: 42, fatG: 3, fiberG: 4, sodiumMg: 100 },
        },
        {
          foodId: 'egg',
          food: 'Trứng',
          grams: 50,
          preparationTimeMinutes: 10,
          referencePriceSummary: { lowVnd: 6000, midpointVnd: 8000, highVnd: 10000, unit: 'VND', budgetEligible: true },
          nutrients: { energyKcal: 70, proteinG: 6, carbohydrateG: 1, fatG: 5, fiberG: 0, sodiumMg: 60 },
        },
      ],
      nutrients: { energyKcal: 280 },
    }];
    const items = getMealDisplayItems(meals);
    const retained = removeMealDisplayItems(meals, [items[0].id]);

    expect(retained).toHaveLength(1);
    expect(retained[0].name).toBe('Trứng');
    expect(retained[0].portions.map(portion => portion.foodId)).toEqual(['egg']);
    expect(retained[0].nutrients).toEqual({ energyKcal: 70, proteinG: 6, carbohydrateG: 1, fatG: 5, fiberG: 0, sodiumMg: 60 });
    expect(retained[0].preparationTimeMinutes).toBe(10);
    expect(retained[0].referencePriceSummary).toEqual({ lowVnd: 6000, midpointVnd: 8000, highVnd: 10000, unit: 'VND', budgetEligible: true });
  });

  test('normalizes legacy morning and afternoon snack signatures to one snack slot', () => {
    expect(getMealSignatures({ plan: [
      { slot: 'Bữa phụ sáng', portions: [{ foodId: 'fruit' }] },
      { slot: 'Bữa phụ chiều', portions: [{ foodId: 'yogurt' }] },
    ] })).toEqual([
      { slot: 'Bữa phụ', foodIds: ['fruit'] },
      { slot: 'Bữa phụ', foodIds: ['yogurt'] },
    ]);
  });

  test('replaces checked meals with unused candidates in the same slot and recomputes totals', () => {
    const plan = {
      metadata: { catalogVersion: 'catalog-1' },
      dailyTotals: { energyKcal: 430, proteinG: 12, carbohydrateG: 70, fatG: 9, fiberG: 5 },
      plan: [
        { id: 'breakfast', slot: 'Bữa sáng', name: 'Trứng và bánh mì', nutrients: { energyKcal: 130, proteinG: 2, carbohydrateG: 25, fatG: 1, fiberG: 2 } },
        { id: 'lunch', slot: 'Bữa trưa', name: 'Tô salad', nutrients: { energyKcal: 300, proteinG: 10, carbohydrateG: 45, fatG: 8, fiberG: 3 } },
      ],
    };
    const candidatesBySlot = {
      'Bữa sáng': [
        { id: 'breakfast', slot: 'Bữa sáng', name: 'Trứng và bánh mì' },
        { id: 'oatmeal', slot: 'Bữa sáng', name: 'Yến mạch chuối', nutrients: { energyKcal: 250, proteinG: 7, carbohydrateG: 45, fatG: 5, fiberG: 6 } },
      ],
    };

    const result = replaceMenuItemsWithSuggestions(plan, ['breakfast'], [], candidatesBySlot);

    expect(result.plan.plan.map(meal => meal.name)).toEqual(['Yến mạch chuối', 'Tô salad']);
    expect(result.excludedMeals).toEqual([plan.plan[0]]);
    expect(result.plan.metadata).toEqual(plan.metadata);
    expect(result.plan.dailyTotals).toEqual({ energyKcal: 550, proteinG: 17, carbohydrateG: 90, fatG: 13, fiberG: 9 });
  });

  test('does not reuse previously deleted meals or partially change a plan without a suitable candidate', () => {
    const plan = { plan: [{ id: 'oatmeal', slot: 'Bữa sáng', name: 'Yến mạch chuối' }] };
    const excludedMeals = [{ id: 'breakfast', slot: 'Bữa sáng', name: 'Trứng và bánh mì' }];
    const candidatesBySlot = {
      'Bữa sáng': [
        { id: 'breakfast', slot: 'Bữa sáng', name: 'Trứng và bánh mì' },
        { id: 'oatmeal', slot: 'Bữa sáng', name: 'Yến mạch chuối' },
      ],
    };

    expect(replaceMenuItemsWithSuggestions(plan, ['oatmeal'], excludedMeals, candidatesBySlot)).toBeNull();
    expect(plan.plan).toEqual([{ id: 'oatmeal', slot: 'Bữa sáng', name: 'Yến mạch chuối' }]);
  });
});
