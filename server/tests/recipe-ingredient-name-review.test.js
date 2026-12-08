'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {
  auditRecipeDocument,
  reviewRecipeDocument,
} = require('../scripts/review-recipe-ingredient-names');

const ROOT = path.resolve(__dirname, '../..');
const RECIPE_FILE = path.join(ROOT, 'database/data/recipe/food_recipes.json');

function readRecipes() {
  return JSON.parse(fs.readFileSync(RECIPE_FILE, 'utf8'));
}

test('normalizes OCR mistakes without changing ingredient quantities or source evidence', () => {
  const document = {
    records: [{
      nutritionFoodCode: 'VPF-000175',
      name: 'Rau cải ngọt xào',
      ingredients: [{
        name: '~DáuTV',
        ocrCandidateName: '~DáuTV',
        sourceText: '~DáuTV:5g',
        amount: 5,
        unit: 'g',
      }],
    }],
  };

  const reviewed = reviewRecipeDocument(document);
  const ingredient = reviewed.document.records[0].ingredients[0];

  assert.equal(ingredient.name, 'Dầu thực vật');
  assert.equal(ingredient.amount, 5);
  assert.equal(ingredient.unit, 'g');
  assert.equal(ingredient.ocrCandidateName, '~DáuTV');
  assert.equal(ingredient.sourceText, '~DáuTV:5g');
  assert.equal(reviewed.correctionCount, 1);
});

test('contextual corrections use the dish and OCR text for ambiguous fragments', () => {
  const document = {
    records: [{
      nutritionFoodCode: 'VPF-000123',
      name: 'Đậu phụ nhồi thịt sốt cà chua',
      ingredients: [
        { name: '~ dua', sourceText: '~ dua: 70g', amount: 70, unit: 'g' },
        { name: '~Thịtnạc vi', sourceText: '~Thịtnạc vi 30g', amount: 30, unit: 'g' },
      ],
    }],
  };

  const reviewed = reviewRecipeDocument(document);

  assert.deepEqual(reviewed.document.records[0].ingredients.map(item => item.name), ['Cà chua', 'Thịt lợn nạc vai']);
});

test('a reviewed ingredient name is not replaced by a different OCR candidate correction', () => {
  const recipe = readRecipes().records.find(row => row.nutritionFoodCode === 'SFF-211035');
  const reviewed = reviewRecipeDocument({ records: [recipe] }).document.records[0];

  assert.equal(reviewed.ingredients[1].name, 'Cơm nếp nấu lá dứa');
  const synthetic = reviewRecipeDocument({
    records: [{
      nutritionFoodCode: 'SYN-001',
      name: 'Món thử nghiệm',
      ingredients: [{ name: 'Cà rốt', ocrCandidateName: '~DáuTV', amount: 10, unit: 'g' }],
    }],
  }).document.records[0];
  assert.equal(synthetic.ingredients[0].name, 'Cà rốt');
});

test('the complete recipe catalog has reviewed ingredient names and the review is idempotent', () => {
  const result = reviewRecipeDocument(readRecipes());
  const audit = auditRecipeDocument(result.document);
  const secondReview = reviewRecipeDocument(result.document);

  assert.equal(audit.recipeCount, 1024);
  assert.equal(audit.ingredientCount, 5543);
  assert.equal(audit.unreviewedRecipeCount, 0);
  assert.deepEqual(audit.unresolvedNames, []);
  assert.equal(secondReview.correctionCount, 0);
});

test('corrects the obvious bok choy and mushroom OCR fragments while retaining source evidence', () => {
  const recipe = readRecipes().records.find(row => row.nutritionFoodCode === 'VPF-000174');
  const reviewed = reviewRecipeDocument({ records: [recipe] }).document.records[0];

  assert.deepEqual(reviewed.ingredients.map(item => item.name), ['Cải chíp', 'Nấm', 'Dầu thực vật']);
  assert.deepEqual(reviewed.ingredients.map(item => item.amount), [250, 30, 10]);
  assert.equal(reviewed.ingredients[0].ocrCandidateName, 'Gi chíp');
  assert.equal(reviewed.ingredients[0].sourceText, '-Gi chíp: 250g');
  assert.equal(reviewed.ingredients[1].ocrCandidateName, 'ấm');
  assert.equal(reviewed.ingredients[1].sourceText, '- ấm 30g');
});

test('corrects OCR fragments for peanuts, seasoning powder, carrots, and pickled mustard greens', () => {
  const reviewed = reviewRecipeDocument({ records: [{
    nutritionFoodCode: 'VPF-000032',
    name: 'Canh mướp lạc',
    ingredients: [{ name: 'lạchạt', sourceText: '-lạchạt: 20g', amount: 20, unit: 'g' }],
  }, {
    nutritionFoodCode: 'VPF-000158',
    name: 'Củ cải xào trứng',
    ingredients: [
      { name: 'Bột cnh', sourceText: '-Bột cnh:20', amount: 2, unit: 'g' },
      { name: 'Midính', sourceText: '-Midính 3g', amount: 3, unit: 'g' },
    ],
  }, {
    nutritionFoodCode: 'VPF-000009',
    name: 'Cơm rang thập cẩm',
    ingredients: [
      { name: 'Qrốt', amount: 15, unit: 'g' },
      { name: 'Bột danh', amount: 2, unit: 'g' },
      { name: 'Dưa dải bẹ', amount: 40, unit: 'g' },
    ],
  }] }).document;

  assert.deepEqual(reviewed.records.map(recipe => recipe.ingredients.map(ingredient => ingredient.name)), [
    ['Lạc hạt'],
    ['Bột canh', 'Mì chính'],
    ['Cà rốt', 'Bột canh', 'Dưa cải bẹ'],
  ]);
  assert.equal(reviewed.records[0].ingredients[0].sourceText, '-lạchạt: 20g');
  assert.equal(reviewed.records[1].ingredients[0].amount, 2);
});

