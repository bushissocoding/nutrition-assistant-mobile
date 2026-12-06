const test = require('node:test');
const assert = require('node:assert/strict');
const { ALLERGEN_ALIASES } = require('../src/services/allergen-evidence');
const {
  ALLERGEN_TO_AVOIDED_INGREDIENT,
  AVOIDED_INGREDIENT_SET,
  evaluateMealPersonalization,
} = require('../../shared/domain/personalization.cjs');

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
