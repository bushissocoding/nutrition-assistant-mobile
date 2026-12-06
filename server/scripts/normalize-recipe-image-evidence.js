#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { sumSourceIngredientMass } = require('../src/services/nutrition-basis');
const { proposeIngredientCandidates } = require('../src/services/nutrition-evidence');

const ROOT = path.resolve(__dirname, '../..');
const PROTECTED_OUTPUTS = new Set([
  'database/data/Nutrition/vdd_mon_an.json',
  'database/data/Nutrition/vdd_mon_an.csv',
  'database/data/recipe/food_recipes.json',
  'database/data/ingredients/ingredients.json',
  'database/data/price/food_prices.json',
  'server/data/foods.json',
  'server/data/sources.json',
].map(file => path.resolve(ROOT, file).toLocaleLowerCase('en')));

function parseArgs(argv) {
  const args = { primary: null, alternate: null, output: null, overwrite: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--primary' && argv[index + 1]) args.primary = path.resolve(argv[++index]);
    else if (argument === '--alternate' && argv[index + 1]) args.alternate = path.resolve(argv[++index]);
    else if (argument === '--output' && argv[index + 1]) args.output = path.resolve(argv[++index]);
    else if (argument === '--overwrite') args.overwrite = true;
    else throw new Error(`Unknown or incomplete option: ${argument}`);
  }
  if (!args.primary || !args.alternate || !args.output) throw new Error('Specify --primary, --alternate, and --output paths.');
  if (args.primary === args.alternate || args.output === args.primary || args.output === args.alternate) {
    throw new Error('Primary, alternate, and output paths must be different.');
  }
  if (PROTECTED_OUTPUTS.has(args.output.toLocaleLowerCase('en'))) throw new Error('Normalized OCR evidence cannot overwrite a source dataset or active catalog.');
  if (!args.overwrite && fs.existsSync(args.output)) throw new Error('Output already exists; pass --overwrite to replace it.');
  return args;
}

function ocrScore(record) {
  const parsed = proposeIngredientCandidates(record?.ocr?.text || '');
  return {
    parsed,
    score: parsed.candidates.length * 10 - parsed.unparsedQuantityLines.length * 4
      + (Number.isFinite(record?.ocr?.confidence) ? record.ocr.confidence / 100 : 0),
  };
}

function normalizeEvidenceRecords(primaryRecords, alternateRecords) {
  if (!Array.isArray(primaryRecords) || !Array.isArray(alternateRecords) || primaryRecords.length !== alternateRecords.length) {
    throw new TypeError('Primary and alternate evidence must contain the same number of records.');
  }

  const normalized = [];
  for (let index = 0; index < primaryRecords.length; index += 1) {
    const primary = primaryRecords[index];
    const alternate = alternateRecords[index];
    for (const key of ['sourceRow', 'sourceCode', 'sourceRecordId', 'sourceImageUrl', 'sourceNutrientComponentsSha256']) {
      if (primary?.[key] !== alternate?.[key]) throw new Error(`Evidence row ${index + 1} has mismatched ${key}.`);
    }
    if (primary?.sourceImageSha256 !== alternate?.sourceImageSha256) throw new Error(`Evidence row ${index + 1} has mismatched source image hashes.`);

    const primaryScore = ocrScore(primary);
    const alternateScore = ocrScore(alternate);
    const selected = alternateScore.score > primaryScore.score ? alternate : primary;
    const secondary = selected === primary ? alternate : primary;
    const selectedScore = selected === primary ? primaryScore : alternateScore;
    const mass = selectedScore.parsed.unparsedQuantityLines.length
      ? { status: 'unresolved', amount: null, unit: 'g', reason: 'unparsed-quantity-lines' }
      : sumSourceIngredientMass(selectedScore.parsed.candidates);
    const completeInputMass = mass.status === 'resolved';

    normalized.push({
      ...selected,
      ocr: {
        ...selected.ocr,
        alternateRead: secondary.ocr ? {
          pageSegmentationMode: secondary.ocr.pageSegmentationMode ?? null,
          confidence: secondary.ocr.confidence ?? null,
          text: secondary.ocr.text || '',
        } : null,
      },
      ingredientCandidates: selectedScore.parsed.candidates,
      unparsedQuantityLines: selectedScore.parsed.unparsedQuantityLines,
      inputMassGrams: null,
      candidateInputMassGrams: completeInputMass ? mass.amount : null,
      candidateNutritionBasis: completeInputMass ? {
        status: 'candidate',
        amount: mass.amount,
        unit: 'g',
        kind: 'source-listed-input-total',
        reviewStatus: 'needs-manual-review',
      } : null,
      reviewStatus: selected.reviewStatus || 'needs-manual-review',
      selection: {
        selectedPageSegmentationMode: selected.ocr?.pageSegmentationMode ?? null,
        primaryScore: primaryScore.score,
        alternateScore: alternateScore.score,
      },
    });
  }
  return normalized;
}

function buildDocument(primary, alternate) {
  if (primary?.source?.nutritionSnapshotSha256 !== alternate?.source?.nutritionSnapshotSha256) {
    throw new Error('OCR evidence sets use different nutrition snapshots.');
  }
  const records = normalizeEvidenceRecords(primary?.records, alternate?.records);
  const candidateMasses = records.filter(record => record.candidateInputMassGrams !== null).length;
  return {
    schemaVersion: 1,
    createdOn: new Date().toISOString().slice(0, 10),
    status: 'ocr-evidence-needs-human-review',
    purpose: 'Review-only transcriptions. Candidate masses and normalized nutrient values are not active until ingredient lines are reviewed.',
    source: {
      ...primary.source,
      imageProcessing: 'Image bytes were processed in memory and not written to disk by the OCR tool.',
      textSelection: 'Per source row, selected the Tesseract page-segmentation result with more parsed ingredient lines, fewer unresolved quantity fragments, then higher confidence.',
      useScope: 'Course-project demo only; source attribution retained.',
    },
    counts: {
      selected: records.length,
      withImage: records.filter(record => record.sourceImageUrl).length,
      withOcrText: records.filter(record => record.ocr?.text).length,
      withIngredientCandidates: records.filter(record => record.ingredientCandidates.length).length,
      ingredientCandidates: records.reduce((total, record) => total + record.ingredientCandidates.length, 0),
      candidateInputMasses: candidateMasses,
      needsManualReview: records.length,
      errors: records.filter(record => record.error).length,
    },
    records,
  };
}

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const primary = JSON.parse(fs.readFileSync(args.primary, 'utf8'));
  const alternate = JSON.parse(fs.readFileSync(args.alternate, 'utf8'));
  const document = buildDocument(primary, alternate);
  fs.mkdirSync(path.dirname(args.output), { recursive: true });
  fs.writeFileSync(args.output, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ output: args.output, counts: document.counts }, null, 2)}\n`);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { buildDocument, normalizeEvidenceRecords, ocrScore, parseArgs };
