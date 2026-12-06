const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyRecipeRoles } = require('../../shared/domain/meal-roles.cjs');

test('classifies a complete rice meal from its ingredients rather than the dish name alone', () => {
  const result = classifyRecipeRoles({
    name: 'Xôi thịt',
    ingredients: [
      { name: 'Xôi trắng', amount: 243, unit: 'g' },
      { name: 'Thịt ba chỉ', amount: 93, unit: 'g' },
      { name: 'Cà rốt', amount: 27, unit: 'g' },
      { name: 'Đu đủ', amount: 77, unit: 'g' },
    ],
  });

  assert.equal(result.staple, true);
  assert.equal(result.protein, true);
  assert.equal(result.vegetable, true);
  assert.equal(result.completeMeal, true);
  assert.equal(result.dessert, false);
});

test('recognizes a greens soup as a vegetable or soup accompaniment but not a full meal', () => {
  const result = classifyRecipeRoles({
    name: 'Canh rau nhút nấu bò',
    ingredients: [
      { name: 'Rau nhút', amount: 100, unit: 'g' },
      { name: 'Thịt bò', amount: 50, unit: 'g' },
      { name: 'Nước', amount: 300, unit: 'ml', role: 'estimated-cooking-water' },
    ],
  });

  assert.equal(result.protein, true);
  assert.equal(result.vegetable, true);
  assert.equal(result.soup, true);
  assert.equal(result.completeMeal, false);
});

test('routes chè to an optional snack role and does not treat it as a main meal', () => {
  const result = classifyRecipeRoles({
    name: 'Chè đỗ xanh',
    ingredients: [{ name: 'Đỗ xanh', amount: 40, unit: 'g' }, { name: 'Đường', amount: 10, unit: 'g' }],
  });

  assert.equal(result.dessert, true);
  assert.equal(result.snack, true);
  assert.equal(result.completeMeal, false);
});

test('does not mistake “thập cẩm” for the fruit “cam” or a snack', () => {
  const result = classifyRecipeRoles({
    name: 'Cơm rang thập cẩm',
    ingredients: [{ name: 'Cơm', amount: 120, unit: 'g' }, { name: 'Trứng', amount: 35, unit: 'g' }],
  });

  assert.equal(result.staple, true);
  assert.equal(result.protein, true);
  assert.equal(result.snack, false);
});
