import {
  convertAmountBetweenUnits,
  formatGroceryAmount,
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
});
