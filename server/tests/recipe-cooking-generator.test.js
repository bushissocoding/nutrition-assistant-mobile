const test = require('node:test');
const assert = require('node:assert/strict');
const { generateRecipeCookingDraft } = require('../src/services/recipe-cooking-generator');

test('builds an ingredient-specific method for a soup and estimates a bounded preparation duration', () => {
  const recipe = {
    name: 'Canh rau nhút nấu bò',
    ingredients: [
      { name: 'Rau nhút', amount: 100, unit: 'g' },
      { name: 'Thịt bò', amount: 50, unit: 'g' },
      { name: 'Nước', amount: 300, unit: 'ml', role: 'estimated-cooking-water' },
      { name: 'Muối', amount: 1, unit: 'g' },
    ],
  };

  const result = generateRecipeCookingDraft(recipe);

  assert.match(result.cookingMethod, /Rau nhút/);
  assert.match(result.cookingMethod, /Thịt bò/);
  assert.match(result.cookingMethod, /Nước/);
  assert.match(result.cookingMethod, /Muối/);
  assert.ok(Number.isInteger(result.cookingTimeMinutes));
  assert.ok(result.cookingTimeMinutes >= 10 && result.cookingTimeMinutes <= 90);
  assert.equal(result.cookingTimeMinutes % 5, 0);
});

test('does not add an unlisted animal garnish to a vegetarian recipe method', () => {
  const result = generateRecipeCookingDraft({
    name: 'Xôi đỗ xanh',
    ingredients: [{ name: 'Gạo nếp', amount: 120, unit: 'g' }, { name: 'Đỗ xanh', amount: 30, unit: 'g' }],
  });

  assert.match(result.cookingMethod, /Gạo nếp/);
  assert.match(result.cookingMethod, /Đỗ xanh/);
  assert.doesNotMatch(result.cookingMethod, /hành phi|thịt|mỡ hành/i);
});

test('uses a safe reheat method for canned food', () => {
  const result = generateRecipeCookingDraft({
    name: 'Cá trích hộp sốt cà chua',
    ingredients: [{ name: 'Cá trích hộp sốt cà chua', amount: 100, unit: 'g' }],
  });

  assert.match(result.cookingMethod, /hâm nóng/i);
  assert.match(result.cookingMethod, /Không hâm nóng hộp còn kín/i);
});

test('gives fresh fruit preparation steps without telling the user to cook it', () => {
  const result = generateRecipeCookingDraft({
    name: 'Hồng xiêm (sapochê)',
    ingredients: [{ name: 'Hồng xiêm (sapochê)', amount: 100, unit: 'g' }],
  });

  assert.match(result.cookingMethod, /Rửa sạch/);
  assert.match(result.cookingMethod, /gọt vỏ|bỏ hạt/i);
  assert.doesNotMatch(result.cookingMethod, /nấu|đun sôi|chiên|luộc/i);
});

test('gives xôi dừa concrete reference steps instead of generic cooking instructions', () => {
  const result = generateRecipeCookingDraft({
    name: 'Xôi dừa',
    ingredients: [
      { name: 'Gạo nếp', amount: 120, unit: 'g' },
      { name: 'Cùi dừa', amount: 10, unit: 'g' },
      { name: 'Nước cốt dừa', amount: 2.5, unit: 'g' },
      { name: 'Đường kính', amount: 15, unit: 'g' },
      { name: 'Vừng', amount: 2, unit: 'g' },
      { name: 'Muối', amount: 0.1, unit: 'g' },
    ],
  });

  assert.match(result.cookingMethod, /Gạo nếp/);
  assert.match(result.cookingMethod, /Hấp/);
  assert.match(result.cookingMethod, /Nước cốt dừa/);
  assert.match(result.cookingMethod, /Cùi dừa/);
  assert.match(result.cookingMethod, /Vừng/);
  assert.match(result.cookingMethod, /Bước 1/);
  assert.match(result.cookingMethod, /Bước 2/);
  assert.equal(result.cookingTimeEstimate.confidence, 'low');
});
