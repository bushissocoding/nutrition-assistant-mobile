const test = require('node:test');
const assert = require('node:assert/strict');
const { rankSearchMatches, scoreSearchMatch } = require('../../shared/domain/search-ranking.cjs');
const { loadDatabaseBrowser } = require('../src/services/database-browser');

test('scoreSearchMatch ranks diacritic-exact matches above folded-only matches', () => {
  const phoScore = scoreSearchMatch('Phở', 'Phở bò', '');
  const banhPhoScore = scoreSearchMatch('Phở', 'Bánh phở', '');
  const cheeseScore = scoreSearchMatch('Phở', 'Phô mai tam giác', '');
  assert.ok(phoScore > banhPhoScore);
  assert.ok(banhPhoScore > cheeseScore);
});

test('rankSearchMatches puts Phở dishes before Phô mai tam giác in food search and catalog', async () => {
  const db = loadDatabaseBrowser();
  const foodSource = db.createNutritionFoodSource();
  const [searchRes, catalogRes] = await Promise.all([
    foodSource.search('Phở'),
    foodSource.listCatalog({ query: 'Phở' }),
  ]);
  assert.ok(searchRes.items.length > 0);
  assert.match(searchRes.items[0].name, /^Phở/i);
  assert.ok(catalogRes.items.length > 0);
  assert.match(catalogRes.items[0].name, /^Phở/i);
  const ingredientMatches = db.searchIngredients('Phở');
  assert.ok(ingredientMatches.length > 0);
  assert.match(ingredientMatches[0].name, /phở/i);
});
