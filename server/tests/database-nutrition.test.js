const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { auditNutrition, buildDatabaseCatalog, componentValue, sha256 } = require('../src/services/database-nutrition');

function fixture() {
  const bytes = Buffer.from(JSON.stringify([{ _id: 'test-row', code: 'TEST-1', name_vi: 'Synthetic item', name_en: 'Synthetic item',
    nutritional_components: [{ key: 'nang-luong', unit_name: 'Kcal', amount: 0 }, { key: 'xo', unit_name: 'mg', amount: 2000 },
      { key: 'natri', unit_name: 'mg', amount: '' }] }]));
  const manifest = { schemaVersion: 1, inputSha256: sha256(bytes), sourceId: 'test-source', edition: 'test-1',
    accessedOn: '2026-01-01', version: 'test-2', basis: { amount: 100, unit: 'g', ediblePortion: true },
    basisEvidence: 'test-only basis statement', limitations: ['Synthetic test only'], records: {
      'TEST-1': { id: 'test-food', version: 'test-2', aliases: [], category: 'test', allergens: [], tags: [],
        preparation: { state: 'cooked', maturity: 'not-applicable' },
        serving: { amount: 100, unit: 'g', household: 'Test unit', conversions: [] },
        interpretationMethod: 'Test-only reviewed mapping', review: { status: 'approved', reviewedBy: 'test-reviewer', reviewedOn: '2026-01-02' } },
    } };
  const registry = { records: [{ id: 'test-source', name: 'Test source', kind: 'external', url: 'https://example.test/data',
    rights: { redistributionStatus: 'permitted', license: { name: 'Test-only grant' }, evidenceReference: 'test:grant',
      permittedActions: ['copy', 'transform', 'redistribute'], verifiedBy: 'test-verifier', verifiedOn: '2026-01-01',
      attribution: 'Test attribution', permittedEditions: ['test-1'], permittedInputSha256: [sha256(bytes)] } },
    { id: 'project-curated-labels', kind: 'internal' }, { id: 'project-estimated-portions', kind: 'internal' }] };
  return { bytes, manifest, registry };
}

test('maps only explicit units, retains zero/null and source references deterministically', () => {
  const { bytes, manifest, registry } = fixture();
  const catalog = buildDatabaseCatalog(bytes, manifest, registry);
  const food = catalog.foods[0];
  assert.equal(food.nutrition.values.energyKcal.value, 0);
  assert.equal(food.nutrition.values.fiberG.value, 2);
  assert.equal(food.nutrition.values.sodiumMg.value, null);
  assert.equal(food.nutrition.values.proteinG.value, null);
  assert.equal(food.nutrition.values.fiberG.originalUnit, 'mg');
  assert.match(food.nutrition.values.fiberG.sourceReference, /#\/0\/nutritional_components\/1$/);
  assert.equal(food.provenance.groups.serving.sourceId, 'project-estimated-portions');
  assert.equal(food.provenance.groups.nutrition.sourceId, 'test-source');
  assert.deepEqual(buildDatabaseCatalog(bytes, manifest, registry), catalog);
});

test('requires permission, exact authorized snapshot/edition, basis evidence and approved review', () => {
  for (const mutate of [
    f => { f.registry.records[0].rights.redistributionStatus = 'unconfirmed'; },
    f => { f.registry.records[0].rights.permittedActions = ['copy']; },
    f => { f.registry.records[0].rights.evidenceReference = null; },
    f => { f.registry.records[0].rights.permittedEditions = ['other']; },
    f => { f.registry.records[0].rights.permittedInputSha256 = []; },
    f => { f.manifest.inputSha256 = 'bad'; },
    f => { f.manifest.basis = { amount: 1, unit: 'serving' }; },
    f => { f.manifest.basisEvidence = null; },
    f => { f.manifest.records['TEST-1'].review.status = 'pending-review'; },
    f => { f.manifest.records['TEST-1'].preparation = null; },
  ]) {
    const f = fixture(); mutate(f);
    assert.throws(() => buildDatabaseCatalog(f.bytes, f.manifest, f.registry));
  }
});

test('rejects invalid amounts, unsupported units and out-of-range values', () => {
  for (const component of [
    { amount: '2', unit_name: 'g' }, { amount: -1, unit_name: 'g' },
    { amount: 2, unit_name: 'ml' }, { amount: 101, unit_name: 'g' },
    { amount: Infinity, unit_name: 'g' },
  ]) assert.throws(() => componentValue(component, 'fiberG'));
  assert.equal(componentValue({ amount: 1000000, unit_name: 'μg' }, 'fiberG').value, 1);
});

test('audit flags duplicates, blank values and unmapped components without exporting source values', () => {
  const { bytes } = fixture();
  const rows = JSON.parse(bytes);
  rows[0].nutritional_components.push({ key: 'unmapped-test', unit_name: 'g', amount: 'bad' });
  rows.push(structuredClone(rows[0]));
  const report = auditNutrition(rows);
  assert.equal(report.duplicateIds, 1);
  assert.equal(report.duplicateCodes, 1);
  assert.ok(report.issues.some(issue => issue.rowIndex === 1 && issue.field === '_id'));
  assert.equal(report.blankAmounts, 2);
  assert.equal(report.invalidAmounts, 2);
  assert.equal(report.unmappedComponentKeys['unmapped-test'], 2);
  assert.equal(JSON.stringify(report).includes('Synthetic item'), false);
});

test('duplicate nutrient aliases and unreviewed components cannot be silently merged/dropped', () => {
  for (const key of ['carbohydrate', 'nang-luong']) {
    const f = fixture(); const rows = JSON.parse(f.bytes);
    rows[0].nutritional_components.push({ key, amount: 1, unit_name: 'Kcal' });
    f.bytes = Buffer.from(JSON.stringify(rows)); f.manifest.inputSha256 = sha256(f.bytes);
    f.registry.records[0].rights.permittedInputSha256 = [sha256(f.bytes)];
    assert.throws(() => buildDatabaseCatalog(f.bytes, f.manifest, f.registry), /Unmapped|duplicate/);
  }
});

test('CLI rejects unapproved input without creating catalog/report and never promotes active data', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'database-candidate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const f = fixture(); f.registry.records[0].rights.redistributionStatus = 'unconfirmed';
  const files = Object.fromEntries(['input', 'manifest', 'sources', 'previous', 'output', 'report'].map(key => [key, path.join(dir, key + '.json')]));
  fs.writeFileSync(files.input, f.bytes);
  fs.writeFileSync(files.manifest, JSON.stringify(f.manifest));
  fs.writeFileSync(files.sources, JSON.stringify(f.registry));
  fs.writeFileSync(files.previous, JSON.stringify({ version: 'old', foods: [] }));
  const script = path.join(__dirname, '../scripts/prepare-database-catalog.js');
  const args = Object.entries(files).flatMap(([key, file]) => ['--' + key, file]);
  let result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 1); assert.match(result.stderr, /permission/);
  assert.equal(fs.existsSync(files.output), false); assert.equal(fs.existsSync(files.report), false);
  f.registry.records[0].rights.redistributionStatus = 'permitted';
  fs.writeFileSync(files.sources, JSON.stringify(f.registry));
  result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).activated, false);
  assert.equal(JSON.parse(fs.readFileSync(files.report)).inputs.nutrition, sha256(f.bytes));
  result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 1); assert.match(result.stderr, /already exist/);
});

test('CSV inventory counts quoted multiline records and omits rating user values', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'database-inventory-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'ratings.csv'), '\ufeffuserId,description\nprivate-test-id,"line one\nline two"\n');
  const result = spawnSync('python3', [path.join(__dirname, '../scripts/audit-database.py'), '--root', dir], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).files[0].records, 1);
  assert.equal(JSON.parse(result.stdout).files[0].malformedRows, 0);
  assert.equal(result.stdout.includes('private-test-id'), false);
});
