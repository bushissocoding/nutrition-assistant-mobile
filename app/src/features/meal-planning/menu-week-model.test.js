import {
  dateInWeek,
  getMenuItemId,
  getWeekDates,
  getMaximumVisibleWeekOffset,
  getRecentMealDays,
  getMealDaysAroundDate,
  getRecentMealSignatures,
  isDateEditable,
  removeMenuItems,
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

  test('keeps the selected weekday when switching between week modes', () => {
    expect(toDateKey(dateInWeek(reference, 'next', weekdayIndex(reference)))).toBe('2026-12-09');
    expect(toDateKey(dateInWeek(reference, 'current', weekdayIndex(reference)))).toBe('2026-12-02');
  });

  test('makes a week selectable 24 days before its Monday start', () => {
    const firstVisibleDay = new Date(2026, 10, 13);
    const latestVisibleOffset = getMaximumVisibleWeekOffset(firstVisibleDay);

    expect(latestVisibleOffset).toBe(4);
    expect(toDateKey(getWeekDates(firstVisibleDay, latestVisibleOffset)[0])).toBe('2026-12-07');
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
