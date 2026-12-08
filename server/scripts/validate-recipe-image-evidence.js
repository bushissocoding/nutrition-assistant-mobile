#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { validateNutritionEvidenceDataset } = require('../src/services/nutrition-evidence');

const ROOT = path.resolve(__dirname, '../..');

function parseArgs(argv) {
  const result = {
    input: path.join(ROOT, 'database/data/Nutrition/vdd_mon_an.json'),
    evidence: null,
    requireComplete: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--require-complete') result.requireComplete = true;
    else if (argument === '--input' && argv[index + 1]) result.input = path.resolve(argv[++index]);
    else if (argument === '--evidence' && argv[index + 1]) result.evidence = path.resolve(argv[++index]);
    else throw new Error(`Unknown or incomplete option: ${argument}`);
  }
  if (!result.evidence) throw new Error('Specify --evidence PATH.');
  if (path.resolve(result.input) === path.resolve(result.evidence)) throw new Error('Evidence output cannot be the nutrition source snapshot.');
  return result;
}

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const sourceBytes = fs.readFileSync(args.input);
  const sourceRows = JSON.parse(sourceBytes.toString('utf8'));
  const evidenceDocument = JSON.parse(fs.readFileSync(args.evidence, 'utf8'));
  const result = validateNutritionEvidenceDataset(sourceRows, evidenceDocument, {
    sourceBytes,
    requireComplete: args.requireComplete,
  });
  process.stdout.write(`${JSON.stringify({ ...result, evidenceFile: args.evidence }, null, 2)}\n`);
  if (!result.valid) process.exitCode = 1;
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { parseArgs };
