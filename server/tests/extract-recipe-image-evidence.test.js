const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const {
  imageUrlFor,
  parseArgs,
  selectRows,
} = require('../scripts/extract-recipe-image-evidence');

test('OCR CLI requires an explicit code selection or explicit all-record mode and output path', () => {
  const output = path.join(os.tmpdir(), `nutrition-evidence-${process.pid}.json`);

  assert.throws(() => parseArgs(['--output', output]), /specify exactly one of/i);
  assert.throws(() => parseArgs(['--codes', 'VPF-1', '--all', '--output', output]), /specify exactly one of/i);
  assert.throws(() => parseArgs(['--codes', 'VPF-1']), /--output/i);
  assert.deepEqual(parseArgs(['--codes', 'VPF-1,VPF-2', '--output', output]).codes, ['VPF-1', 'VPF-2']);
  assert.deepEqual(parseArgs(['--record-ids', 'row-1,row-2', '--output', output]).recordIds, ['row-1', 'row-2']);
  assert.deepEqual(parseArgs(['--source-rows', '500,501', '--output', output]).sourceRows, [500, 501]);
  assert.equal(parseArgs(['--all', '--output', output]).all, true);
  assert.equal(parseArgs(['--all', '--psm', '6', '--output', output]).pageSegmentationMode, 6);
  assert.throws(() => parseArgs(['--all', '--psm', '99', '--output', output]), /--psm/i);
});

test('OCR CLI prevents overwriting the nutrition snapshot and existing output by default', () => {
  assert.throws(() => parseArgs(['--all', '--input', 'same.json', '--output', 'same.json']), /must not overwrite/i);
  assert.throws(() => parseArgs(['--all', '--output', path.resolve('database/data/recipe/food_recipes.json'), '--overwrite']), /cannot overwrite/i);
  assert.throws(() => parseArgs(['--all', '--output', __filename]), /already exists/i);
  assert.equal(parseArgs(['--all', '--output', __filename, '--overwrite']).overwrite, true);
});

test('source code selection rejects missing and ambiguous IDs instead of silently selecting a row', () => {
  const rows = [{ code: 'ONE', _id: 'row-1' }, { code: 'DUP', _id: 'row-2' }, { code: 'DUP', _id: 'row-3' }];

  assert.deepEqual(selectRows(rows, { all: false, codes: ['ONE'] }), [{ row: rows[0], index: 0 }]);
  assert.deepEqual(selectRows(rows, { all: false, codes: [], recordIds: ['row-3'] }), [{ row: rows[2], index: 2 }]);
  assert.deepEqual(selectRows(rows, { all: false, sourceRows: [2, 3] }), [
    { row: rows[1], index: 1 }, { row: rows[2], index: 2 },
  ]);
  assert.throws(() => selectRows(rows, { all: false, codes: ['MISSING'] }), /not found/i);
  assert.throws(() => selectRows(rows, { all: false, codes: ['DUP'] }), /ambiguous/i);
  assert.throws(() => selectRows(rows, { all: false, recordIds: ['missing'] }), /not found/i);
  assert.throws(() => selectRows(rows, { all: false, sourceRows: [4] }), /outside the nutrition snapshot/i);
  assert.equal(selectRows(rows, { all: true, codes: [] }).length, 3);
});

test('OCR image fetch is limited to the registered HTTPS upload host and path', () => {
  assert.equal(
    imageUrlFor({ image: '/storage/app/uploads/public/2025/01/01/meal.webp' }),
    'https://viendinhduong.vn/storage/app/uploads/public/2025/01/01/meal.webp',
  );
  for (const image of [
    'http://viendinhduong.vn/storage/app/uploads/public/meal.webp',
    'https://attacker.test/storage/app/uploads/public/meal.webp',
    'https://viendinhduong.vn/other/path/meal.webp',
  ]) {
    assert.throws(() => imageUrlFor({ image }), /outside the registered Institute image path/i);
  }
  assert.equal(imageUrlFor({ image: null }), null);
});
