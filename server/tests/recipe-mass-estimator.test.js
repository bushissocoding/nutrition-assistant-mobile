const test = require('node:test');
const assert = require('node:assert/strict');
const { estimateRecipeMass } = require('../src/services/recipe-mass-estimator');

test('estimates a 300 ml broth for a serving of canh and keeps raw input separate', () => {
  const result = estimateRecipeMass({
    name: 'Canh rau nhút nấu bò',
    ingredients: [
      { name: 'Rau nhút', amount: 100, unit: 'g' },
      { name: 'Thịt bò', amount: 30, unit: 'g' },
      { name: 'Gia vị', amount: 1, unit: 'g' },
    ],
  });

  assert.equal(result.explicitIngredientMassGrams, 131);
  assert.equal(result.estimatedAddedWaterMl, 300);
  assert.equal(result.estimatedPreparedMassGrams, 431);
  assert.equal(result.additions[0].name, 'Nước dùng ước tính');
  assert.equal(result.additions[0].amount, 300);
  assert.equal(result.additions[0].unit, 'ml');
  assert.equal(result.additions[0].role, 'estimated-cooking-water');
});

test('tops up existing broth to the serving target without duplicating its full amount', () => {
  const result = estimateRecipeMass({
    name: 'Canh rau',
    ingredients: [
      { name: 'Rau', amount: 100, unit: 'g' },
      { name: 'Nước dùng ninh xương', amount: 200, unit: 'ml' },
    ],
  });

  assert.equal(result.estimatedAddedWaterMl, 100);
  assert.equal(result.estimatedPreparedMassGrams, 400);
});

test('estimates absorbed cooking water for dry rice but does not add water to a stir-fry', () => {
  const rice = estimateRecipeMass({
    name: 'Cơm sườn',
    ingredients: [{ name: 'Gạo tẻ', amount: 120, unit: 'g' }],
  });
  assert.equal(rice.estimatedAddedWaterMl, 162);
  assert.equal(rice.estimatedPreparedMassGrams, 282);

  const stirFry = estimateRecipeMass({
    name: 'Rau khoai lang xào tỏi',
    ingredients: [
      { name: 'Rau khoai lang', amount: 130, unit: 'g' },
      { name: 'Dầu thực vật', amount: 8, unit: 'ml' },
    ],
  });
  assert.equal(stirFry.estimatedAddedWaterMl, 0);
  assert.equal(stirFry.estimatedPreparedMassGrams, 137.36);
});

test('does not mistake the Vietnamese word for a charred edge for a soup', () => {
  const result = estimateRecipeMass({
    name: 'Thịt lợn ba chỉ rang cháy cạnh',
    ingredients: [{ name: 'Thịt ba chỉ', amount: 300, unit: 'g' }],
  });
  assert.equal(result.estimatedAddedWaterMl, 0);
  assert.equal(result.estimatedPreparedMassGrams, 300);
});

test('converts only explicitly identified liquids with documented demo density estimates', () => {
  const result = estimateRecipeMass({
    name: 'Rau xào',
    ingredients: [
      { name: 'Rau', amount: 100, unit: 'g' },
      { name: 'Dầu thực vật', amount: 10, unit: 'ml' },
    ],
  });

  assert.equal(result.estimatedPreparedMassGrams, 109.2);
  assert.equal(result.liquidMassGrams, 9.2);
});
