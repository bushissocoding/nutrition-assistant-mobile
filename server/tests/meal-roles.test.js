const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyRecipeRoles, classifyMealPolicy } = require('../../shared/domain/meal-roles.cjs');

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

test('keeps prepared dessert portions at the source serving basis instead of scaling them', () => {
  const policy = classifyMealPolicy({
    name: 'Chè thưng',
    nutrition: {
      basis: {
        status: 'estimated',
        amount: 69,
        unit: 'g',
        kind: 'estimated-prepared-mass',
        method: 'recipe-ingredient-mass-with-class-specific-water-v1',
        confidence: 'low',
        environmentScope: 'development-and-test-only',
      },
    },
  });

  assert.equal(policy.portionMode, 'fixed');
  assert.equal(policy.fixedGrams, 69);
  assert.equal(policy.minGrams, 69);
  assert.equal(policy.maxGrams, 69);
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

test('keeps vegetables beginning with cà separate from fish beginning with cá', () => {
  for (const name of ['Cà chua', 'Cà rốt', 'Cà tím']) {
    const roles = classifyRecipeRoles({ name });
    assert.equal(roles.protein, false, `${name} is not fish`);
    assert.equal(roles.vegetable, true, `${name} is a vegetable`);
  }
  assert.equal(classifyRecipeRoles({ name: 'Cá chép nướng' }).protein, true);
  assert.equal(classifyRecipeRoles({ name: 'Kẹo cà phê' }).protein, false);
  assert.equal(classifyRecipeRoles({ name: 'Ớt đỏ xào' }).protein, false);
  assert.equal(classifyRecipeRoles({ name: 'Sushi phô mai' }).soup, false);
  assert.equal(classifyRecipeRoles({ name: 'Gỏi xoài' }).vegetable, true);
  assert.equal(classifyRecipeRoles({ name: 'Súp hải sản' }).protein, true);
});

test('broth ingredients do not turn a side soup into a complete meal', () => {
  const roles = classifyRecipeRoles({ name: 'Canh bầu nấu tôm', ingredients: [
    { name: 'Bầu' }, { name: 'Tôm' }, { name: 'Nước dùng ninh gạo' },
  ] });
  assert.equal(roles.staple, false);
  assert.equal(roles.completeMeal, false);
  assert.equal(roles.vegetable, true);
});

test('savory noodle dishes are not desserts because of an ingredient label', () => {
  const roles = classifyRecipeRoles({ name: 'Phở bò xào', ingredients: [{ name: 'Bánh phở' }, { name: 'Kem' }] });
  assert.equal(roles.completeMeal, true);
  assert.equal(roles.dessert, false);
  assert.equal(roles.snack, false);
});

test('starch and garnish in a stir-fry recipe do not make it a standalone meal', () => {
  const roles = classifyRecipeRoles({ name: 'Mực xào thập cẩm', ingredients: [
    { name: 'Mực' }, { name: 'Ngô' }, { name: 'Cà rốt' },
  ] });
  assert.equal(roles.completeMeal, false);
});

test('does not classify butter as beef and excludes fruit from main meals', () => {
  const friedCorn = classifyRecipeRoles({ name: 'Ngô chiên', ingredients: [{ name: 'Ngô hạt' }, { name: 'Bơ' }] });
  assert.equal(friedCorn.protein, false);
  assert.equal(friedCorn.completeMeal, false);
  const sapodilla = classifyRecipeRoles({ name: 'Hồng xiêm (sapochê)' });
  assert.equal(sapodilla.snack, true);
  assert.equal(sapodilla.completeMeal, false);
  assert.deepEqual(classifyMealPolicy({ name: 'Ngô chiên' }).allowedSlots, ['Bữa phụ']);
  assert.deepEqual(classifyMealPolicy({ name: 'Hồng xiêm' }).allowedSlots, ['Bữa phụ']);
});

test('caps a vegetable side to a kitchen-sized amount and keeps braised meat out of breakfast', () => {
  const vegetable = classifyMealPolicy({ name: 'Rau cải chíp xào nấm', mealRoles: { vegetable: true } });
  assert.equal(vegetable.maxGrams, 200);
  assert.equal(vegetable.minGrams, 50);
  assert.equal(classifyMealPolicy({ name: 'Thịt mông sấn kho củ cải' }).allowedSlots.includes('Bữa sáng'), false);
  assert.deepEqual(classifyMealPolicy({ name: 'Nộm hoa chuối thịt gà' }).allowedSlots, ['Bữa trưa', 'Bữa tối']);
  assert.deepEqual(classifyMealPolicy({ name: 'Gỏi cuốn tôm thịt' }).allowedSlots, ['Bữa trưa', 'Bữa tối']);
});

test('separates dish roles from accent collisions, OCR sides, sweets and fruit', () => {
  const braisedPork = classifyRecipeRoles({ name: 'Thịt mông sấn kho cùi dừa' });
  assert.equal(braisedPork.staple, false);
  const potatoFries = classifyRecipeRoles({ name: 'Khoai tây chiên' });
  assert.equal(potatoFries.staple, false);
  assert.equal(classifyRecipeRoles({ name: 'Rau khoai lang xào tỏi' }).staple, false);
  const mangosteen = classifyRecipeRoles({ name: 'Măng cụt' });
  assert.equal(mangosteen.vegetable, false);
  assert.equal(mangosteen.snack, true);
  assert.equal(classifyRecipeRoles({ name: 'Bánh Chocopie' }).snack, true);
  assert.equal(classifyRecipeRoles({ name: 'Quả kiwi' }).snack, true);
  assert.deepEqual(classifyMealPolicy({ name: 'Cơn hến' }).allowedSlots, []);
  assert.equal(classifyRecipeRoles({ name: 'Đậu đũa luộc' }).vegetable, true);
  assert.equal(classifyRecipeRoles({ name: 'Trạch tẩm bột chiên' }).protein, true);
});

test('plain fried rice remains scalable while restaurant rice stays fixed', () => {
  const rice = { amount: 396, unit: 'g', kind: 'estimated-prepared-mass' };
  assert.equal(classifyMealPolicy({ name: 'Cơm trắng', nutrition: { basis: rice } }).portionMode, 'scalable');
  assert.equal(classifyMealPolicy({ name: 'Cơm rang thập cẩm', nutrition: { basis: rice } }).portionMode, 'fixed');
  assert.equal(classifyMealPolicy({ name: 'Cơm sườn', nutrition: { basis: { ...rice, amount: 415 } } }).portionMode, 'fixed');
});

test('fixes a source-listed bánh bột lọc plate to its complete serving mass', () => {
  const policy = classifyMealPolicy({
    name: 'Bánh bột lọc',
    nutrition: { basis: { amount: 116, unit: 'g', kind: 'estimated-prepared-mass' } },
  });
  assert.equal(policy.portionMode, 'fixed');
  assert.equal(policy.fixedGrams, 116);
  assert.equal(policy.minGrams, 116);
  assert.equal(policy.maxGrams, 116);
});

test('recognizes protein in common breakfast toppings without treating vegetarian sausage as animal protein', () => {
  assert.equal(classifyRecipeRoles({ name: 'Xôi ngô' }).protein, false);
  assert.equal(classifyRecipeRoles({ name: 'Xôi lạp xưởng' }).protein, true);
  assert.equal(classifyRecipeRoles({ name: 'Bánh mì pa tê' }).protein, true);
  assert.equal(classifyRecipeRoles({ name: 'Bún chả' }).protein, true);
  assert.equal(classifyRecipeRoles({ name: 'Bánh mỳ kẹp chả' }).protein, true);
  assert.equal(classifyRecipeRoles({ name: 'Bánh mì chả chay' }).protein, false);
});

test('keeps plain sticky rice and rice balls out of standalone evening meals', () => {
  const riceBall = classifyRecipeRoles({ name: 'Cơm nắm' });
  assert.equal(riceBall.staple, true);
  assert.equal(riceBall.completeMeal, false);
  assert.equal(classifyMealPolicy({ name: 'Cơm nắm' }).portionMode, 'fixed');
  assert.deepEqual(classifyMealPolicy({ name: 'Cơm nắm' }).allowedSlots, ['Bữa trưa']);

  const stickyRice = classifyMealPolicy({ name: 'Xôi sắn' });
  assert.equal(classifyRecipeRoles({ name: 'Xôi sắn' }).completeMeal, true);
  assert.deepEqual(stickyRice.allowedSlots, ['Bữa sáng', 'Bữa trưa']);
  assert.equal(classifyRecipeRoles({ name: 'Bún bò Nam Bộ' }).noodleBased, true);
  assert.equal(classifyRecipeRoles({ name: 'Bánh đa trộn' }).noodleBased, true);
  assert.equal(classifyRecipeRoles({ name: 'Cơm hến' }).noodleBased, false);
  assert.deepEqual(classifyMealPolicy({ name: 'Cơm rang thập cẩm' }).allowedSlots, ['Bữa trưa', 'Bữa tối']);
});
