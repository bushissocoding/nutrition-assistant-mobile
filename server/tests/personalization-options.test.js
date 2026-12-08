const test = require('node:test');
const assert = require('node:assert/strict');
const { ALLERGEN_ALIASES } = require('../src/services/allergen-evidence');
const {
  ALLERGEN_TO_AVOIDED_INGREDIENT,
  AVOIDED_INGREDIENTS,
  AVOIDED_INGREDIENT_SET,
  containsKeyword,
  evaluateMealPersonalization,
  normalizeVietnameseText,
} = require('../../shared/domain/personalization.cjs');
const { assessFoodAllergens, canonicalizeAllergen } = require('../src/services/allergen-evidence');
const { loadDatabaseBrowser } = require('../src/services/database-browser');
const { classifyMealPolicy } = require('../../shared/domain/meal-roles.cjs');
const recipeRecords = require('../../database/data/recipe/food_recipes.json').records;
const { buildFixture, findSpecificNutAllergens } = require('../scripts/build-synthetic-allergen-fixture');

test('every allergy category has a matching food-avoidance preference category', () => {
  for (const allergen of Object.keys(ALLERGEN_ALIASES)) {
    const preferenceId = ALLERGEN_TO_AVOIDED_INGREDIENT[allergen];
    assert.ok(preferenceId, `Missing avoidance category for ${allergen}`);
    assert.ok(AVOIDED_INGREDIENT_SET.has(preferenceId), `Unknown avoidance category ${preferenceId}`);
  }
});

test('the seafood preference covers fish, crustaceans, and molluscs in recipe ingredients', () => {
  for (const ingredient of ['Cá thu', 'Tôm', 'Mực']) {
    const result = evaluateMealPersonalization({ name: 'Món ăn', portions: [{ food: 'Món ăn', aliases: [ingredient] }] }, { avoidedIngredients: ['seafood'] });
    assert.deepEqual(result.violatedIngredients, ['seafood']);
  }
});

test('freshwater clams are animal protein, violate vegetarian and vegan filters, and carry mollusc allergy evidence', () => {
  const recipe = recipeRecords.find(item => item.name === 'Canh trai nấu chua');
  assert.ok(recipe);
  const meal = { name: recipe.name, recipeIngredients: recipe.ingredients };

  assert.deepEqual(evaluateMealPersonalization(meal, { specialDiets: ['vegan'] }).violatedDiets, ['vegan']);
  assert.deepEqual(evaluateMealPersonalization(meal, { specialDiets: ['vegetarian'] }).violatedDiets, ['vegetarian']);

  const recordId = `${recipe.nutritionFoodCode}-${recipe.nutritionSourceRow}`;
  const evidence = buildFixture().records[recordId];
  assert.ok(evidence.contains.includes('molluscs'));
  assert.ok(evidence.contains.includes('seafood'));

  const snapshot = loadDatabaseBrowser().createMealPlanningContext();
  const food = snapshot.foods.find(item => item.id === `vietnam-nin:${recordId}`);
  assert.ok(food);
  assert.equal(food.mealRoles.protein, true);
  assert.equal(assessFoodAllergens(food, ['molluscs'], snapshot.catalog), 'blocked');
});

test('personalization checks nested recipe ingredients when the dish name omits them', () => {
  const result = evaluateMealPersonalization({
    name: 'Bún riêu',
    portions: [{ food: 'Bún riêu', recipeIngredients: [{ name: 'Cá thu' }, { name: 'Cà chua' }] }],
  }, { avoidedIngredients: ['fish'] });
  assert.deepEqual(result.violatedIngredients, ['fish']);
});

test('NIN-listed Xôi chả is incompatible with vegan, vegetarian and pork allergy constraints', () => {
  const recipe = recipeRecords.find(item => item.name === 'Xôi chả');
  assert.ok(recipe, 'NIN Xôi chả recipe metadata exists');
  const meal = { name: recipe.name, recipeIngredients: recipe.ingredients };

  assert.deepEqual(evaluateMealPersonalization(meal, { specialDiets: ['vegan'] }).violatedDiets, ['vegan']);
  assert.deepEqual(evaluateMealPersonalization(meal, { specialDiets: ['vegetarian'] }).violatedDiets, ['vegetarian']);
  assert.deepEqual(evaluateMealPersonalization(meal, { avoidedIngredients: ['pork'] }).violatedIngredients, ['pork']);
  assert.ok(buildFixture().records['VPF-000349-84'].contains.includes('pork'));

  const snapshot = loadDatabaseBrowser().createMealPlanningContext();
  const food = snapshot.foods.find(item => item.name === 'Xôi chả');
  assert.ok(food);
  assert.equal(assessFoodAllergens(food, ['pork'], snapshot.catalog), 'blocked');
});

test('NIN-listed Xôi lạp xưởng is incompatible with vegetarian and pork-allergy constraints', () => {
  const recipe = recipeRecords.find(item => item.name === 'Xôi lạp xưởng');
  assert.ok(recipe, 'NIN Xôi lạp xưởng recipe metadata exists');
  const meal = { name: recipe.name, recipeIngredients: recipe.ingredients };

  assert.deepEqual(evaluateMealPersonalization(meal, { specialDiets: ['vegan'] }).violatedDiets, ['vegan']);
  assert.deepEqual(evaluateMealPersonalization(meal, { specialDiets: ['vegetarian'] }).violatedDiets, ['vegetarian']);
  assert.deepEqual(evaluateMealPersonalization(meal, { avoidedIngredients: ['pork'] }).violatedIngredients, ['pork']);
  assert.ok(buildFixture().records['VPF-000357-76'].contains.includes('pork'));

  const snapshot = loadDatabaseBrowser().createMealPlanningContext();
  const food = snapshot.foods.find(item => item.name === 'Xôi lạp xưởng');
  assert.ok(food);
  assert.equal(assessFoodAllergens(food, ['pork'], snapshot.catalog), 'blocked');
});

test('vegetarian options reject hidden meat in named dishes and classify it for hard allergy filters', () => {
  const hiddenMeatDishNames = [
    'Chim câu nướng', 'Bánh mỳ kẹp chả', 'Bánh mỳ sốt vang', 'Phở xào tim cật', 'Bún giả cầy', 'Bún chả', 'Bún dọc mùng mọc', 'Hủ tiếu nước', 'Mỳ Quảng', 'Mỳ vằn thắn, sủi cảo',
    'Mỳ xào thập cẩm', 'Bánh đa trộn', 'Bánh đa cuốn thập cẩm', 'Cơm rang thập cẩm',
  ];
  for (const name of hiddenMeatDishNames) {
    assert.deepEqual(evaluateMealPersonalization({ name }, { specialDiets: ['vegan'] }).violatedDiets, ['vegan'], name);
    assert.deepEqual(evaluateMealPersonalization({ name }, { specialDiets: ['vegetarian'] }).violatedDiets, ['vegetarian'], name);
  }

  const fixture = buildFixture();
  for (const name of ['Bánh mỳ kẹp chả', 'Phở xào tim cật', 'Bún giả cầy', 'Bún chả', 'Bún dọc mùng mọc', 'Hủ tiếu nước', 'Mỳ Quảng', 'Mỳ vằn thắn, sủi cảo', 'Mỳ xào thập cẩm', 'Bánh đa trộn', 'Bánh đa cuốn thập cẩm', 'Cơm rang thập cẩm']) {
    const recipe = recipeRecords.find(item => item.name === name);
    if (!recipe) continue;
    const recordId = `${recipe.nutritionFoodCode}-${recipe.nutritionSourceRow}`;
    assert.ok(fixture.records[recordId].contains.includes('pork'), `${name} needs a conservative pork exclusion`);
  }
  assert.ok(fixture.records['VPF-000306-127'].contains.includes('pork'));
  assert.ok(fixture.records['VPF-000312-121'].contains.includes('beef'));
  const snapshot = loadDatabaseBrowser().createMealPlanningContext();
  assert.equal(snapshot.foods.some(item => ['VPF-000306', 'VPF-000312'].includes(item.source.sourceCode)), false,
    'self-referential 50 g drafts are excluded from meal planning');
});

test('NIN Mỳ xào thập cẩm transcription includes pork organs and its source mass stays fixed', () => {
  const recipe = recipeRecords.find(item => item.name === 'Mỳ xào thập cẩm');
  assert.ok(recipe);
  assert.equal(recipe.ingredientReviewStatus, 'source-document-transcribed-demo-estimate');
  assert.ok(recipe.ingredients.some(item => item.name === 'Tim lợn' && item.amount === 30));
  assert.ok(recipe.ingredients.some(item => item.name === 'Bầu dục lợn' && item.amount === 30));
  assert.equal(recipe.massAccounting.estimatedPreparedMassGrams, 273);
  assert.ok(buildFixture().records['VPF-000268-165'].contains.includes('pork'));

  const snapshot = loadDatabaseBrowser().createMealPlanningContext();
  const food = snapshot.foods.find(item => item.name === recipe.name);
  assert.ok(food);
  assert.equal(classifyMealPolicy(food).portionMode, 'fixed');
  assert.equal(classifyMealPolicy(food).fixedGrams, 273);
});

test('NIN Hủ tiếu nước transcription carries pork, shrimp and egg allergy evidence', () => {
  const recipe = recipeRecords.find(item => item.name === 'Hủ tiếu nước');
  assert.ok(recipe);
  assert.equal(recipe.ingredientReviewStatus, 'source-document-transcribed-demo-estimate');
  for (const [name, amount] of [
    ['Hành lá', 4], ['Bột canh', 2], ['Gan heo', 20], ['Trứng cút', 7], ['Tôm biển', 18],
    ['Hủ tiếu', 100], ['Thịt lợn nạc', 108], ['Tiết lợn', 20], ['Tim lợn', 5],
  ]) assert.ok(recipe.ingredients.some(item => item.name === name && item.amount === amount), `${name}: ${amount}g`);
  assert.equal(recipe.massAccounting.estimatedPreparedMassGrams, 634);
  const record = buildFixture().records['VPF-000255-178'];
  assert.ok(record.contains.includes('pork'));
  assert.ok(record.contains.includes('shrimp'));
  assert.ok(record.contains.includes('eggs'));
});

test('NIN noodle transcriptions keep their meat and allergen evidence', () => {
  const miQuang = recipeRecords.find(item => item.name === 'Mỳ Quảng');
  const miVanThan = recipeRecords.find(item => item.name === 'Mỳ vằn thắn, sủi cảo');
  assert.ok(miQuang);
  assert.ok(miVanThan);
  for (const [recipe, expected] of [
    [miQuang, [['Mỳ quảng', 190], ['Trứng gà', 23], ['Thịt lợn nạc', 22], ['Sườn lợn bỏ xương', 10], ['Tôm biển', 5], ['Lạc hạt', 5]]],
    [miVanThan, [['Bột mỳ', 36], ['Mỳ trứng', 32], ['Gan lợn', 9], ['Trứng vịt', 15], ['Thịt lợn nạc', 47], ['Tôm biển', 15], ['Bì lợn', 7]]],
  ]) {
    assert.equal(recipe.ingredientReviewStatus, 'source-document-transcribed-demo-estimate');
    for (const [name, amount] of expected) assert.ok(recipe.ingredients.some(item => item.name === name && item.amount === amount), `${recipe.name}: ${name}`);
  }
  const records = buildFixture().records;
  for (const recordId of ['VPF-000261-172', 'VPF-000266-167']) {
    assert.ok(records[recordId].contains.includes('pork'), `${recordId} pork`);
    assert.ok(records[recordId].contains.includes('shrimp'), `${recordId} shrimp`);
    assert.ok(records[recordId].contains.includes('eggs'), `${recordId} eggs`);
  }
  assert.ok(records['VPF-000261-172'].contains.includes('peanuts'));
});

test('generated 50 g bread stubs stay out of plans when a complete serving recipe is missing', () => {
  const snapshot = loadDatabaseBrowser().createMealPlanningContext();
  for (const code of ['VPF-000305', 'VPF-000306', 'VPF-000309', 'VPF-000310', 'VPF-000312']) {
    assert.equal(snapshot.foods.some(item => item.source.sourceCode === code), false, `${code} has no complete serving recipe`);
  }
  assert.equal(snapshot.foods.some(item => item.name === 'Bánh mỳ sốt vang'), false,
    'the OCR-only duplicate lacks the required nutrient basis for planning');
});

test('eel is excluded from plant-based diets and covered by the fish allergy filter', () => {
  const recipe = recipeRecords.find(item => item.name === 'Miến lươn xào');
  assert.ok(recipe, 'Miến lươn xào recipe metadata exists');
  const meal = { name: recipe.name, recipeIngredients: recipe.ingredients };
  assert.deepEqual(evaluateMealPersonalization(meal, { specialDiets: ['vegan'] }).violatedDiets, ['vegan']);
  assert.deepEqual(evaluateMealPersonalization(meal, { specialDiets: ['vegetarian'] }).violatedDiets, ['vegetarian']);
  assert.deepEqual(evaluateMealPersonalization(meal, { avoidedIngredients: ['fish'] }).violatedIngredients, ['fish']);

  const recordId = `${recipe.nutritionFoodCode}-${recipe.nutritionSourceRow}`;
  assert.ok(buildFixture().records[recordId].contains.includes('fish'));
  const snapshot = loadDatabaseBrowser().createMealPlanningContext();
  const food = snapshot.foods.find(item => item.name === recipe.name);
  assert.ok(food);
  assert.equal(assessFoodAllergens(food, ['fish'], snapshot.catalog), 'blocked');
});

test('NIN-listed Xôi bánh khúc carries pork in its transcribed ingredients', () => {
  const recipe = recipeRecords.find(item => item.name === 'Xôi bánh khúc');
  assert.ok(recipe, 'NIN Xôi bánh khúc recipe metadata exists');
  assert.ok(recipe.ingredients.some(item => item.name === 'Thịt lợn mỡ'));
  assert.deepEqual(evaluateMealPersonalization({ name: recipe.name, recipeIngredients: recipe.ingredients }, { specialDiets: ['vegetarian'] }).violatedDiets, ['vegetarian']);
  assert.ok(buildFixture().records['VPF-000348-85'].contains.includes('pork'));
});

test('NIN-listed Bánh bột lọc carries shrimp and pork allergy metadata', () => {
  const recipe = recipeRecords.find(item => item.name === 'Bánh bột lọc');
  assert.ok(recipe, 'NIN Bánh bột lọc recipe metadata exists');
  assert.deepEqual(recipe.ingredients.filter(item => item.role !== 'estimated-cooking-water').map(({ name, amount }) => ({ name, amount })), [
    { name: 'Bột năng', amount: 60 },
    { name: 'Tôm', amount: 46 },
    { name: 'Thịt lợn mỡ', amount: 10 },
  ]);
  assert.ok(buildFixture().records['VPF-000288-145'].contains.includes('shrimp'));
  assert.ok(buildFixture().records['VPF-000288-145'].contains.includes('pork'));

  const snapshot = loadDatabaseBrowser().createMealPlanningContext();
  const food = snapshot.foods.find(item => item.name === 'Bánh bột lọc');
  assert.ok(food);
  assert.equal(assessFoodAllergens(food, ['crustaceans'], snapshot.catalog), 'blocked');
  assert.equal(assessFoodAllergens(food, ['pork'], snapshot.catalog), 'blocked');
});

test('plant-based filters recognize animal proteins hidden in dish names', () => {
  const recipesByName = new Map(recipeRecords.map(recipe => [recipe.name, recipe]));
  for (const name of ['Lẩu ếch', 'Tim bầu dục xào cần tỏi']) {
    const recipe = recipesByName.get(name);
    assert.ok(recipe, `${name} recipe metadata exists`);
    const meal = { name, recipeIngredients: recipe.ingredients };
    for (const diet of ['vegan', 'vegetarian']) {
      assert.deepEqual(evaluateMealPersonalization(meal, { specialDiets: [diet] }).violatedDiets, [diet], `${name} is not ${diet}`);
    }
  }

  const kidney = recipesByName.get('Tim bầu dục xào cần tỏi');
  const recordId = `${kidney.nutritionFoodCode}-${kidney.nutritionSourceRow}`;
  assert.ok(buildFixture().records[recordId].contains.includes('pork'));
});

test('every current avoidance choice has recipe-name or ingredient evidence and a selectable allergy label', () => {
  const recipeEvidenceNames = recipeRecords.flatMap(recipe => [recipe.name, ...(recipe.ingredients || []).map(item => item.name)].filter(Boolean));
  for (const item of AVOIDED_INGREDIENTS) {
    assert.ok(
      recipeEvidenceNames.some(name => item.keywords.some(keyword => containsKeyword(normalizeVietnameseText(name), keyword))),
      `No recipe name or ingredient matches ${item.id}`,
    );
    assert.ok(canonicalizeAllergen(item.label), `Allergy selector label is not recognized: ${item.label}`);
  }
  assert.equal(AVOIDED_INGREDIENT_SET.has('mustard'), false);
});

test('the synthetic allergen index retains specific peanut and tree nut evidence', () => {
  assert.deepEqual(findSpecificNutAllergens(['Đậu phộng rang', 'Lạc']), ['peanuts']);
  assert.deepEqual(findSpecificNutAllergens(['Hạnh nhân', 'Hạt điều', 'Óc chó']), ['tree_nuts']);
  assert.deepEqual(findSpecificNutAllergens(['Hạt chia', 'Hạt bí']), []);
});
