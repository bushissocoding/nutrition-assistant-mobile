const NUTRIENTS = ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG', 'fiberG', 'sodiumMg'];
const UNITS = { energyKcal: 'kcal', proteinG: 'g', carbohydrateG: 'g', fatG: 'g', fiberG: 'g', sodiumMg: 'mg' };
const SOURCE = { id: 'synthetic-fixture', name: 'Synthetic test fixture', kind: 'synthetic-fixture', url: null };
const ALLERGEN_SOURCE = { id: 'synthetic-allergen-fixture', name: 'Synthetic test allergen fixture', kind: 'synthetic-fixture', url: null };
const SUPPORTED_ALLERGENS = Object.keys(require('../../src/services/allergen-evidence').ALLERGEN_ALIASES);

function makeFood(id, index, allergens = []) {
  const values = Object.fromEntries(NUTRIENTS.map((key, nutrientIndex) => [key, 10 + index * 5 + nutrientIndex]));
  values.energyKcal = 100 + index * 11;
  values.sodiumMg = 10 + index * 3;
  const nutritionValues = Object.fromEntries(NUTRIENTS.map(key => [key, {
    value: values[key],
    unit: UNITS[key],
    status: 'reported',
  }]));
  return {
    id,
    version: 'synthetic-food-v1-' + index,
    name: 'Synthetic test food ' + (index + 1),
    aliases: [],
    category: 'test-category-' + (index + 1),
    allergens,
    allergenEvidence: {
      status: 'synthetic-demo',
      crossContactStatus: 'synthetic-demo',
      coveredAllergens: SUPPORTED_ALLERGENS,
      contains: allergens,
      mayContain: [],
      crossContactRisks: [],
      provenance: {
        sourceId: ALLERGEN_SOURCE.id,
        sourceRecordId: id,
        edition: 'synthetic-test-v1',
        method: 'Synthetic test-only allergen fixture.',
      },
    },
    tags: ['synthetic-test'],
    // Synthetic complete dishes keep unrelated nutrient/allergen tests independent
    // of Vietnamese recipe classification and allow scalable test portions.
    mealRoles: { completeMeal: true, staple: true, protein: true, vegetable: true },
    preparation: { state: 'cooked', maturity: 'not-applicable', description: 'Synthetic test fixture only.' },
    serving: { amount: 100, unit: 'g', household: 'synthetic test amount', conversions: [] },
    nutrition: { basis: { amount: 100, unit: 'g', ediblePortion: true }, values: nutritionValues },
    per100g: values,
    source: { ...SOURCE, recordId: 'synthetic-record-' + (index + 1), edition: 'synthetic-test-v1' },
    provenance: { groups: {
      nutrition: { sourceId: SOURCE.id, sourceRecordId: 'synthetic-record-' + (index + 1), edition: 'synthetic-test-v1', method: 'Synthetic test-only nutrient values.' },
      serving: { sourceId: SOURCE.id, sourceRecordId: 'synthetic-record-' + (index + 1), edition: 'synthetic-test-v1', method: 'Synthetic test-only serving.' },
    } },
    review: { status: 'fixture-only' },
  };
}

function createSyntheticPlannerFixture() {
  const foods = [
    makeFood('rice-steamed', 0),
    makeFood('egg-boiled', 1, ['trứng']),
    makeFood('tofu-firm', 2, ['đậu nành']),
    makeFood('pumpkin', 3),
    makeFood('cabbage', 4),
    makeFood('chicken-breast', 5),
    makeFood('tilapia', 6, ['cá']),
  ];
  const catalog = {
    version: 'synthetic-test-catalog-v1',
    status: 'prototype',
    environmentScope: 'development-and-test-only',
    sources: [
      SOURCE,
      ALLERGEN_SOURCE,
      {
        id: 'synthetic-fixture-price',
        name: 'Synthetic test price fixture',
        kind: 'synthetic-fixture',
        rights: { redistributionStatus: 'permitted-for-tests' },
      },
    ],
    nutrientUnits: UNITS,
  };
  return { foods, catalog };
}

module.exports = { createSyntheticPlannerFixture };
