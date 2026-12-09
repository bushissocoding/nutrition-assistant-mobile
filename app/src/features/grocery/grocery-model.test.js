import {
  convertAmountBetweenUnits,
  extractSelfCookedIngredients,
  formatGroceryAmount,
  groupShoppingItemsByCategory,
  listDateKeysInRange,
  mergeQuantities,
} from './grocery-model';

describe('grocery-model domain helpers', () => {
  test('formats amounts rounded like meal-plan and converts metric units', () => {
    expect(formatGroceryAmount(1.5)).toBe('2');
    expect(formatGroceryAmount(13.152)).toBe('13');
    expect(formatGroceryAmount(0.175)).toBe('dưới 1');
    expect(formatGroceryAmount(2.0)).toBe('2');
    expect(convertAmountBetweenUnits('1500', 'g', 'kg')).toBe('1.5');
    expect(convertAmountBetweenUnits('1.2', 'l', 'ml')).toBe('1200');
    expect(convertAmountBetweenUnits('2', 'bunch', 'g')).toBeNull();
  });

  test('merges compatible quantities and flags incompatible units', () => {
    expect(mergeQuantities(500, 'g', 1, 'kg')).toEqual({ compatible: true, amount: 1.5, unit: 'kg' });
    expect(mergeQuantities(250, 'ml', 1, 'l')).toEqual({ compatible: true, amount: 1.25, unit: 'l' });
    expect(mergeQuantities(1, 'bunch', 300, 'g')).toEqual({ compatible: false, amount: 300, unit: 'g' });
  });

  test('groups shopping items in natural market category order', () => {
    const sections = groupShoppingItemsByCategory([
      { id: '1', name: 'Thịt lợn nạc' },
      { id: '2', name: 'Rau muống' },
      { id: '3', name: 'Sữa tươi' },
    ]);
    expect(sections.map(section => section.key)).toEqual(['leafy_vegetable', 'meat_seafood', 'liquid_drink']);
    expect(sections[0].data[0].name).toBe('Rau muống');
  });

  test('extracts and sums ingredients only for self-cooked meals within the selected date range', () => {
    expect(listDateKeysInRange('2026-12-09', '2026-12-10')).toEqual(['2026-12-09', '2026-12-10']);
    const weeklyMenus = {
      '2026-12-09': {
        plan: [
          {
            id: 'm1',
            slot: 'Bữa sáng',
            name: 'Trứng',
            portions: [{ foodId: 'vietnam-nin:EGG-1', food: 'Trứng gà', grams: 100 }],
          },
          {
            id: 'm2',
            slot: 'Bữa trưa',
            name: 'Cơm cá',
            portions: [
              {
                foodId: 'vietnam-nin:FISH-1',
                food: 'Cá kho',
                grams: 200,
                recipeIngredients: [
                  { foodId: 'ingredient:fish', name: 'Cá', shoppingAmount: 200, shoppingUnit: 'g', groceryEligible: true, stockPolicy: 'tracked' },
                  { foodId: 'ingredient:salt', name: 'Muối', shoppingAmount: 5, shoppingUnit: 'g', groceryEligible: false, stockPolicy: 'assumed-household-staple' },
                ],
              },
            ],
          },
        ],
      },
      '2026-12-10': {
        plan: [
          {
            id: 'm3',
            slot: 'Bữa sáng',
            name: 'Trứng',
            portions: [{ foodId: 'vietnam-nin:EGG-1', food: 'Trứng gà', grams: 50 }],
          },
        ],
      },
    };
    const homeCookedMeals = {
      '2026-12-09': { 'Bữa sáng': true, 'Bữa trưa': false },
      '2026-12-10': { 'Bữa sáng': true },
    };
    const result = extractSelfCookedIngredients({
      weeklyMenus,
      homeCookedMeals,
      startDate: '2026-12-09',
      endDate: '2026-12-10',
    });
    expect(result.cookedMealCount).toBe(2);
    expect(result.items).toEqual([{ foodId: 'vietnam-nin:EGG-1', amount: 150, unit: 'g' }]);
  });
});
