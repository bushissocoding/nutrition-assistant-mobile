const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { loadDatabaseBrowser, mapSnapshotNutrition, parseCsv, sha256 } = require('../src/services/database-browser');
const { createDatabaseBrowserRouter, parseListQuery } = require('../src/routes/database-browser');
const { validateHospitalDietDataset } = require('../scripts/validate-hospital-diets');

const DATABASE_DATA = path.resolve(__dirname, '../../database/data');

async function withServer(t, browser) {
  const app = express();
  app.use('/api/v1/datasets', createDatabaseBrowserRouter(browser));
  const server = await new Promise(resolve => { const value = app.listen(0, '127.0.0.1', () => resolve(value)); });
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  return `http://127.0.0.1:${server.address().port}/api/v1/datasets`;
}

test('CSV reader handles UTF-8 BOM, quoted commas, escaped quotes, and multiline cells', () => {
  const rows = parseCsv('\uFEFFid,text\r\n1,"one, two"\r\n2,"said ""hello""\nthere"\r\n');
  assert.deepEqual(rows, [
    { id: '1', text: 'one, two' },
    { id: '2', text: 'said "hello"\nthere' },
  ]);
  assert.throws(() => parseCsv('id,text\n1,"unfinished'), /inside a quoted field/);
});

test('database snapshots hash the same text across Windows and Unix line endings', () => {
  assert.equal(sha256(Buffer.from('name,value\r\nRice,1\r\n')), sha256(Buffer.from('name,value\nRice,1\n')));
});

test('local browser indexes aligned datasets and every recipe/price points to an exact nutrition record', () => {
  const browser = loadDatabaseBrowser();
  assert.deepEqual(browser.index.counts, {
    nutrition: 1024, recipes: 1024, prices: 1024, exactPriceMatches: 2, priceEstimates: 1022, priceCategories: 13,
    hospitalDiets: 104, hospitalDietExpectedTotal: 104,
  });
  assert.ok(browser.index.hospitalDietGroups.length >= 10);
  const diabetesDiet = browser.searchHospitalDiets('DD01-X')[0];
  assert.equal(diabetesDiet.code, 'DD01-X');
  assert.equal(diabetesDiet.provenance.page, 11);
  assert.equal(diabetesDiet.review.status, 'source-verified-awaiting-clinical');
  assert.deepEqual(diabetesDiet.guidelines.energyKcal, { min: 1500, max: 1700, unit: 'kcal' });
  const hypertensionDiet = browser.searchHospitalDiets('TM01-X')[0];
  assert.equal(hypertensionDiet.provenance.page, 17);
  assert.deepEqual(hypertensionDiet.guidelines.kaliMg, { min: 4000, max: 5000, unit: 'mg' });
  const kidneyDiet = browser.searchHospitalDiets('TN08-X')[0];
  assert.equal(kidneyDiet.provenance.page, 6);
  assert.equal(kidneyDiet.guidelines.macros.protein.max, 33);
  assert.equal(kidneyDiet.guidelines.macros.protein.min, null);
  assert.equal(kidneyDiet.guidelines.macros.protein.comparator, '<');
  assert.equal(kidneyDiet.review.plannerEligible, false);
  const findDiet = code => browser.searchHospitalDiets(code)[0];
  const tn10 = findDiet('TN10-X');
  assert.deepEqual(tn10.guidelines.macros.carbohydrate, { min: 280, max: 314, unit: 'g/day' });
  assert.deepEqual(tn10.guidelines.macros.fat, { min: 40, max: 50, unit: 'g/day' });
  assert.equal(tn10.guidelines.mealsPerDay, 4);
  assert.equal(tn10.guidelines.weightBasisNote, 'cân nặng khô');
  assert.ok(tn10.guidelines.restrictedOrAvoidedFoods.length > 0);
  const dd01 = findDiet('DD01-X');
  assert.deepEqual(dd01.guidelines.macros.carbohydrate, { min: 210, max: 270, unit: 'g/day' });
  assert.deepEqual(dd01.guidelines.macros.fat, { min: 25, max: 55, unit: 'g/day' });
  assert.equal(dd01.guidelines.mealsPerDay.min, 4);
  assert.ok(dd01.demoPrefillExample.limits.carbohydrateG);
  assert.ok(dd01.demoPrefillExample.limits.fatG);
  assert.ok(dd01.demoPrefillExample.limits.energyKcal);
  assert.ok(dd01.demoPrefillExample.limits.proteinG);
  assert.ok(dd01.demoPrefillExample.limits.fiberG);
  const tm04 = findDiet('TM04-X');
  assert.deepEqual(tm04.guidelines.macros.protein, { min: 50, max: 55, unit: 'g/day' });
  assert.deepEqual(tm04.guidelines.sodiumMg, { min: null, max: 2000, unit: 'mg', comparator: '<=' });
  const tn07 = findDiet('TN07-X');
  assert.deepEqual(tn07.guidelines.macros.protein, { min: 40, max: 44, unit: 'g/day' });
  assert.deepEqual(tn07.guidelines.sodiumMg, { min: null, max: 2000, unit: 'mg', comparator: '<' });
  assert.deepEqual(findDiet('DD03-X').guidelines.sodiumMg, { min: null, max: 2000, unit: 'mg', comparator: '<=' });
  for (const record of require('../../database/data/hospital-diets/hospital_diets.json').records) {
    for (const range of Object.values(record.demoPrefillExample?.limits || {})) {
      assert.ok(range.min !== null || range.max !== null, `${record.code} has an empty demo limit`);
    }
  }
  assert.deepEqual(browser.searchHospitalDiets('BT01-X')[0].guidelines.energyKcal, { min: 1800, max: 1900, unit: 'kcal' });
  assert.equal(browser.searchHospitalDiets('BT01-X')[0].provenance.sourceCodeRaw, 'BT02-X');
  assert.equal(browser.searchHospitalDiets('VT05-X')[0].provenance.sourceCodeRaw, 'VT06-X');
  assert.equal(browser.searchHospitalDiets('TH4-X')[0].ageSpecificProvenance['4'].sourceCodeRaw, '4TH2-X');
  assert.equal(browser.searchHospitalDiets('TH4-X')[0].ageSpecificProvenance['5'].sourceCodeRaw, '5TH3-X');
  assert.equal(browser.searchHospitalDiets('GM3-X')[0].ageSpecificProvenance['4'].sourceCodeRaw, '4GM1-X');
  assert.equal(browser.searchHospitalDiets('GM6-X')[0].ageSpecificProvenance['3'].sourceCodeRaw, '3GM1-X');
  assert.equal(browser.searchHospitalDiets('TN5-X')[0].ageSpecificProvenance['5'].sourceCodeRaw, '53TN5-X');
  const pediatricNephrotic = browser.searchHospitalDiets('PED-TN10-X')[0];
  assert.equal(pediatricNephrotic.ageGroup, 'pediatric');
  assert.equal(pediatricNephrotic.provenance.sourceCodeRaw, '3TN10-X');
  const dietDocument = require('../../database/data/hospital-diets/hospital_diets.json');
  assert.equal(dietDocument.sourceDocument.totalPages, 81);
  assert.match(dietDocument.sourceDocument.sha256, /^[a-f0-9]{64}$/);
  assert.equal(dietDocument.records.filter(item => item.ageGroup === 'adult').length, 67);
  assert.equal(dietDocument.records.filter(item => item.ageGroup === 'pediatric').length, 37);
  assert.ok(browser.searchHospitalDiets('adult').some(item => item.code === 'DD01-X'));

  const food = browser.searchNutrition('chuối khô')[0];
  assert.equal(food.name, 'Chuối khô');
  assert.equal(food.imageUrl, 'https://viendinhduong.vn/storage/app/uploads/public/2026/02/06/screenshot_285.webp');
  assert.equal(food.components[0].unit, 'Kcal');
  assert.equal(food.source.id, 'vietnam-nin-lookup-scrape');

  const nutritionIds = new Set(browser.searchNutrition('').map(item => `vietnam-nin:${item.id.replace(/^nin-/, '')}`));
  const recipe = browser.searchRecipes('Cơm gà')[0];
  assert.equal(recipe.nutritionFoodCode, 'SFF-121033');
  assert.equal(recipe.nutritionFoodId, 'vietnam-nin:SFF-121033-918');
  assert.equal(recipe.status, 'draft');
  assert.ok(nutritionIds.has(recipe.nutritionFoodId));
  const waterIngredientResults = browser.searchRecipes('Nước');
  assert.ok(waterIngredientResults.some(row => row.ingredients.some(ingredient => ingredient.name.includes('Nước'))));
  for (const row of browser.searchRecipes('')) assert.ok(nutritionIds.has(row.nutritionFoodId));
  for (const row of browser.searchPrices('')) assert.ok(nutritionIds.has(row.nutritionFoodId));

  const product = browser.searchPrices('Củ đậu')[0];
  assert.equal(product.effectivePriceVnd, 29900);
  assert.equal(product.nutritionFoodCode, 'VPF-000201');
  assert.equal(product.priceKind, 'observed-exact-name-match');
  assert.equal(product.source.id, 'winmart-price-scrape');
  assert.equal(product.source.file, 'database/data/price/food_prices.json');
  const estimate = browser.searchPrices('Chuối khô')[0];
  assert.equal(estimate.priceKind, 'category-estimate');
  assert.equal(estimate.effectivePriceVnd, null);
  assert.equal(estimate.budgetEligible, false);
  assert.ok(browser.index.sources.every(source => /^[a-f0-9]{64}$/.test(source.snapshot)));
});

test('aligned dataset folders have no redundant files and preserve accurate Vietnamese categories and drafts', () => {
  assert.deepEqual(fs.readdirSync(path.join(DATABASE_DATA, 'price')).sort(), ['LICENSE.md', 'food_prices.csv', 'food_prices.json']);
  assert.deepEqual(fs.readdirSync(path.join(DATABASE_DATA, 'recipe')).sort(), ['LICENSE.md', 'food_recipes.csv', 'food_recipes.json']);

  const browser = loadDatabaseBrowser();
  const chocolate = browser.searchPrices('Kẹo sô cô la')[0];
  assert.equal(chocolate.category, 'Bánh kẹo');

  const starApple = browser.searchPrices('Vú sữa')[0];
  assert.equal(starApple.category, 'Trái cây');
  assert.equal(starApple.packageBaseUnit, 'g');

  const friedTofu = browser.searchPrices('Đậu phụ rán')[0];
  assert.equal(friedTofu.category, 'Trứng và đậu phụ');

  const cannedHerringPrice = browser.searchPrices('Cá trích hộp sốt cà chua')[0];
  assert.equal(cannedHerringPrice.category, 'Thực phẩm đóng hộp và ăn liền');
  const cannedHerringRecipe = browser.searchRecipes('Cá trích hộp sốt cà chua')[0];
  assert.equal(cannedHerringRecipe.status, 'draft');
  assert.match(cannedHerringRecipe.cookingMethod, /hâm nóng/i);
  assert.doesNotMatch(cannedHerringRecipe.cookingMethod, /Đun sôi nước rồi hấp/i);
});

test('CSV companions preserve all JSON records and encode nested values as JSON cells', () => {
  const datasets = [
    { json: 'recipe/food_recipes.json', csv: 'recipe/food_recipes.csv', nestedKey: 'ingredients' },
    { json: 'price/food_prices.json', csv: 'price/food_prices.csv', nestedKey: 'source' },
  ];
  for (const dataset of datasets) {
    const document = JSON.parse(fs.readFileSync(path.join(DATABASE_DATA, dataset.json), 'utf8'));
    const rows = parseCsv(fs.readFileSync(path.join(DATABASE_DATA, dataset.csv)));
    assert.equal(rows.length, document.records.length, dataset.csv);
    const jsonColumn = JSON.stringify(document.records[0][dataset.nestedKey]);
    assert.equal(rows[0][dataset.nestedKey], jsonColumn, dataset.csv);
    assert.equal(rows[0].nutritionFoodId, document.records[0].nutritionFoodId, dataset.csv);
  }
});

test('hospital diet validator accepts source-verified ranges and empty condition types', () => {
  const dataset = structuredClone(require('../../database/data/hospital-diets/hospital_diets.json'));
  dataset.records[0].conditionTypes = [];
  dataset.records[0].review.status = 'source-verified-awaiting-clinical';
  dataset.records[0].guidelines.sodiumMg = { min: null, max: 2000, unit: 'mg', comparator: '<=' };
  dataset.records[0].guidelines.kaliMg = { min: null, max: 2500, unit: 'mg', comparator: '<' };
  dataset.records[0].guidelines.phosphatMg = { min: 700, max: 1000, unit: 'mg' };
  dataset.records[0].guidelines.cholesterolMg = null;
  dataset.records[0].guidelines.mealsPerDay = 4;
  dataset.records[0].guidelines.weightBasisNote = '50–55 kg reference';
  assert.equal(validateHospitalDietDataset(dataset), true);
});

test('nutrition snapshot source maps only supported components and keeps unknown values missing', async () => {
  const browser = loadDatabaseBrowser();
  const source = browser.createNutritionFoodSource();
  const result = await source.search('chuối khô');
  const food = result.items[0];
  assert.equal(food.id, 'vietnam-nin:VPF-000428-5');
  assert.equal(food.basis.ediblePortion, true);
  assert.equal(food.nutrition.values.energyKcal.value, 161);
  assert.equal(food.nutrition.values.energyKcal.unit, 'kcal');
  assert.equal(food.nutrition.values.carbohydrateG.value, null);
  assert.equal(food.nutrition.values.carbohydrateG.status, 'missing');
  assert.equal((await source.getFood('VPF-000428-5')).id, food.id);
  assert.equal(result.environmentScope, 'development-and-test-only');

  const mapped = mapSnapshotNutrition([
    { key: 'nang-luong', amount: 140, unit_name: 'Kcal' },
    { key: 'chat-dam', amount: 120, unit_name: 'g' },
    { key: 'natri', amount: 500, unit_name: 'mg' },
  ], 'sha256:fixture#/0');
  assert.equal(mapped.values.energyKcal.value, 140);
  assert.equal(mapped.values.proteinG.value, null);
  assert.equal(mapped.values.proteinG.status, 'missing');
  assert.equal(mapped.values.sodiumMg.value, 500);
});

test('dataset list query validates bounded search, pagination, and category values', () => {
  assert.deepEqual(parseListQuery({ q: 'meiji', limit: '20', offset: '40', category: 'Sữa' }), {
    query: 'meiji', limit: 20, offset: 40, category: 'Sữa',
  });
  for (const query of [
    { q: 'x' }, { q: ['meiji', 'milk'] }, { limit: '101' }, { offset: '1000001' }, { category: ['milk'] },
  ]) assert.throws(() => parseListQuery(query));
});

test('dataset API pages the three supplied data tables and rejects malformed queries', async t => {
  const browser = loadDatabaseBrowser();
  const base = await withServer(t, browser);
  const manifest = await fetch(base);
  assert.equal(manifest.status, 200);
  const manifestBody = await manifest.json();
  assert.equal(manifestBody.counts.recipes, 1024);
  assert.equal(manifestBody.counts.priceEstimates, 1022);

  const nutrition = await fetch(`${base}/nutrition?q=${encodeURIComponent('chuối khô')}&limit=1&offset=0`);
  const nutritionBody = await nutrition.json();
  assert.equal(nutrition.status, 200);
  assert.equal(nutritionBody.items.length, 1);
  assert.equal(nutritionBody.pagination.total, 1);

  const recipes = await fetch(`${base}/recipes?q=${encodeURIComponent('Cơm gà')}&limit=1`);
  const recipeBody = await recipes.json();
  assert.equal(recipeBody.items[0].nutritionFoodCode, 'SFF-121033');
  assert.equal(recipeBody.items[0].nutritionFoodId, 'vietnam-nin:SFF-121033-918');

  const prices = await fetch(`${base}/prices?q=Củ đậu&limit=1`);
  const priceBody = await prices.json();
  assert.equal(priceBody.items[0].effectivePriceVnd, 29900);
  assert.equal(priceBody.items[0].nutritionFoodCode, 'VPF-000201');

  const invalid = await fetch(`${base}/nutrition?q=x`);
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).code, 'INVALID_DATASET_QUERY');
});

test('database browser exposes cross-linked references, browse listing, and validated 6-nutrient meal planning context', async () => {
  const browser = loadDatabaseBrowser();
  const source = browser.createNutritionFoodSource();
  const browsePage = await source.list({ page: 1 });
  assert.equal(browsePage.page, 1);
  assert.equal(browsePage.items.length, 30);
  assert.equal(browsePage.count, 1024);
  assert.ok(browsePage.items[0].recipeDraft);
  assert.ok(browsePage.items[0].priceReference);
  assert.equal(browsePage.items[0].priceReference.budgetEligible, false);

  const ref = browser.getFoodReference('vietnam-nin:VPF-000428-5');
  assert.equal(ref.nutritionFoodId, 'vietnam-nin:VPF-000428-5');
  assert.equal(ref.priceReference.priceKind, 'category-estimate');
  assert.equal(ref.recipeDraft.status, 'draft');
  assert.equal(browser.getFoodReference('custom:unknown'), null);

  const plannerContext = browser.createMealPlanningContext();
  assert.equal(plannerContext.catalog.status, 'development-snapshot');
  assert.equal(plannerContext.mealTemplates.length, 12);
  assert.ok(plannerContext.foods.every(food =>
    ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG', 'fiberG', 'sodiumMg'].every(key => Number.isFinite(food.per100g[key]))));
  assert.ok(plannerContext.mealTemplates.every(template => template.price.status === 'missing' && template.instructions.length > 0));
});

test('hospital diet search filters disease groups and non-unspecified condition types', () => {
  const browser = loadDatabaseBrowser();
  assert.equal(browser.searchHospitalDiets('DD01-X')[0].code, 'DD01-X');
  assert.ok(browser.searchHospitalDiets('', { conditionType: 'hypertension' }).every(record => record.conditionTypes.includes('hypertension')));
  assert.ok(browser.searchHospitalDiets('', { category: 'bệnh thận' }).length > 0);
  const pediatricNormal = browser.searchHospitalDiets('BT-X').find(record => record.code === 'BT-X');
  assert.ok(pediatricNormal);
  assert.doesNotMatch(pediatricNormal.name, /suy tim/i);
  assert.match(pediatricNormal.name, /thông thường/i);
  assert.ok(pediatricNormal.ageSpecificGuidelines && Object.keys(pediatricNormal.ageSpecificGuidelines).length === 6);
});

test('hospital diet API is paginated and rejects invalid conditionType inputs', async t => {
  const base = await withServer(t, loadDatabaseBrowser());
  const response = await fetch(`${base}/hospital-diets?conditionType=diabetes&limit=1`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.items.length, 1);
  assert.equal(body.pagination.total, 9);
  for (const condition of ['unspecified', 'unknown', '']) {
    const invalid = await fetch(`${base}/hospital-diets?conditionType=${encodeURIComponent(condition)}`);
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).code, 'INVALID_DATASET_CONDITION');
  }
  const invalidArray = await fetch(`${base}/hospital-diets?conditionType=diabetes&conditionType=hypertension`);
  assert.equal(invalidArray.status, 400);
  assert.equal((await invalidArray.json()).code, 'INVALID_DATASET_CONDITION');
});

test('hospital diet validator rejects duplicates, invalid conditions, ranges, unsafe planner eligibility, and mismatched units', () => {
  const dataset = JSON.parse(require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../../database/data/hospital-diets/hospital_diets.json'), 'utf8'));
  assert.equal(validateHospitalDietDataset(dataset), true);
  const duplicate = structuredClone(dataset);
  duplicate.records[1].id = duplicate.records[0].id;
  assert.throws(() => validateHospitalDietDataset(duplicate), /duplicate/i);
  const duplicateCode = structuredClone(dataset);
  duplicateCode.records[1].code = duplicateCode.records[0].code;
  assert.throws(() => validateHospitalDietDataset(duplicateCode), /duplicate code/i);
  const condition = structuredClone(dataset);
  condition.records[0].conditionTypes = ['unspecified'];
  assert.throws(() => validateHospitalDietDataset(condition), /condition/i);
  const range = structuredClone(dataset);
  range.records[0].guidelines.energyKcal = { min: 2200, max: 1800, unit: 'kcal' };
  assert.throws(() => validateHospitalDietDataset(range), /minimum cannot exceed maximum/i);
  const negative = structuredClone(dataset);
  negative.records.find(record => record.code === 'DD01-X').demoPrefillExample.limits.energyKcal.min = -1;
  assert.throws(() => validateHospitalDietDataset(negative), /non-negative/i);
  const percentage = structuredClone(dataset);
  percentage.records[0].guidelines.macros.carbohydrate = { min: 101, max: null, unit: '% energy' };
  assert.throws(() => validateHospitalDietDataset(percentage), /0\.\.100/i);
  const planner = structuredClone(dataset);
  planner.records[0].review.plannerEligible = true;
  assert.throws(() => validateHospitalDietDataset(planner), /plannerEligible|planner/i);
  const units = structuredClone(dataset);
  units.records.find(record => record.code === 'DD01-X').demoPrefillExample.limits.energyKcal = { max: 2000, unit: 'mg' };
  assert.throws(() => validateHospitalDietDataset(units), /unit|energyKcal/i);
  const unverifiedHardLimit = structuredClone(dataset);
  unverifiedHardLimit.records[0].appHardLimitSuggestions = { energyKcal: { max: 2000, unit: 'kcal' } };
  assert.throws(() => validateHospitalDietDataset(unverifiedHardLimit), /must be empty/i);
});

test('exhaustive dataset invariants hold across all 1024 NIN foods, recipes, prices, meal templates, and 104 hospital diets', async () => {
  const { calculateHospitalDietReference } = require('../../shared/domain/hospital-diet-scaling.cjs');
  const { FOOD_ID_PATTERN } = require('../src/services/food-source');
  const browser = loadDatabaseBrowser();
  const source = browser.createNutritionFoodSource();
  const allNutrition = browser.searchNutrition('');
  const allRecipes = browser.searchRecipes('');
  const allPrices = browser.searchPrices('');
  const allDiets = browser.searchHospitalDiets('');

  assert.equal(allNutrition.length, 1024);
  assert.equal(allRecipes.length, 1024);
  assert.equal(allPrices.length, 1024);
  assert.equal(allDiets.length, 104);

  const seenFoodIds = new Set();
  const nutrientLimits = { energyKcal: 1000, proteinG: 100, carbohydrateG: 100, fatG: 100, fiberG: 100, sodiumMg: 100000 };
  let completeSixNutrientCount = 0;
  for (const row of allNutrition) {
    assert.ok(FOOD_ID_PATTERN.test(row.nutritionFoodId), `Invalid Postgres foodId: ${row.nutritionFoodId}`);
    assert.equal(seenFoodIds.has(row.nutritionFoodId), false, `Duplicate nutritionFoodId: ${row.nutritionFoodId}`);
    seenFoodIds.add(row.nutritionFoodId);
    const recordId = row.id.replace(/^nin-/, '');
    const food = await source.getFood(recordId);
    assert.equal(food.id, row.nutritionFoodId);
    assert.ok(food.recipeDraft, `Missing recipeDraft for ${food.id}`);
    assert.ok(food.priceReference, `Missing priceReference for ${food.id}`);
    assert.equal(food.priceReference.budgetEligible, false, `Price must never be budget-eligible for ${food.id}`);
    let allReported = true;
    for (const [key, max] of Object.entries(nutrientLimits)) {
      const entry = food.nutrition.values[key];
      assert.ok(entry && (entry.status === 'reported' || entry.status === 'missing'));
      if (entry.status === 'reported') {
        assert.ok(typeof entry.value === 'number' && Number.isFinite(entry.value) && entry.value >= 0 && entry.value <= max, `${food.id}.${key}=${entry.value}`);
      } else {
        assert.equal(entry.value, null);
        allReported = false;
      }
    }
    if (allReported) completeSixNutrientCount += 1;
  }
  assert.ok(completeSixNutrientCount >= 200);
  assert.ok(allPrices.every(price => price.budgetEligible !== true
    && (price.priceKind === 'observed-exact-name-match' || price.budgetEligible === false)
    && seenFoodIds.has(price.nutritionFoodId)));
  assert.ok(allRecipes.every(recipe => recipe.status === 'draft' && seenFoodIds.has(recipe.nutritionFoodId)));

  const hospitalCodePattern = /^[A-Z0-9-]{2,20}$/;
  const testProfiles = [
    {},
    { age: 35, gender: 'male', heightCm: 172, weightKg: 65, activityLevel: 'moderate' },
    { age: 58, gender: 'female', heightCm: 155, weightKg: 74, activityLevel: 'low' },
  ];
  for (const diet of allDiets) {
    assert.equal(diet.review.plannerEligible, false);
    assert.match(diet.code, hospitalCodePattern);
    for (const profile of testProfiles) {
      const ref = calculateHospitalDietReference(diet, profile);
      assert.ok(ref);
      if (diet.ageGroup === 'pediatric') assert.equal(ref.weightBasis.canScale, false);
      if (diet.guidelines?.weightBasisNote === 'cân nặng khô') assert.equal(ref.weightBasis.canScale, false);
      for (const item of [...ref.dynamicNutrients, ...ref.fixedNutrients]) {
        if (item.min !== null && item.max !== null) {
          assert.ok(item.min <= item.max, `${diet.code}.${item.key}: ${item.min} > ${item.max}`);
        }
      }
    }
  }
});
