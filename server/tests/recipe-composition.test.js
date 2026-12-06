const test = require('node:test');
const assert = require('node:assert/strict');
const { expandCompositeRecipeIngredients } = require('../src/services/recipe-composition');

function recipe(id, name, ingredients) {
  return { id, nutritionFoodCode: id, name, ingredients };
}

test('expands a composite into purchasable recipe ingredients without changing its total gram mass', () => {
  const child = recipe('recipe-pork', 'Thịt lợn ba chỉ kho tàu', [
    { name: 'Thịt ba chỉ', amount: 100, unit: 'g' },
    { name: 'Đường', amount: 1.8, unit: 'g' },
    { name: 'Nước mắm', amount: 5, unit: 'g' },
    { name: 'Muối', amount: 1, unit: 'g' },
  ]);
  const parent = recipe('recipe-xoi', 'Xôi thịt', [
    { name: 'Xôi trắng', amount: 243, unit: 'g' },
    { name: 'Thịt ba chỉ kho tàu', amount: 93, unit: 'g', sourceText: 'Thịt ba chỉ kho tàu 93 g' },
  ]);

  const result = expandCompositeRecipeIngredients({ ingredients: parent.ingredients, parentRecipe: parent, recipeRecords: [parent, child] });
  const expanded = result.ingredients.slice(1);

  assert.equal(result.expandedCompositeCount, 1);
  assert.deepEqual(expanded.map(item => item.name), ['Thịt ba chỉ', 'Đường', 'Nước mắm', 'Muối']);
  assert.equal(expanded.reduce((sum, item) => sum + item.amount, 0), 93);
  assert.deepEqual(expanded.map(item => item.amount), [86.271, 1.553, 4.314, 0.862]);
  assert.ok(expanded.every(item => item.derivedFromComposite?.originalAmount === 93));
  assert.ok(expanded.every(item => item.derivedFromComposite?.compositeSourceEvidence?.sourceText === 'Thịt ba chỉ kho tàu 93 g'));
});

test('marks inherited OCR review state as an estimated demo candidate while retaining the original status', () => {
  const parent = recipe('parent', 'Xôi thịt', [{ name: 'Món sốt', amount: 10, unit: 'g' }]);
  const child = recipe('child', 'Món sốt', [
    { name: 'Thịt', amount: 9, unit: 'g', ingredientEvidenceStatus: 'ocr-candidate-awaiting-manual-review' },
    { name: 'Muối', amount: 1, unit: 'g', ingredientEvidenceStatus: 'ocr-candidate-awaiting-manual-review' },
  ]);

  const result = expandCompositeRecipeIngredients({ ingredients: parent.ingredients, parentRecipe: parent, recipeRecords: [parent, child] });

  assert.ok(result.ingredients.every(item => item.ingredientEvidenceStatus === 'source-image-ocr-demo-estimate'));
  assert.ok(result.ingredients.every(item => item.sourceEvidenceReviewStatus === 'ocr-candidate-awaiting-manual-review'));
});

test('leaves a composite intact when same-name child recipes have different ingredient ratios', () => {
  const parent = recipe('parent', 'Bữa ghép', [{ name: 'Món sốt', amount: 50, unit: 'g' }]);
  const first = recipe('child-a', 'Món sốt', [{ name: 'Thịt', amount: 40, unit: 'g' }, { name: 'Nước', amount: 10, unit: 'g' }]);
  const second = recipe('child-b', 'Món sốt', [{ name: 'Đậu', amount: 30, unit: 'g' }, { name: 'Nước', amount: 20, unit: 'g' }]);

  const result = expandCompositeRecipeIngredients({ ingredients: parent.ingredients, parentRecipe: parent, recipeRecords: [parent, first, second] });

  assert.equal(result.expandedCompositeCount, 0);
  assert.deepEqual(result.ingredients, parent.ingredients);
  assert.equal(result.skippedAmbiguousCount, 1);
});

test('does not expand cyclic recipe references', () => {
  const parent = recipe('parent', 'Món A', [{ name: 'Món B', amount: 40, unit: 'g' }]);
  const child = recipe('child', 'Món B', [{ name: 'Món A', amount: 40, unit: 'g' }, { name: 'Muối', amount: 1, unit: 'g' }]);

  const result = expandCompositeRecipeIngredients({ ingredients: parent.ingredients, parentRecipe: parent, recipeRecords: [parent, child] });

  assert.equal(result.expandedCompositeCount, 0);
  assert.deepEqual(result.ingredients, parent.ingredients);
});
