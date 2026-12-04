import {
  convertAmountBetweenUnits,
  formatGroceryAmount,
  getLowStockPantryItems,
  getPantryCoverageForItem,
  groupShoppingItemsByCategory,
  mergeQuantities,
} from './grocery-model';

describe('grocery-model domain helpers', () => {
  test('formats amounts cleanly and converts metric units', () => {
    expect(formatGroceryAmount(1.5)).toBe('1.5');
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

  test('identifies low-stock pantry items and computes pantry coverage for shopping rows', () => {
    const pantry = [
      { id: 'p-1', foodId: 'vietnam-nin:VEG-1', name: 'Rau muống', amount: 1, unit: 'bunch', source: { id: 'vietnam-nin' } },
      { id: 'p-2', foodId: 'vietnam-nin:RICE-1', name: 'Gạo tẻ', amount: 500, unit: 'g', source: { id: 'vietnam-nin' } },
      { id: 'p-custom', foodId: 'custom:abcd', name: 'Món cũ', amount: 1, unit: 'piece', source: { id: 'USER-ENTERED' } },
    ];
    expect(getLowStockPantryItems(pantry).map(item => item.id)).toEqual(['p-1']);

    const partial = getPantryCoverageForItem({ foodId: 'vietnam-nin:RICE-1', amount: 1, unit: 'kg' }, pantry);
    expect(partial.compatible).toBe(true);
    expect(partial.hasEnoughInPantry).toBe(false);
    expect(partial.remainingNeededAmount).toBe(0.5);
    expect(partial.remainingNeededUnit).toBe('kg');

    const enough = getPantryCoverageForItem({ foodId: 'vietnam-nin:VEG-1', amount: 1, unit: 'bunch' }, pantry);
    expect(enough.hasEnoughInPantry).toBe(true);
    expect(enough.remainingNeededAmount).toBe(0);
  });
});
