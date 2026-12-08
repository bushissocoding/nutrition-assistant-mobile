'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  AVOIDED_INGREDIENTS,
  containsKeyword,
  normalizeVietnameseText,
  textMatchesKeywords,
} = require('../../shared/domain/personalization.cjs');
const { ALLERGEN_ALIASES, canonicalizeAllergen } = require('../src/services/allergen-evidence');

const root = path.resolve(__dirname, '../..');
const recipeDocument = JSON.parse(fs.readFileSync(path.join(root, 'database/data/recipe/food_recipes.json'), 'utf8'));
const nutritionRows = JSON.parse(fs.readFileSync(path.join(root, 'database/data/Nutrition/vdd_mon_an.json'), 'utf8'));
const fixturePath = path.join(root, 'database/data/fixtures/synthetic-allergen-evidence.json');
const existingFixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const NUT_ALLERGEN_KEYWORDS = Object.freeze({
  peanuts: Object.freeze(['peanut', 'groundnut', 'lạc', 'lạc rang', 'lạc hạt', 'lạc đồ', 'muối vừng lạc', 'đậu phộng']),
  tree_nuts: Object.freeze(['almond', 'hạnh nhân', 'cashew', 'hạt điều', 'walnut', 'óc chó', 'macadamia', 'mắc ca', 'macca', 'hạt dẻ']),
});
// Strict allergy-only keywords that do not belong in soft culinary avoidance (e.g. fermented fish sauce for severe fish allergy).
const ALLERGEN_ONLY_KEYWORDS = Object.freeze({
  fish: Object.freeze(['nước mắm', 'nước mắm cá', 'nước mắm cô đặc', 'nước chấm (nước mắm)', 'mắm cá', 'rươi', 'chả rươi']),
});

function findSpecificNutAllergens(ingredientNames) {
  const normalizedIngredients = ingredientNames.map(normalizeVietnameseText);
  return Object.entries(NUT_ALLERGEN_KEYWORDS)
    .filter(([, keywords]) => keywords.some(keyword => normalizedIngredients.some(name => containsKeyword(name, keyword))))
    .map(([allergen]) => allergen);
}

function buildFixture() {
  if (!Array.isArray(recipeDocument.records) || !Array.isArray(nutritionRows)
    || recipeDocument.records.length !== nutritionRows.length) {
    throw new Error('Recipe and nutrition data must remain aligned before building the synthetic allergen fixture.');
  }

  const supportedAllergens = Object.keys(ALLERGEN_ALIASES).sort();
  const supportedSet = new Set(supportedAllergens);
  const existingRecords = existingFixture.records || {};
  const records = {};
  const matchedIngredients = new Set();

  for (const [index, nutrition] of nutritionRows.entries()) {
    const recipe = recipeDocument.records[index];
    const sourceRow = index + 1;
    if (recipe.nutritionSourceRow !== sourceRow || recipe.nutritionFoodCode !== nutrition.code) {
      throw new Error(`Recipe/nutrition row mismatch at source row ${sourceRow}.`);
    }
    const recordId = `${nutrition.code}-${sourceRow}`;
    const existing = existingRecords[recordId] || {};
    const ingredientNames = [recipe.name, ...(recipe.ingredients || []).map(item => item?.name)]
      .filter(name => typeof name === 'string' && name.trim());
    const normalizedIngredients = ingredientNames.map(normalizeVietnameseText);
    const contains = new Set();

    for (const item of AVOIDED_INGREDIENTS) {
      if (!normalizedIngredients.some(name => textMatchesKeywords(name, item.keywords, { ignorePhrases: item.ignorePhrases }))) continue;
      matchedIngredients.add(item.id);
      const allergen = canonicalizeAllergen(item.id);
      if (!allergen || !supportedSet.has(allergen)) {
        throw new Error(`Avoidance option ${item.id} has no supported synthetic allergen category.`);
      }
      contains.add(allergen);
    }
    for (const allergen of findSpecificNutAllergens(ingredientNames)) {
      if (!supportedSet.has(allergen)) throw new Error(`Specific nut category ${allergen} is not in the synthetic allergen catalog.`);
      contains.add(allergen);
    }
    for (const [allergen, extraKeywords] of Object.entries(ALLERGEN_ONLY_KEYWORDS)) {
      if (extraKeywords.some(keyword => normalizedIngredients.some(name => containsKeyword(name, keyword)))) {
        contains.add(allergen);
      }
    }

    records[recordId] = {
      contains: [...contains].sort(),
      mayContain: [...new Set(existing.mayContain || [])].sort(),
      crossContactRisks: [...new Set(existing.crossContactRisks || [])].sort(),
    };
  }

  const unrepresented = AVOIDED_INGREDIENTS.map(item => item.id).filter(id => !matchedIngredients.has(id));
  if (unrepresented.length) throw new Error(`No recipe ingredient evidence found for: ${unrepresented.join(', ')}.`);

  return {
    schemaVersion: 1,
    version: 'school-project-allergen-demo-v6-trai-mollusc-index',
    status: 'synthetic-demo-only',
    environmentScope: 'development-and-test-only',
    notice: 'Dữ liệu tổng hợp chỉ để minh họa bộ lọc demo, suy ra từ tên món, tên nguyên liệu trong catalog và một số rủi ro giả lập cũ. Không lấy từ nhãn, nhà sản xuất, xét nghiệm hay thẩm định y tế; không xác nhận an toàn hoặc nhiễm chéo và không dùng để quyết định ăn uống.',
    supportedAllergens,
    records,
  };
}

if (require.main === module) {
  const fixture = buildFixture();
  fs.writeFileSync(fixturePath, `${JSON.stringify(fixture, null, 2)}\n`);
  process.stdout.write(`Wrote ${Object.keys(fixture.records).length} synthetic demo records with ${fixture.supportedAllergens.length} categories.\n`);
}

module.exports = { buildFixture, findSpecificNutAllergens };
