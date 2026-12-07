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
const { canonicalizeAllergen } = require('../src/services/allergen-evidence');
const recipeRecords = require('../../database/data/recipe/food_recipes.json').records;
const { findSpecificNutAllergens } = require('../scripts/build-synthetic-allergen-fixture');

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

test('personalization checks nested recipe ingredients when the dish name omits them', () => {
  const result = evaluateMealPersonalization({
    name: 'Bún riêu',
    portions: [{ food: 'Bún riêu', recipeIngredients: [{ name: 'Cá thu' }, { name: 'Cà chua' }] }],
  }, { avoidedIngredients: ['fish'] });
  assert.deepEqual(result.violatedIngredients, ['fish']);
});

test('every current avoidance choice has ingredient evidence and a selectable allergy label', () => {
  const ingredientNames = recipeRecords.flatMap(recipe => (recipe.ingredients || []).map(item => item.name).filter(Boolean));
  for (const item of AVOIDED_INGREDIENTS) {
    assert.ok(
      ingredientNames.some(name => item.keywords.some(keyword => containsKeyword(normalizeVietnameseText(name), keyword))),
      `No recipe ingredient matches ${item.id}`,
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
