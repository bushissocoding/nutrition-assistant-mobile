const test = require('node:test');
const assert = require('node:assert/strict');
const { acceptedEvidence, assessFoodAllergens, canonicalizeAllergen } = require('../src/services/allergen-evidence');
const { AVOIDED_INGREDIENTS } = require('../../shared/domain/personalization.cjs');

const syntheticSource = { id: 'allergen-fixture', kind: 'synthetic-fixture' };
const syntheticCatalog = {
  status: 'development-snapshot',
  environmentScope: 'development-and-test-only',
  sources: [syntheticSource],
};
const syntheticFood = {
  id: 'synthetic-food',
  allergens: [],
  allergenEvidence: {
    status: 'synthetic-demo',
    crossContactStatus: 'synthetic-demo',
    coveredAllergens: ['eggs', 'peanuts'],
    contains: ['eggs'],
    mayContain: [],
    crossContactRisks: ['peanuts'],
    provenance: {
      sourceId: syntheticSource.id,
      sourceRecordId: 'synthetic-record',
      edition: 'fixture-v1',
      method: 'Synthetic test-only mapping.',
    },
  },
};

test('canonicalizes common Vietnamese and English allergy labels', () => {
  assert.equal(canonicalizeAllergen('TRỨNG'), 'eggs');
  assert.equal(canonicalizeAllergen('đậu phộng'), 'peanuts');
  assert.equal(canonicalizeAllergen('hải sản'), 'seafood');
  assert.equal(canonicalizeAllergen('pollen'), null);
});

test('the shared personalization ingredient labels can all be used as allergy selections', () => {
  for (const item of AVOIDED_INGREDIENTS) assert.ok(canonicalizeAllergen(item.label), item.label);
});

test('synthetic coverage distinguishes contains and cross-contact and is limited to development/test catalogs', () => {
  assert.equal(assessFoodAllergens(syntheticFood, ['eggs'], syntheticCatalog), 'blocked');
  assert.equal(assessFoodAllergens(syntheticFood, ['peanuts'], syntheticCatalog), 'blocked');
  assert.equal(assessFoodAllergens(syntheticFood, ['peanuts'], { ...syntheticCatalog, status: 'licensed' }), 'unknown');
  assert.equal(acceptedEvidence({ ...syntheticFood, allergenEvidence: { ...syntheticFood.allergenEvidence, crossContactStatus: 'unknown' } }, syntheticCatalog), null);
});

test('source-reviewed evidence requires registered source provenance, reviewer, date and cross-contact status', () => {
  const catalog = {
    status: 'licensed',
    sources: [{ id: 'label-source', kind: 'external', rights: { redistributionStatus: 'permitted' } }],
  };
  const food = {
    allergens: [],
    allergenEvidence: {
      status: 'source-verified',
      crossContactStatus: 'reviewed',
      coveredAllergens: ['eggs'],
      contains: [],
      mayContain: [],
      crossContactRisks: [],
      reviewedBy: 'qualified-reviewer',
      reviewedOn: '2026-12-01',
      provenance: {
        sourceId: 'label-source',
        sourceRecordId: 'label-record-1',
        edition: '2026-12',
        method: 'Reviewed ingredient and cross-contact declaration.',
      },
    },
  };
  assert.equal(assessFoodAllergens(food, ['eggs'], catalog), 'clear');
  assert.equal(assessFoodAllergens(food, ['peanuts'], catalog), 'unknown');
  assert.equal(assessFoodAllergens({ ...food, allergenEvidence: { ...food.allergenEvidence, crossContactStatus: 'unknown' } }, ['eggs'], catalog), 'unknown');
});
