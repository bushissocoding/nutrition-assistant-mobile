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

  const recalculated = estimateRecipeMass({
    name: 'Canh rau nhút nấu bò',
    ingredients: [
      { name: 'Rau nhút', amount: 100, unit: 'g' },
      { name: 'Thịt bò', amount: 30, unit: 'g' },
      { name: 'Gia vị', amount: 1, unit: 'g' },
      ...result.additions,
    ],
  });
  assert.equal(recalculated.estimatedPreparedMassGrams, result.estimatedPreparedMassGrams);
  assert.equal(recalculated.additions.length, 0);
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

test('uses gram-listed broth toward the liquid target and avoids adding broth to dry noodle dishes', () => {
  const soupWithListedBroth = estimateRecipeMass({
    name: 'Bún cá cay',
    ingredients: [
      { name: 'Bún tươi', amount: 185, unit: 'g' },
      { name: 'Nước dùng', amount: 490, unit: 'g' },
    ],
  });
  assert.equal(soupWithListedBroth.estimatedAddedWaterMl, 0);
  assert.equal(soupWithListedBroth.estimatedPreparedMassGrams, 675);

  for (const name of ['Bún bò dấm', 'Bún chả', 'Bún chả nem', 'Bún đậu mắm tôm', 'Bún cá chấm', 'Phở cuốn', 'Bún bò Nam Bộ']) {
    const dryDish = estimateRecipeMass({ name, ingredients: [{ name: 'Bún', amount: 200, unit: 'g' }] });
    assert.equal(dryDish.estimatedAddedWaterMl, 0, `${name} must not get estimated soup broth`);
  }
});

test('tops up gram-listed soup broth only to the estimated one-serving target', () => {
  const result = estimateRecipeMass({
    name: 'Bún ngan',
    ingredients: [
      { name: 'Bún tươi', amount: 200, unit: 'g' },
      { name: 'Nước dùng xương', amount: 140, unit: 'g' },
    ],
  });
  assert.equal(result.estimatedAddedWaterMl, 210);
  assert.equal(result.estimatedPreparedMassGrams, 550);
});

test('recognizes compressed OCR broth labels and avoids duplicating existing porridge', () => {
  const huTieu = estimateRecipeMass({
    name: 'Hủ tiếu đại dương',
    ingredients: [
      { name: 'Hủ tiếu', amount: 210, unit: 'g' },
      { name: 'Nướcdùng/Bone broth', amount: 624, unit: 'g' },
    ],
  });
  assert.equal(huTieu.estimatedAddedWaterMl, 0);
  assert.equal(huTieu.estimatedPreparedMassGrams, 834);

  const preparedPorridge = estimateRecipeMass({
    name: 'Cháo lòng',
    ingredients: [
      { name: 'Cháo trắng', amount: 500, unit: 'g' },
      { name: 'Lòng lợn', amount: 80, unit: 'g' },
    ],
  });
  assert.equal(preparedPorridge.estimatedAddedWaterMl, 0);
  assert.equal(preparedPorridge.estimatedPreparedMassGrams, 580);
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

test('does not infer phở broth from the cheese name phô and stays stable after water is recorded', () => {
  const sushi = {
    name: 'Sushi phô mai',
    ingredients: [
      { name: 'Gạo tẻ máy', amount: 7, unit: 'g' },
      { name: 'Phomai', amount: 45.9, unit: 'g' },
      { name: 'Rong biển', amount: 0.5, unit: 'g' },
    ],
  };
  const first = estimateRecipeMass(sushi);
  assert.equal(first.estimatedWaterTargetMl, null);
  const recalculated = estimateRecipeMass({ ...sushi, ingredients: [...sushi.ingredients, ...first.additions] });
  assert.equal(recalculated.estimatedPreparedMassGrams, first.estimatedPreparedMassGrams);
  assert.equal(recalculated.additions.length, 0);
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

  const liters = estimateRecipeMass({
    name: 'Nước ép',
    ingredients: [{ name: 'Nước ép', amount: 0.2, unit: 'l' }],
  });
  assert.equal(liters.estimatedPreparedMassGrams, 200);
});

test('does not mistake chảo/lấu or rice flour/powder/crackers for porridge broth or raw cooking rice', () => {
  const banhMiChao = estimateRecipeMass({
    name: 'Bánh mì chảo',
    ingredients: [{ name: 'Bánh mỳ', amount: 112, unit: 'g' }, { name: 'Pate gan', amount: 70, unit: 'g' }],
  });
  assert.equal(banhMiChao.estimatedAddedWaterMl, 0);
  assert.equal(banhMiChao.estimatedPreparedMassGrams, 182);

  const phaLau = estimateRecipeMass({
    name: 'Phá lấu',
    ingredients: [{ name: 'Lòng bò luộc', amount: 100, unit: 'g' }, { name: 'Nước dùng', amount: 120, unit: 'g' }],
  });
  assert.equal(phaLau.estimatedAddedWaterMl, 0);

  const nemThinh = estimateRecipeMass({
    name: 'Nem thính',
    ingredients: [
      { name: 'Thịt lợn ba chỉ', amount: 150, unit: 'g' },
      { name: 'Thính gạo', amount: 50, unit: 'g' },
      { name: 'Bột gạo tẻ', amount: 20, unit: 'g' },
      { name: 'Bánh gạo', amount: 30, unit: 'g' },
    ],
  });
  assert.equal(nemThinh.estimatedAddedWaterMl, 0);
  assert.equal(nemThinh.estimatedPreparedMassGrams, 250);
});
