const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { buildIngredientCatalog } = require('../src/services/ingredient-catalog');

const repositoryRoot = path.resolve(__dirname, '../..');
const recipePath = path.join(repositoryRoot, 'database/data/recipe/food_recipes.json');
const outputPath = path.join(repositoryRoot, 'database/data/ingredients/ingredients.json');

function sha256(bytes) {
  return createHash('sha256').update(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

function main() {
  const recipeBytes = fs.readFileSync(recipePath);
  const recipeDocument = JSON.parse(recipeBytes.toString('utf8'));
  const catalog = buildIngredientCatalog({ records: recipeDocument.records, recipeSnapshot: sha256(recipeBytes) });
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  process.stdout.write(`Built ${catalog.counts.uniqueIngredients} ingredients from ${catalog.counts.sourceRecipes} recipe drafts (${catalog.counts.recipeOccurrences} entries).\n`);
}

main();
