import {
  dateInWeek,
  getMenuItemId,
  getWeekDates,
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
