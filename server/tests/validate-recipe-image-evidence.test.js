const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { parseArgs } = require('../scripts/validate-recipe-image-evidence');

test('evidence validator requires a separate evidence file and supports full-coverage mode', () => {
  assert.throws(() => parseArgs([]), /--evidence/i);
  assert.throws(() => parseArgs(['--input', 'same.json', '--evidence', 'same.json']), /cannot be the nutrition source/i);
  const args = parseArgs(['--input', 'source.json', '--evidence', 'evidence.json', '--require-complete']);
  assert.equal(args.input, path.resolve('source.json'));
  assert.equal(args.evidence, path.resolve('evidence.json'));
  assert.equal(args.requireComplete, true);
});
