#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { auditNutrition, buildDatabaseCatalog, sha256 } = require('../src/services/database-nutrition');
const { createChangeReport } = require('../src/services/food-catalog');
const { parseArgs: validatePaths } = require('./import-food-catalog');

function main(args = process.argv.slice(2)) {
  try {
    const options = {};
    for (let index = 0; index < args.length; index++) {
      const key = args[index];
      if (!['--input', '--manifest', '--sources', '--previous', '--output', '--report'].includes(key) || !args[index + 1] || args[index + 1].startsWith('--')) throw new Error(`Unknown option or missing value: ${key}`);
      if (options[key.slice(2)]) throw new Error(`Repeated option: ${key}`);
      options[key.slice(2)] = args[++index];
    }
    if (!options.input) throw new Error('--input is required. Without --output, only audit counts are emitted.');
    const bytes = fs.readFileSync(options.input);
    if (!options.output) {
      if (options.report) throw new Error('--report requires --output; audit is written to stdout.');
      process.stdout.write(`${JSON.stringify({ inputSha256: sha256(bytes), activation: 'not-activated', audit: auditNutrition(JSON.parse(bytes)) }, null, 2)}\n`);
      return 0;
    }
    for (const key of ['manifest', 'sources', 'previous', 'report']) if (!options[key]) throw new Error(`--${key} is required when writing a candidate.`);
    validatePaths(['--input', options.input, '--sources', options.sources, '--previous', options.previous, '--output', options.output, '--report', options.report]);
    // Apply the same realpath/alias checks to the manifest as to source input.
    validatePaths(['--input', options.manifest, '--sources', options.sources, '--previous', options.previous, '--output', options.output, '--report', options.report]);
    const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
    const manifest = read(options.manifest);
    const sources = read(options.sources);
    const candidate = buildDatabaseCatalog(bytes, manifest, sources);
    const previous = read(options.previous);
    const report = createChangeReport(previous, candidate);
    if (candidate.version === previous.version) throw new Error('Candidate needs a new catalog version.');
    for (const { id } of report.updated) if (candidate.foods.find(food => food.id === id).version === previous.foods.find(food => food.id === id).version) throw new Error(`Changed record ${id} needs a new version.`);
    report.inputs = { nutrition: sha256(bytes), manifest: sha256(fs.readFileSync(options.manifest)), sources: sha256(fs.readFileSync(options.sources)) };
    // Never overwrite existing artifacts; active catalog promotion is a separate reviewed step.
    if (fs.existsSync(options.output) || fs.existsSync(options.report)) throw new Error('Candidate/report destinations must not already exist.');
    fs.writeFileSync(options.report, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
    try { fs.writeFileSync(options.output, `${JSON.stringify(candidate, null, 2)}\n`, { flag: 'wx' }); }
    catch (error) { fs.unlinkSync(options.report); throw error; }
    process.stdout.write(`${JSON.stringify({ candidate: path.resolve(options.output), report: path.resolve(options.report), activated: false })}\n`);
    return 0;
  } catch (error) { process.stderr.write(`${error.message}\n`); return 1; }
}
if (require.main === module) process.exitCode = main();
module.exports = { main };
