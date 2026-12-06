#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createWorker } = require('tesseract.js');
const { proposeIngredientCandidates } = require('../src/services/nutrition-evidence');

const ROOT = path.resolve(__dirname, '../..');
const DEFAULT_INPUT = path.join(ROOT, 'database/data/Nutrition/vdd_mon_an.json');
const PROTECTED_OUTPUTS = new Set([
  DEFAULT_INPUT,
  path.join(ROOT, 'database/data/recipe/food_recipes.json'),
  path.join(ROOT, 'database/data/ingredients/ingredients.json'),
  path.join(ROOT, 'database/data/price/food_prices.json'),
  path.join(ROOT, 'server/data/foods.json'),
  path.join(ROOT, 'server/data/sources.json'),
].map(file => path.resolve(file).toLocaleLowerCase('en')));
const SOURCE_HOST = 'viendinhduong.vn';
const TESSERACT_VERSION = require('tesseract.js/package.json').version;
const LANGUAGE_MODEL = 'tessdata/4.0.0/vie.traineddata';

function parseArgs(argv) {
  const result = { input: DEFAULT_INPUT, codes: [], recordIds: [], sourceRows: [], all: false, output: null, overwrite: false, pageSegmentationMode: null };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--all') result.all = true;
    else if (argument === '--overwrite') result.overwrite = true;
    else if (argument === '--codes' && argv[index + 1]) {
      result.codes = argv[++index].split(',').map(code => code.trim()).filter(Boolean);
    } else if (argument === '--record-ids' && argv[index + 1]) {
      result.recordIds = argv[++index].split(',').map(id => id.trim()).filter(Boolean);
    } else if (argument === '--source-rows' && argv[index + 1]) {
      result.sourceRows = argv[++index].split(',').map(value => Number(value.trim()));
    } else if (argument === '--input' && argv[index + 1]) result.input = path.resolve(argv[++index]);
    else if (argument === '--output' && argv[index + 1]) result.output = path.resolve(argv[++index]);
    else if (argument === '--psm' && argv[index + 1]) {
      const mode = Number(argv[++index]);
      if (!Number.isInteger(mode) || mode < 0 || mode > 13) throw new Error('--psm must be a Tesseract page segmentation mode from 0 to 13.');
      result.pageSegmentationMode = mode;
    }
    else throw new Error(`Unknown or incomplete option: ${argument}`);
  }
  const selectionModes = [result.all, result.codes.length > 0, result.recordIds.length > 0, result.sourceRows.length > 0].filter(Boolean).length;
  if (selectionModes !== 1) throw new Error('Specify exactly one of --codes, --record-ids, --source-rows, or --all.');
  if (!result.output) throw new Error('Specify --output PATH so OCR evidence is written to a reviewable sidecar.');
  if (path.resolve(result.input) === path.resolve(result.output)) throw new Error('OCR output must not overwrite the nutrition source snapshot.');
  if (PROTECTED_OUTPUTS.has(path.resolve(result.output).toLocaleLowerCase('en'))) {
    throw new Error('OCR output cannot overwrite a source dataset, recipe, ingredient, price, or catalog file.');
  }
  if (!result.overwrite && fs.existsSync(result.output)) throw new Error('OCR output already exists; choose another path or pass --overwrite.');
  if (new Set(result.codes).size !== result.codes.length) throw new Error('--codes contains a duplicate source code.');
  if (new Set(result.recordIds).size !== result.recordIds.length) throw new Error('--record-ids contains a duplicate source record ID.');
  if (result.sourceRows.some(row => !Number.isSafeInteger(row) || row < 1)
    || new Set(result.sourceRows).size !== result.sourceRows.length) throw new Error('--source-rows must contain unique positive 1-based row numbers.');
  return result;
}

function selectRows(rows, { all, codes, recordIds = [], sourceRows = [] }) {
  if (!Array.isArray(rows)) throw new TypeError('Nutrition source rows must be an array.');
  if (all) return rows.map((row, index) => ({ row, index }));
  const selected = [];
  if (sourceRows.length) {
    for (const sourceRow of sourceRows) {
      if (sourceRow > rows.length) throw new Error(`Source row ${sourceRow} is outside the nutrition snapshot.`);
      selected.push({ row: rows[sourceRow - 1], index: sourceRow - 1 });
    }
    return selected;
  }
  if (recordIds.length) {
    for (const recordId of recordIds) {
      const matches = [];
      rows.forEach((row, index) => { if (String(row?._id || '') === recordId) matches.push({ row, index }); });
      if (matches.length !== 1) throw new Error(matches.length ? `Source record ID ${recordId} is duplicated.` : `Source record ID ${recordId} was not found.`);
      selected.push(matches[0]);
    }
    return selected;
  }
  for (const code of codes) {
    const matches = [];
    rows.forEach((row, index) => { if (String(row?.code || '') === code) matches.push({ row, index }); });
    if (matches.length !== 1) {
      throw new Error(matches.length ? `Source code ${code} is ambiguous; select by source record ID instead.` : `Source code ${code} was not found.`);
    }
    selected.push(matches[0]);
  }
  return selected;
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function imageUrlFor(row) {
  const reference = row?.image_url ?? row?.image;
  if (typeof reference !== 'string' || !reference.trim()) return null;
  const url = new URL(reference, `https://${SOURCE_HOST}`);
  if (url.protocol !== 'https:' || url.hostname !== SOURCE_HOST || !url.pathname.startsWith('/storage/app/uploads/public/')) {
    throw new Error('Image reference is outside the registered Institute image path.');
  }
  return url.toString();
}

async function fetchImage(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Image request failed with HTTP ${response.status}.`);
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().startsWith('image/')) throw new Error('Image URL did not return an image content type.');
  const imageBytes = Buffer.from(await response.arrayBuffer());
  if (imageBytes.length === 0 || imageBytes.length > 10 * 1024 * 1024) throw new Error('Image size is empty or exceeds the 10 MB processing limit.');
  return imageBytes;
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const sourceBytes = fs.readFileSync(args.input);
  const sourceRows = JSON.parse(sourceBytes.toString('utf8'));
  const selectedRows = selectRows(sourceRows, args);
  const worker = await createWorker('vie', 1, {
    cachePath: path.join(os.tmpdir(), 'nutrition-assistant-tesseract-cache'),
    langPath: 'https://tessdata.projectnaptha.com/4.0.0',
    logger: () => {},
  });
  worker.setParameters({
    preserve_interword_spaces: '1',
    ...(args.pageSegmentationMode !== null ? { tessedit_pageseg_mode: String(args.pageSegmentationMode) } : {}),
  });

  const imageOcrCache = new Map();
  const records = [];
  try {
    for (const { row, index } of selectedRows) {
      const record = {
        sourceCode: String(row?.code || ''),
        sourceRecordId: String(row?._id || ''),
        sourceRow: index + 1,
        name: String(row?.name_vi || row?.name_en || 'Chưa có tên'),
        sourceImageUrl: null,
        sourceImageSha256: null,
        sourceNutrientComponentsSha256: sha256(Buffer.from(JSON.stringify(row?.nutritional_components ?? null))),
        ocr: {
          engine: `tesseract.js@${TESSERACT_VERSION}`,
          language: 'vie',
          languageModel: LANGUAGE_MODEL,
          pageSegmentationMode: args.pageSegmentationMode,
          text: '',
          confidence: null,
          lines: [],
        },
        ingredients: [],
        ingredientCandidates: [],
        unparsedQuantityLines: [],
        inputMassGrams: null,
        cookedYieldGrams: null,
        nutritionBasis: null,
        reviewStatus: 'needs-manual-review',
        processedOn: new Date().toISOString().slice(0, 10),
      };

      try {
        record.sourceImageUrl = imageUrlFor(row);
      } catch (error) {
        record.error = String(error?.message || error).slice(0, 240);
      }
      if (record.error) {
        records.push(record);
        continue;
      }
      if (!record.sourceImageUrl) {
        record.error = 'source-image-missing';
        record.reviewStatus = 'missing-source-detail';
        records.push(record);
        continue;
      }
      try {
        let cachedOcr = imageOcrCache.get(record.sourceImageUrl);
        if (!cachedOcr) {
          const imageBytes = await fetchImage(record.sourceImageUrl);
          const sourceImageSha256 = sha256(imageBytes);
          const { data } = await worker.recognize(imageBytes);
          cachedOcr = {
            sourceImageSha256,
            ocr: {
              engine: `tesseract.js@${TESSERACT_VERSION}`,
              language: 'vie',
              languageModel: LANGUAGE_MODEL,
              pageSegmentationMode: args.pageSegmentationMode,
              text: String(data.text || '').trim(),
              confidence: Number.isFinite(data.confidence) ? Math.round(data.confidence * 10) / 10 : null,
              lines: (Array.isArray(data.lines) ? data.lines : []).map(line => ({
                text: String(line.text || '').trim(),
                confidence: Number.isFinite(line.confidence) ? Math.round(line.confidence * 10) / 10 : null,
              })).filter(line => line.text),
            },
          };
          imageOcrCache.set(record.sourceImageUrl, cachedOcr);
        }
        record.sourceImageSha256 = cachedOcr.sourceImageSha256;
        record.ocr = structuredClone(cachedOcr.ocr);
        const proposedIngredients = proposeIngredientCandidates(record.ocr.lines.length ? record.ocr.lines : record.ocr.text);
        record.ingredientCandidates = proposedIngredients.candidates;
        record.unparsedQuantityLines = proposedIngredients.unparsedQuantityLines;
        if (!record.ocr.text) record.error = 'ocr-returned-no-text';
      } catch (error) {
        record.error = String(error?.message || error).slice(0, 240);
      }
      records.push(record);
      if (records.length % 25 === 0 || records.length === selectedRows.length) {
        process.stdout.write(`Processed ${records.length}/${selectedRows.length} image records.\n`);
      }
    }
  } finally {
    await worker.terminate();
  }

  const document = {
    schemaVersion: 1,
    createdOn: new Date().toISOString().slice(0, 10),
    status: 'ocr-evidence-needs-human-review',
    source: {
      id: 'vietnam-nin-lookup-scrape',
      name: 'Viện Dinh dưỡng — công cụ tra cứu giá trị dinh dưỡng món ăn',
      url: 'https://viendinhduong.vn/vi/cong-cu-va-tien-ich/gia-tri-dinh-duong-mon-an',
      nutritionSnapshotSha256: sha256(sourceBytes),
      imageProcessing: 'Image bytes are processed in memory and not written to disk by this tool.',
      useScope: 'Course-project demo only; source attribution retained.',
    },
    counts: {
      selected: records.length,
      withImage: records.filter(record => record.sourceImageUrl).length,
      withOcrText: records.filter(record => record.ocr.text).length,
      needsManualReview: records.length,
      errors: records.filter(record => record.error).length,
    },
    records,
  };
  fs.mkdirSync(path.dirname(args.output), { recursive: true });
  fs.writeFileSync(args.output, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  process.stdout.write(`Wrote ${records.length} review-only OCR evidence records to ${args.output}.\n`);
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { imageUrlFor, parseArgs, selectRows };
