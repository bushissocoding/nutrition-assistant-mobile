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
  const args = { primary: null, alternates: [], output: null, overwrite: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--primary' && argv[index + 1]) args.primary = path.resolve(argv[++index]);
    else if (argument === '--alternate' && argv[index + 1]) args.alternates.push(path.resolve(argv[++index]));
    else if (argument === '--output' && argv[index + 1]) args.output = path.resolve(argv[++index]);
    else if (argument === '--overwrite') args.overwrite = true;
    else throw new Error(`Unknown or incomplete option: ${argument}`);
  }
  if (!args.primary || args.alternates.length === 0 || !args.output) throw new Error('Specify --primary, at least one --alternate, and --output paths.');
  const inputPaths = [args.primary, ...args.alternates];
  if (new Set(inputPaths).size !== inputPaths.length || inputPaths.includes(args.output)) {
    throw new Error('Primary, alternate, and output paths must be different.');
  }
  if (PROTECTED_OUTPUTS.has(args.output.toLocaleLowerCase('en'))) throw new Error('Normalized OCR evidence cannot overwrite a source dataset or active catalog.');
  if (!args.overwrite && fs.existsSync(args.output)) throw new Error('Output already exists; pass --overwrite to replace it.');
  return args;
}

function ocrScore(record) {
  const parsed = proposeIngredientCandidates(record?.ocr?.text || '');
  const hasText = typeof record?.ocr?.text === 'string' && record.ocr.text.trim().length > 0;
  const tableEnergyValues = parsed.candidates.map(candidate => candidate.sourceEnergyKcal);
  const sourceEnergy = Number(record?.sourceEnergyKcalTotal);
  const energyMatchRatio = parsed.candidates.length > 0 && tableEnergyValues.every(Number.isFinite)
    && Number.isFinite(sourceEnergy) && sourceEnergy > 0
    ? Math.abs(tableEnergyValues.reduce((total, value) => total + value, 0) - sourceEnergy) / sourceEnergy
    : null;
  return {
    parsed,
    score: parsed.candidates.length * 10 - parsed.unparsedQuantityLines.length * 4
      - (energyMatchRatio !== null && energyMatchRatio > 0.1 ? 100 : 0)
      + (hasText ? 1 : -100)
      + parsed.candidates.filter(candidate => !candidate.unitInferred).length * 0.5
      + (Number.isFinite(record?.ocr?.confidence) ? record.ocr.confidence / 100 : 0),
    energyMatchRatio,
  };
}

function normalizeEvidenceRecords(primaryRecords, ...alternateRecordSets) {
  const recordSets = [primaryRecords, ...alternateRecordSets];
  if (recordSets.length < 2 || recordSets.some(records => !Array.isArray(records))
    || recordSets.some(records => records.length !== primaryRecords.length)) {
    throw new TypeError('Every OCR read must contain the same number of evidence records.');
  }

  const normalized = [];
  for (let index = 0; index < primaryRecords.length; index += 1) {
    const reads = recordSets.map(records => records[index]);
    const reference = reads[0];
    for (const candidate of reads.slice(1)) {
      for (const key of ['sourceRow', 'sourceCode', 'sourceRecordId', 'sourceImageUrl', 'sourceNutrientComponentsSha256']) {
        if (reference?.[key] !== candidate?.[key]) throw new Error(`Evidence row ${index + 1} has mismatched ${key}.`);
      }
      if (reference?.sourceImageSha256 !== candidate?.sourceImageSha256) {
        throw new Error(`Evidence row ${index + 1} has mismatched sourceImageSha256.`);
      }
    }

    const scoredReads = reads.map(record => ({ record, ...ocrScore(record) }))
      .sort((left, right) => right.score - left.score);
    const selected = scoredReads[0].record;
    const selectedScore = scoredReads[0];
    const secondaryReads = scoredReads.slice(1);
    const mass = selectedScore.parsed.unparsedQuantityLines.length
      ? { status: 'unresolved', amount: null, unit: 'g', reason: 'unparsed-quantity-lines' }
      : sumSourceIngredientMass(selectedScore.parsed.candidates);
    const completeInputMass = mass.status === 'resolved';

    normalized.push({
      ...selected,
      ocr: {
        ...selected.ocr,
        alternateRead: secondaryReads[0]?.record.ocr ? {
          pageSegmentationMode: secondaryReads[0].record.ocr.pageSegmentationMode ?? null,
          confidence: secondaryReads[0].record.ocr.confidence ?? null,
          text: secondaryReads[0].record.ocr.text || '',
        } : null,
        alternateReads: secondaryReads.map(({ record }) => ({
          pageSegmentationMode: record.ocr?.pageSegmentationMode ?? null,
          confidence: record.ocr?.confidence ?? null,
          text: record.ocr?.text || '',
        })),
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
        reads: scoredReads.map(({ record, score, parsed, energyMatchRatio }) => ({
          pageSegmentationMode: record.ocr?.pageSegmentationMode ?? null,
          score,
          candidateCount: parsed.candidates.length,
          unresolvedLineCount: parsed.unparsedQuantityLines.length,
          energyMatchRatio,
        })),
      },
    });
  }
  return normalized;
}

function buildDocument(primary, ...alternates) {
  if (alternates.length === 0 || alternates.some(alternate => primary?.source?.nutritionSnapshotSha256 !== alternate?.source?.nutritionSnapshotSha256)) {
    throw new Error('OCR evidence sets use different nutrition snapshots.');
  }
  const records = normalizeEvidenceRecords(primary?.records, ...alternates.map(alternate => alternate?.records));
  const candidateMasses = records.filter(record => record.candidateInputMassGrams !== null).length;
  return {
    schemaVersion: 1,
    createdOn: new Date().toISOString().slice(0, 10),
    status: 'ocr-evidence-needs-human-review',
    purpose: 'Review-only transcriptions. Candidate masses and normalized nutrient values are not active until ingredient lines are reviewed.',
    source: {
      ...primary.source,
      imageProcessing: 'Image bytes were processed in memory and not written to disk by the OCR tool.',
      textSelection: 'Per source row, selected among the supplied Tesseract page-segmentation reads by parsed ingredient rows, unresolved quantity fragments, component-energy agreement with the linked source total, and OCR confidence.',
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
  const alternates = args.alternates.map(file => JSON.parse(fs.readFileSync(file, 'utf8')));
  const nutritionRows = JSON.parse(fs.readFileSync(path.join(ROOT, 'database/data/Nutrition/vdd_mon_an.json'), 'utf8'));
  const energyByCode = new Map(nutritionRows.map(row => [row.code, row.total_energy]));
  for (const record of [primary, ...alternates].flatMap(document => document.records || [])) {
    record.sourceEnergyKcalTotal = energyByCode.get(record.sourceCode) ?? null;
  }
  const document = buildDocument(primary, ...alternates);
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
