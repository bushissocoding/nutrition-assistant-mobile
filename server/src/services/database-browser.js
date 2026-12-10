const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { foldVietnamese, rankSearchMatches } = require('../../../shared/domain/search-ranking.cjs');
const { classifyFoodMeasurement } = require('./food-measurement');
const { normalizeImageCrop } = require('./food-image-crop');
const { buildIngredientCatalog, ingredientId, isLiquidMilk, normalizeIngredientName } = require('./ingredient-catalog');
const { canonicalizeList } = require('./allergen-evidence');
const {
  isEstimatedBasis,
  isVerifiedBasis,
  normalizeNutrientsToPer100g,
  normalizeNutrientsToPer100gForDemo,
} = require('./nutrition-basis');
const { validateNutritionEvidenceDataset } = require('./nutrition-evidence');
const { estimateRecipeMass, liquidDensityEstimate } = require('./recipe-mass-estimator');
const { generateRecipeCookingDraft } = require('./recipe-cooking-generator');
const { classifyRecipeRoles } = require('../../../shared/domain/meal-roles.cjs');

const DEFAULT_DATA_DIRECTORY = path.resolve(__dirname, '../../..', 'database/data');
const NUTRITION_EVIDENCE_PATH = 'Nutrition/vdd_recipe_image_evidence.json';
const NIN_URL = 'https://chuyentrang.viendinhduong.vn/viewfilenew/vi/thu-vien-sach-chuyen-nganh/189/1.html';
const WINMART_URL = 'https://winmart.vn/';
const NIN_LOOKUP_URL = 'https://viendinhduong.vn/vi/cong-cu-va-tien-ich/gia-tri-dinh-duong-thuc-pham';
const NIN_IMAGE_PREFIX = '/storage/app/uploads/public/';
const CORE_NUTRIENTS = Object.freeze({
  energyKcal: { sourceKeys: ['nang-luong', 'energy'], unit: 'kcal', max: 1000 },
  proteinG: { sourceKeys: ['chat-dam', 'protein'], unit: 'g', max: 100 },
  fatG: { sourceKeys: ['chat-beo', 'lipid', 'fat'], unit: 'g', max: 100 },
  carbohydrateG: { sourceKeys: ['chat-bot-duong', 'carbohydrate', 'glucid', 'carbglucid'], unit: 'g', max: 100 },
  fiberG: { sourceKeys: ['xo', 'chat-xo', 'fiber'], unit: 'g', max: 100 },
  sodiumMg: { sourceKeys: ['natri', 'sodium'], unit: 'mg', max: 100000 },
});
const CORE_NUTRIENT_KEYS = Object.freeze(Object.keys(CORE_NUTRIENTS));
const NUTRIENT_UNITS = Object.freeze(Object.fromEntries(Object.entries(CORE_NUTRIENTS).map(([key, spec]) => [key, spec.unit])));
const FOOD_PAGE_SIZE = 30;
function sha256(bytes) {
  const text = Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes);
  return createHash('sha256').update(text.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

function safeNinImageUrl(value) {
  if (typeof value !== 'string' || !value.startsWith(NIN_IMAGE_PREFIX) || value.startsWith('//') || value.includes('\\')) return null;
  try {
    const url = new URL(value, NIN_LOOKUP_URL);
    if (url.origin !== new URL(NIN_LOOKUP_URL).origin || !url.pathname.startsWith(NIN_IMAGE_PREFIX)) return null;
    return url.href;
  } catch {
    return null;
  }
}

function parseCsv(bytes) {
  const input = Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes);
  const source = input.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some(value => value !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (quoted) throw new Error('CSV input ends inside a quoted field.');
  if (field.length || row.length) {
    row.push(field);
    if (row.some(value => value !== '')) rows.push(row);
  }
  if (!rows.length) return [];
  const headers = rows.shift().map(header => header.trim());
  if (headers.some(header => !header)) throw new Error('CSV input has an empty header.');
  return rows.map((values, index) => {
    if (values.length !== headers.length) throw new Error(`CSV row ${index + 2} has ${values.length} fields; expected ${headers.length}.`);
    return Object.fromEntries(headers.map((header, column) => [header, values[column]]));
  });
}

function normalizeSearch(value) {
  return foldVietnamese(value);
}

function numberOrNull(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function resolvePortionPriceSummary(ref, grams) {
  if (!ref || !Number.isFinite(grams) || grams <= 0) return null;
  const baseAmount = Number.isFinite(ref.packageAmount) && ref.packageAmount > 0 ? ref.packageAmount : 100;
  const estimate = ref.priceEstimateRangeVnd;
  if (Number.isFinite(estimate?.lowVnd) && Number.isFinite(estimate?.highVnd)) {
    const lowPer100 = (estimate.lowVnd / baseAmount) * 100;
    const highPer100 = (estimate.highVnd / baseAmount) * 100;
    const midpointPer100 = (lowPer100 + highPer100) / 2;
    return {
      lowVnd: Math.round((lowPer100 * grams) / 100),
      midpointVnd: Math.round((midpointPer100 * grams) / 100),
      highVnd: Math.round((highPer100 * grams) / 100),
      unit: 'VND',
      budgetEligible: Boolean(ref.budgetEligible),
      estimateType: 'category-range-midpoint',
    };
  }
  const per100 = Number.isFinite(ref.pricePer100BaseUnitsVnd)
    ? ref.pricePer100BaseUnitsVnd
    : Number.isFinite(ref.budgetPriceVnd)
      ? ref.budgetPriceVnd
      : Number.isFinite(ref.effectivePriceVnd)
        ? (ref.effectivePriceVnd / baseAmount) * 100
        : null;
  if (!Number.isFinite(per100) || per100 < 0) return null;
  const amount = Math.round((per100 * grams) / 100);
  return {
    lowVnd: amount,
    midpointVnd: amount,
    highVnd: amount,
    unit: 'VND',
    budgetEligible: Boolean(ref.budgetEligible),
    estimateType: 'observed-reference',
  };
}

function getPrototypeBudgetPrice(record) {
  const range = record?.priceEstimateRangeVnd;
  if (record?.priceKind !== 'category-estimate' || !range
    || !Number.isSafeInteger(range.lowVnd) || !Number.isSafeInteger(range.highVnd)
    || range.lowVnd < 0 || range.highVnd < range.lowVnd
    || record.packageAmount !== 100 || !['g', 'ml'].includes(record.packageBaseUnit)) return null;
  const midpoint = (range.lowVnd + range.highVnd) / 2;
  return Math.round(midpoint / 500) * 500;
}

function mapSnapshotNutrition(components, sourceReference) {
  const values = {};
  const warnings = [];
  for (const [nutrientKey, spec] of Object.entries(CORE_NUTRIENTS)) {
    const matches = (Array.isArray(components) ? components : []).filter(component => spec.sourceKeys.includes(component?.key));
    if (matches.length !== 1) {
      const reason = matches.length > 1 ? 'Multiple source components map to this nutrient.' : 'Component is absent from the source record.';
      values[nutrientKey] = { value: null, unit: spec.unit, status: 'missing', reason };
      if (matches.length > 1) warnings.push(nutrientKey);
      continue;
    }

    const component = matches[0];
    const raw = component.amount;
    const unit = component.unit_name === 'Kcal' ? 'kcal' : component.unit_name;
    const factors = {
      g: { g: 1, mg: 1000 },
      mg: { mg: 1, g: 0.001 },
      '\u03bcg': { g: 1e-6, mg: 0.001 },
      '\u00b5g': { g: 1e-6, mg: 0.001 },
      ug: { g: 1e-6, mg: 0.001 },
      kcal: { kcal: 1 },
    };
    const factor = factors[unit]?.[spec.unit];
    if (raw === null || raw === undefined || raw === '') {
      values[nutrientKey] = { value: null, unit: spec.unit, status: 'missing', reason: 'Source component is blank or null.' };
    } else if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || factor === undefined) {
      values[nutrientKey] = { value: null, unit: spec.unit, status: 'missing', reason: 'Source amount or unit did not pass the supported range check.' };
      warnings.push(nutrientKey);
    } else {
      values[nutrientKey] = {
        value: raw * factor,
        unit: spec.unit,
        status: 'reported',
        sourceReference,
        originalUnit: component.unit_name,
      };
    }
  }
  return { values, warnings };
}

function readNutritionEvidence(dataDirectory, nutritionBytes, nutritionRows, suppliedDocument) {
  let document = suppliedDocument;
  if (document === undefined) {
    const evidencePath = path.join(dataDirectory, NUTRITION_EVIDENCE_PATH);
    if (!fs.existsSync(evidencePath)) return new Map();
    document = JSON.parse(fs.readFileSync(evidencePath, 'utf8'));
  }
  if (!document) return new Map();

  const validation = validateNutritionEvidenceDataset(nutritionRows, document, { sourceBytes: nutritionBytes });
  if (!validation.valid) throw new Error(`Nutrition image evidence is invalid: ${validation.errors.join(' ')}`);
  return new Map(document.records.map(record => [record.sourceRow, record]));
}

function plannerProjection(values, basis) {
  if (!isVerifiedBasis(basis) && !isEstimatedBasis(basis)) return null;
  try {
    const rawValues = Object.fromEntries(CORE_NUTRIENT_KEYS.map(key => [key, values[key]?.value ?? null]));
    const per100g = isEstimatedBasis(basis)
      ? normalizeNutrientsToPer100gForDemo(rawValues, basis)
      : normalizeNutrientsToPer100g(rawValues, basis);
    const outsideRange = CORE_NUTRIENT_KEYS.some(key => per100g[key] !== null
      && per100g[key] > CORE_NUTRIENTS[key].max);
    return outsideRange ? null : per100g;
  } catch {
    return null;
  }
}

function estimatedRecipeBasis(recipe) {
  const accounting = recipe?.massAccounting;
  if (!accounting || accounting.status !== 'estimated') return null;
  if (!isEstimatedBasis(accounting.basis)
    || accounting.kind !== accounting.basis.kind
    || accounting.method !== accounting.basis.method
    || !Number.isFinite(accounting.estimatedPreparedMassGrams)) {
    throw new Error(`Recipe ${recipe.id || '(unknown)'} has malformed estimated mass accounting.`);
  }
  const recalculated = estimateRecipeMass(recipe).estimatedPreparedMassGrams;
  if (Math.abs(recalculated - accounting.estimatedPreparedMassGrams) > 0.01
    || Math.abs(recalculated - accounting.basis.amount) > 0.01) {
    throw new Error(`Recipe ${recipe.id || '(unknown)'} estimated mass does not match its ingredient list.`);
  }
  return accounting.basis;
}

function readBytes(dataDirectory, relativePath) {
  return fs.readFileSync(path.join(dataDirectory, relativePath));
}

function readCsv(dataDirectory, relativePath) {
  const bytes = readBytes(dataDirectory, relativePath);
  return { bytes, rows: parseCsv(bytes) };
}

function createSource(id, name, url, snapshot, file, notes) {
  return { id, name, url, snapshot, file, notes };
}

function readNutritionLinkedDataset(dataDirectory, relativePath, nutritionSnapshot) {
  const bytes = readBytes(dataDirectory, relativePath);
  const document = JSON.parse(bytes.toString('utf8'));
  if (document?.schemaVersion !== 1 || !Array.isArray(document.records)) {
    throw new Error(`${relativePath} must be a version 1 aligned dataset with a records array.`);
  }
  if (document.nutritionSnapshot !== nutritionSnapshot) {
    throw new Error(`${relativePath} uses a different nutrition snapshot. Rebuild aligned food data.`);
  }
  return { bytes, document };
}

function readFileSignature(filePath) {
  try {
    const stat = fs.statSync(filePath);
    return `${stat.mtimeMs}:${stat.size}`;
  } catch {
    return null;
  }
}

function loadOptionalFoodImageCrops(dataDirectory, nutritionSnapshot) {
  const filePath = path.join(dataDirectory, 'Nutrition/food_image_crops.json');
  if (!fs.existsSync(filePath)) return new Map();
  const bytes = fs.readFileSync(filePath);
  const document = JSON.parse(bytes.toString('utf8'));
  if (document?.schemaVersion !== 1 || !document.crops || typeof document.crops !== 'object' || Array.isArray(document.crops)) {
    throw new Error('Nutrition/food_image_crops.json must be a version 1 crop manifest with a crops object.');
  }
  if (document.nutritionSnapshot !== nutritionSnapshot) {
    throw new Error('Nutrition/food_image_crops.json uses a different nutrition snapshot. Rebuild food image crops.');
  }
  const map = new Map();
  for (const [pathname, rawCrop] of Object.entries(document.crops)) {
    const normalized = normalizeImageCrop(rawCrop);
    if (normalized) map.set(pathname, normalized);
  }
  return map;
}

function lookupImageCrop(imageUrl, imageCropsByPath) {
  if (typeof imageUrl !== 'string' || !imageUrl || !(imageCropsByPath instanceof Map)) return null;
  try {
    return imageCropsByPath.get(new URL(imageUrl).pathname) || null;
  } catch {
    return null;
  }
}

function readGeneratedDataset(dataDirectory, relativePath, nutritionSnapshot) {
  const bytes = readBytes(dataDirectory, relativePath);
  const document = JSON.parse(bytes.toString('utf8'));
  if (document?.schemaVersion !== 1 || !Array.isArray(document.records)) {
    throw new Error(`${relativePath} must be a version 1 generated dataset with a records array.`);
  }
  if (document.nutritionSnapshot !== nutritionSnapshot) {
    throw new Error(`${relativePath} was generated from a different nutrition snapshot. Regenerate aligned food data.`);
  }
  return { bytes, document };
}

function validateAlignedRecords(records, nutrition, label, { onePerFood = false } = {}) {
  const validFoodIds = new Set(nutrition.map(food => food.id.replace(/^nin-/, '')));
  const seenIds = new Set();
  const coveredFoodIds = new Set();
  for (const record of records) {
    if (!record?.id || seenIds.has(record.id)) throw new Error(`${label} contains a missing or duplicate record ID.`);
    seenIds.add(record.id);
    const foodId = String(record.nutritionFoodId || '').replace(/^vietnam-nin:/, '');
    if (!validFoodIds.has(foodId)) throw new Error(`${label} record ${record.id} points to an unknown nutrition food.`);
    coveredFoodIds.add(foodId);
  }
  if (onePerFood && coveredFoodIds.size !== nutrition.length) {
    throw new Error(`${label} does not include every nutrition food record.`);
  }
}

function loadDatabaseBrowser({ dataDirectory = DEFAULT_DATA_DIRECTORY, nutritionEvidenceDocument } = {}) {
  const nutritionBytes = readBytes(dataDirectory, 'Nutrition/vdd_mon_an.json');
  const nutritionRows = JSON.parse(nutritionBytes.toString('utf8'));
  if (!Array.isArray(nutritionRows)) throw new Error('Nutrition snapshot must contain an array.');
  const nutritionEvidenceBySourceRow = readNutritionEvidence(
    dataDirectory, nutritionBytes, nutritionRows, nutritionEvidenceDocument,
  );

  const allergenEvidenceBytes = readBytes(dataDirectory, 'fixtures/synthetic-allergen-evidence.json');
  const allergenEvidenceDocument = JSON.parse(allergenEvidenceBytes.toString('utf8'));
  const supportedAllergens = canonicalizeList(allergenEvidenceDocument.supportedAllergens);
  const allergenEvidenceRecords = allergenEvidenceDocument.records && typeof allergenEvidenceDocument.records === 'object'
    && !Array.isArray(allergenEvidenceDocument.records)
    ? Object.entries(allergenEvidenceDocument.records).map(([recordId, row]) => ({ recordId, ...row }))
    : allergenEvidenceDocument.records;
  if (allergenEvidenceDocument.schemaVersion !== 1
    || allergenEvidenceDocument.status !== 'synthetic-demo-only'
    || allergenEvidenceDocument.environmentScope !== 'development-and-test-only'
    || typeof allergenEvidenceDocument.version !== 'string'
    || !allergenEvidenceDocument.version.trim()
    || typeof allergenEvidenceDocument.notice !== 'string'
    || !allergenEvidenceDocument.notice.trim()
    || !supportedAllergens
    || !Array.isArray(allergenEvidenceRecords)) {
    throw new Error('Synthetic allergen fixture has an invalid version, scope, notice, or coverage schema.');
  }
  const allergenEvidenceByRecordId = new Map();
  for (const row of allergenEvidenceRecords) {
    if (typeof row?.recordId !== 'string' || !row.recordId.trim() || allergenEvidenceByRecordId.has(row.recordId)) {
      throw new Error('Synthetic allergen fixture has a missing or duplicate food record ID.');
    }
    const lists = ['contains', 'mayContain', 'crossContactRisks'].map(field => canonicalizeList(row[field]));
    if (lists.some(list => !list || list.some(allergen => !supportedAllergens.includes(allergen)))) {
      throw new Error(`Synthetic allergen fixture record ${row.recordId} has invalid allergen coverage.`);
    }
    allergenEvidenceByRecordId.set(row.recordId, {
      contains: lists[0],
      mayContain: lists[1],
      crossContactRisks: lists[2],
    });
  }

  const nutritionSnapshot = sha256(nutritionBytes);
  const cropsFilePath = path.join(dataDirectory, 'Nutrition/food_image_crops.json');
  let imageCropsByPath = loadOptionalFoodImageCrops(dataDirectory, nutritionSnapshot);
  let lastCropsSignature = readFileSignature(cropsFilePath);
  const recipeFile = readNutritionLinkedDataset(dataDirectory, 'recipe/food_recipes.json', nutritionSnapshot);
  const priceFile = readNutritionLinkedDataset(dataDirectory, 'price/food_prices.json', nutritionSnapshot);
  const ingredientBytes = readBytes(dataDirectory, 'ingredients/ingredients.json');
  const ingredientDocument = JSON.parse(ingredientBytes.toString('utf8'));
  const expectedIngredientDocument = buildIngredientCatalog({
    records: recipeFile.document.records,
    recipeSnapshot: sha256(recipeFile.bytes),
  });
  if (JSON.stringify(ingredientDocument) !== JSON.stringify(expectedIngredientDocument)) {
    throw new Error('Ingredient catalog does not match the current recipe draft snapshot. Rebuild it with server/scripts/build-ingredient-catalog.js.');
  }
  const hospitalDietBytes = readBytes(dataDirectory, 'hospital-diets/hospital_diets.json');
  const hospitalDietDocument = JSON.parse(hospitalDietBytes.toString('utf8'));
  const hospitalDiets = hospitalDietDocument.records;
  if (!Array.isArray(hospitalDiets)) throw new Error('Hospital diet dataset must contain a records array.');
  const nutritionSource = createSource(
    'vietnam-nin-lookup-scrape',
    'Viện Dinh dưỡng Quốc gia Việt Nam — bảng tra cứu được người dùng thu thập',
    NIN_URL,
    sha256(nutritionBytes),
    'database/data/Nutrition/vdd_mon_an.json',
    'Giữ nguyên thành phần và đơn vị từ tệp đầu vào; chỉ tính khẩu phần khi có bằng chứng cơ sở được duyệt cho đúng dòng nguồn.'
  );
  const recipeSource = createSource(
    'project-recipe-drafts',
    'Gợi ý công thức minh họa do dự án tạo',
    null,
    sha256(recipeFile.bytes),
    'database/data/recipe/food_recipes.json',
    'Bản nháp theo mẫu và khối lượng thành phẩm ước tính do dự án tạo; dùng riêng cho demo phát triển/kiểm thử và không được xem là đã xác minh.'
  );
  const priceSource = createSource(
    'project-price-estimates',
    'Ước tính giá minh họa theo nhóm',
    null,
    sha256(priceFile.bytes),
    'database/data/price/food_prices.json',
    'Khoảng giá có độ tin cậy thấp, không phải báo giá tại cửa hàng; midpoint chỉ dùng cho ngân sách trong ngoại lệ prototype phát triển/kiểm thử có thời hạn.'
  );
  const hospitalDietSource = createSource(
    'hospital-diet-guidelines',
    'Hướng dẫn chế độ ăn bệnh viện — dữ liệu khởi đầu chờ xác minh nguồn',
    null,
    sha256(hospitalDietBytes),
    'database/data/hospital-diets/hospital_diets.json',
    'Nguồn, mã provisional và hướng dẫn lâm sàng chưa được xác minh; chỉ dùng để tra cứu phát triển/kiểm thử.'
  );

  const nutrition = nutritionRows.map((row, rowIndex) => {
    const imageUrl = safeNinImageUrl(row.image_url ?? row.image);
    return {
      id: `nin-${String(row.code || 'record').replace(/[^A-Za-z0-9._-]/g, '-')}-${rowIndex + 1}`,
      code: String(row.code || ''),
      sourceRecordId: String(row._id || ''),
      sourceRow: rowIndex + 1,
      name: String(row.name_vi || row.name_en || 'Chưa có tên'),
      nameEnglish: typeof row.name_en === 'string' ? row.name_en : null,
      categoryId: row.category_id === undefined || row.category_id === null ? null : String(row.category_id),
      description: typeof row.description === 'string' ? row.description : '',
      imageUrl,
      imageCrop: lookupImageCrop(imageUrl, imageCropsByPath),
      components: (Array.isArray(row.nutritional_components) ? row.nutritional_components : []).map(component => ({
        key: typeof component?.key === 'string' ? component.key : '',
        name: typeof component?.name === 'string' ? component.name : '',
        amount: component?.amount === null || component?.amount === undefined || component?.amount === '' ? null : component.amount,
        unit: typeof component?.unit_name === 'string' ? component.unit_name : '',
      })),
      source: nutritionSource,
    };
  });
  const foodMediaByNormalizedName = new Map();
  for (const item of nutrition) {
    if (!item.imageUrl) continue;
    const normalized = normalizeSearch(item.name);
    if (normalized && !foodMediaByNormalizedName.has(normalized)) {
      foodMediaByNormalizedName.set(normalized, {
        imageUrl: item.imageUrl,
        imageCrop: item.imageCrop,
      });
    }
  }

  const recipeRecords = recipeFile.document.records;
  const priceRecords = priceFile.document.records;
  validateAlignedRecords(recipeRecords, nutrition, 'Recipe drafts', { onePerFood: true });
  validateAlignedRecords(priceRecords, nutrition, 'Price estimates', { onePerFood: true });
  const recipes = recipeRecords.map(record => ({
    ...record,
    source: { ...record.source, snapshot: recipeSource.snapshot, file: recipeSource.file },
  }));
  const prices = priceRecords.map(record => ({
    ...record,
    subcategory: '',
    categorySlug: normalizeSearch(record.category).replace(/\s+/g, '-'),
    budgetPriceVnd: getPrototypeBudgetPrice(record),
    budgetEligible: getPrototypeBudgetPrice(record) !== null,
    source: record.priceKind === 'observed-exact-name-match'
      ? { ...record.source, url: record.url || WINMART_URL, file: 'database/data/price/food_prices.json' }
      : { ...record.source, snapshot: priceSource.snapshot, file: priceSource.file },
  }));
  const recipeByFoodId = new Map(recipes.map(record => [record.nutritionFoodId, record]));
  const priceByFoodId = new Map(prices.map(record => [record.nutritionFoodId, record]));
  for (const item of nutrition) {
    const nutritionFoodId = `vietnam-nin:${item.id.replace(/^nin-/, '')}`;
    const recipe = recipeByFoodId.get(nutritionFoodId) || null;
    const price = priceByFoodId.get(nutritionFoodId) || null;
    item.nutritionFoodId = nutritionFoodId;
    item.category = price?.category || null;
    item.recipeSummary = recipe ? {
      id: recipe.id,
      dishType: recipe.dishType || null,
      cookingTimeMinutes: recipe.cookingTimeMinutes ?? null,
      servingSize: recipe.servingSize || null,
      status: recipe.status || 'draft',
    } : null;
    item.priceSummary = price ? {
      id: price.id,
      category: price.category || null,
      priceKind: price.priceKind || 'category-estimate',
      effectivePriceVnd: price.effectivePriceVnd ?? null,
      pricePer100BaseUnitsVnd: price.pricePer100BaseUnitsVnd ?? null,
      priceEstimateRangeVnd: price.priceEstimateRangeVnd || null,
      packageBaseUnit: price.packageBaseUnit || 'g',
      budgetPriceVnd: getPrototypeBudgetPrice(price),
      budgetEligible: getPrototypeBudgetPrice(price) !== null,
    } : null;
  }

  const matchedPrice = priceRecords.find(record => record.priceKind === 'observed-exact-name-match');
  const winmartSource = matchedPrice
    ? createSource('winmart-price-snapshot', 'WinMart — bản giá được cung cấp, ngày chụp chưa xác định', WINMART_URL, matchedPrice.source.snapshot, 'database/data/price/food_prices.json', 'Chỉ giữ các sản phẩm khớp chính xác với tên thực phẩm; ngày chụp không có và không phải báo giá hiện tại.')
    : null;
  const priceCategories = [...new Set(prices.map(price => price.category))].sort().map(name => ({
    name,
    parent: 'Ước tính theo nhóm',
    slug: normalizeSearch(name).replace(/\s+/g, '-'),
  }));
  const ingredientSource = createSource(
    'project-ingredient-catalog',
    'Danh mục nguyên liệu từ bản nháp công thức và ứng viên OCR ảnh nguồn',
    null,
    sha256(ingredientBytes),
    'database/data/ingredients/ingredients.json',
    'Tên và đơn vị gồm bản nháp công thức dự án cùng ứng viên OCR có lưu ảnh, văn bản và dòng nguồn; khối lượng được gắn nhãn chép tay/OCR hoặc ước tính demo, chưa được rà soát độc lập.'
  );
  const allergenSource = createSource(
    'project-synthetic-allergen-fixture',
    'Fixture dị ứng tổng hợp cho demo đồ án',
    null,
    sha256(allergenEvidenceBytes),
    'database/data/fixtures/synthetic-allergen-evidence.json',
    allergenEvidenceDocument.notice
  );
  const sources = [nutritionSource, recipeSource, ingredientSource, allergenSource, priceSource, hospitalDietSource, ...(winmartSource ? [winmartSource] : [])];
  const version = createHash('sha256').update(sources.map(source => `${source.id}:${source.snapshot}`).join('\n')).digest('hex').slice(0, 16);
  const index = Object.freeze({
    version: `local-${version}`,
    environmentScope: 'development-and-test-only',
    counts: {
      nutrition: nutrition.length,
      basisEvidenceRecords: nutritionEvidenceBySourceRow.size,
      verifiedNutritionBases: [...nutritionEvidenceBySourceRow.values()].filter(record =>
        record.reviewStatus === 'verified' && isVerifiedBasis(record.nutritionBasis)).length,
      estimatedNutritionBases: recipes.filter(recipe => isEstimatedBasis(recipe.massAccounting?.basis)).length,
      sourceImageTranscribedPilotRecipes: recipes.filter(recipe => recipe.ingredientReviewStatus === 'source-image-transcribed-demo-estimate').length,
      sourceImageOcrCandidateRecipes: recipes.filter(recipe => recipe.ingredientReviewStatus === 'source-image-ocr-demo-estimate').length,
      sourceDocumentTranscribedRecipes: recipes.filter(recipe => recipe.ingredientReviewStatus === 'source-document-transcribed-demo-estimate').length,
      generatedRecipeMassEstimates: recipes.filter(recipe => recipe.ingredientReviewStatus === 'generated-demo-estimate').length,
      recipes: recipes.length,
      prices: prices.length,
      exactPriceMatches: prices.filter(price => price.priceKind === 'observed-exact-name-match').length,
      priceEstimates: prices.filter(price => price.priceKind === 'category-estimate').length,
      ingredientRecords: ingredientDocument.counts.uniqueIngredients,
      groceryIngredients: ingredientDocument.counts.groceryAvailable,
      ingredientUnitReviewRequired: ingredientDocument.counts.unitReviewRequired,
      ingredientCompositionReviewRequired: ingredientDocument.counts.compositionReviewRequired,
      ingredientReviewRequired: ingredientDocument.counts.groceryReviewRequired,
      allergenEvidenceRecords: allergenEvidenceByRecordId.size,
      priceCategories: priceCategories.length,
      hospitalDiets: hospitalDiets.length,
      hospitalDietExpectedTotal: hospitalDietDocument.expectedTotalCodes,
    },
    priceCategories,
    hospitalDietGroups: [...new Map(hospitalDiets.map(record => [record.diseaseGroup, {
      key: record.diseaseGroup,
      label: record.diseaseGroupLabel,
      count: hospitalDiets.filter(item => item.diseaseGroup === record.diseaseGroup).length,
    }])).values()].sort((left, right) => left.key.localeCompare(right.key)),
    sources,
    notice: `Trong môi trường phát triển/kiểm thử, giá trị dinh dưỡng nguồn được giữ nguyên và quy đổi trên 100 g bằng cơ sở khối lượng thành phẩm ước tính từ công thức demo. Nước nấu, lượng gạo hút nước và quy đổi thể tích dùng các giả định có độ tin cậy thấp; chưa có khối lượng thành phẩm nào được đo hoặc xác minh chuyên môn. Hiện có ${recipes.filter(recipe => isEstimatedBasis(recipe.massAccounting?.basis)).length.toLocaleString('vi-VN')} cơ sở khối lượng demo ước tính và ${[...nutritionEvidenceBySourceRow.values()].filter(record => record.reviewStatus === 'verified' && isVerifiedBasis(record.nutritionBasis)).length.toLocaleString('vi-VN')} cơ sở ảnh đã duyệt. Danh mục có ${ingredientDocument.counts.groceryAvailable.toLocaleString('vi-VN')} mục mua sắm với đơn vị được ghi nhận; nhãn ghép hoặc lựa chọn tùy ý cần rà soát. Ngân sách dùng midpoint của khoảng giá theo nhóm, không phải báo giá tại cửa hàng.`,
  });
  const nutritionBySourceRecordId = new Map();
  const categoryPriceFallback = new Map();
  for (const priceRecord of prices) {
    if (priceRecord?.category && priceRecord?.priceEstimateRangeVnd && !categoryPriceFallback.has(priceRecord.category)) {
      categoryPriceFallback.set(priceRecord.category, {
        id: priceRecord.id,
        category: priceRecord.category,
        priceKind: priceRecord.priceKind || 'category-estimate',
        effectivePriceVnd: priceRecord.effectivePriceVnd ?? null,
        pricePer100BaseUnitsVnd: priceRecord.pricePer100BaseUnitsVnd ?? null,
        priceEstimateRangeVnd: priceRecord.priceEstimateRangeVnd || null,
        packageAmount: priceRecord.packageAmount ?? 100,
        packageBaseUnit: priceRecord.packageBaseUnit || 'g',
        budgetPriceVnd: getPrototypeBudgetPrice(priceRecord),
        budgetEligible: getPrototypeBudgetPrice(priceRecord) !== null,
        sourceName: priceRecord.source?.name || null,
      });
    }
  }
  const completeRecordIds = [];
  const incompleteRecordIds = [];
  const catalogFoods = [];
  const categoryCounts = new Map();
  for (const [rowIndex, row] of nutritionRows.entries()) {
    const browseRecord = nutrition[rowIndex];
    const recordId = browseRecord.id.replace(/^nin-/, '');
    const foodId = `vietnam-nin:${recordId}`;
    const sourceReference = `sha256:${nutritionSource.snapshot}#/database/data/Nutrition/vdd_mon_an.json/${rowIndex}`;
    const mapped = mapSnapshotNutrition(row.nutritional_components, sourceReference);
    const basisEvidence = nutritionEvidenceBySourceRow.get(rowIndex + 1) || null;
    const sourceBasis = basisEvidence?.nutritionBasis || null;
    const recipeRecord = recipeByFoodId.get(foodId) || null;
    const hasReviewedSourceBasis = basisEvidence?.reviewStatus === 'verified'
      && sourceBasis?.status === 'verified';
    const isBasisVerified = hasReviewedSourceBasis && isVerifiedBasis(sourceBasis);
    const isRawInputMassOnly = hasReviewedSourceBasis && sourceBasis.kind === 'source-listed-input-total';
    const recipeBasis = estimatedRecipeBasis(recipeRecord);
    const basis = isBasisVerified ? sourceBasis : recipeBasis || {
      status: 'unverified',
      amount: null,
      unit: 'g',
      reason: isRawInputMassOnly
        ? 'Source ingredient names or amounts are incomplete; the listed-input total cannot be calculated.'
        : 'No reviewed source gram-mass basis is available.',
    };
    const massAccounting = {
      status: isBasisVerified
        ? (sourceBasis.kind === 'source-listed-input-total' ? 'source-input-mass-verified' : 'prepared-mass-verified')
        : recipeBasis ? 'demo-estimate' : isRawInputMassOnly ? 'raw-input-only' : 'unverified',
      inputMassGrams: Number.isFinite(basisEvidence?.inputMassGrams)
        ? basisEvidence.inputMassGrams : Number.isFinite(recipeRecord?.massAccounting?.explicitIngredientMassGrams)
          ? recipeRecord.massAccounting.explicitIngredientMassGrams : null,
      cookedYieldGrams: Number.isFinite(basisEvidence?.cookedYieldGrams) ? basisEvidence.cookedYieldGrams : null,
      estimatedAddedWaterMl: recipeRecord?.massAccounting?.estimatedAddedWaterMl ?? null,
      estimatedPreparedMassGrams: recipeBasis?.amount ?? null,
      nutritionDenominatorGrams: isBasisVerified || recipeBasis ? basis.amount : null,
      preparedServingGrams: isBasisVerified && sourceBasis.kind !== 'source-listed-input-total'
        ? sourceBasis.amount : recipeBasis?.amount ?? null,
      kind: basis.kind || null,
      confidence: basis.confidence || (isBasisVerified ? 'verified' : null),
      unit: 'g',
    };
    const projectedPer100g = isBasisVerified || recipeBasis ? plannerProjection(mapped.values, basis) : null;
    const priceRecord = priceByFoodId.get(foodId) || null;
    const measurement = classifyFoodMeasurement({
      name: browseRecord.name,
      nameEnglish: browseRecord.nameEnglish,
      categoryId: browseRecord.categoryId,
    });
    const foodRecord = {
      id: foodId,
      name: browseRecord.name,
      nameEnglish: browseRecord.nameEnglish,
      categoryId: browseRecord.categoryId,
      category: priceRecord?.category || measurement.categoryLabel,
      imageUrl: browseRecord.imageUrl,
      imageCrop: browseRecord.imageCrop,
      measurement,
      basis,
      massAccounting,
      nutrition: { basis, values: mapped.values },
      dataType: 'NIN online lookup snapshot',
      qualityWarnings: mapped.warnings,
      recipeDraft: recipeRecord ? {
        id: recipeRecord.id,
        displayName: recipeRecord.displayName || null,
        dishType: recipeRecord.dishType || null,
        servingSize: recipeRecord.servingSize || null,
        cookingTimeMinutes: recipeRecord.cookingTimeMinutes ?? null,
        ingredients: recipeRecord.ingredients || [],
        inputMassGrams: massAccounting.inputMassGrams,
        cookedYieldGrams: massAccounting.cookedYieldGrams,
        massAccounting: recipeRecord.massAccounting || null,
        ingredientReviewStatus: recipeRecord.ingredientReviewStatus || null,
        ingredientSource: recipeRecord.ingredientSource || null,
        plannerEligibility: recipeRecord.plannerEligibility || 'eligible',
        plannerExclusion: recipeRecord.plannerExclusion || null,
        portionMassStatus: massAccounting.status,
        cookingMethod: recipeRecord.cookingMethod || '',
        nutritionUsage: recipeRecord.nutritionUsage || '',
        status: recipeRecord.status || 'draft',
      } : null,
      priceReference: priceRecord ? {
        id: priceRecord.id,
        category: priceRecord.category || null,
        priceKind: priceRecord.priceKind || 'category-estimate',
        effectivePriceVnd: priceRecord.effectivePriceVnd ?? null,
        pricePer100BaseUnitsVnd: priceRecord.pricePer100BaseUnitsVnd ?? null,
        priceEstimateRangeVnd: priceRecord.priceEstimateRangeVnd || null,
        packageAmount: priceRecord.packageAmount ?? null,
        packageBaseUnit: priceRecord.packageBaseUnit || 'g',
        budgetPriceVnd: getPrototypeBudgetPrice(priceRecord),
        budgetEligible: getPrototypeBudgetPrice(priceRecord) !== null,
        sourceName: priceRecord.source?.name || null,
      } : null,
      source: {
        id: 'vietnam-nin',
        label: 'Viện Dinh dưỡng Quốc gia · bản tra cứu được cung cấp',
        name: nutritionSource.name,
        url: NIN_LOOKUP_URL,
        recordId,
        sourceCode: browseRecord.code,
        sourceRecordId: browseRecord.sourceRecordId,
        sourceRow: browseRecord.sourceRow,
        snapshot: nutritionSource.snapshot,
        edition: 'online lookup snapshot',
        note: recipeBasis
          ? `Giá trị dinh dưỡng nguồn được giữ nguyên; mẫu số demo là ${recipeBasis.amount} g khối lượng thành phẩm ước tính từ công thức. Nước và quy đổi thể tích là giả định độ tin cậy thấp, chưa được đo hoặc xác minh.`
          : isBasisVerified && sourceBasis.kind === 'source-listed-input-total'
          ? 'Giá trị dinh dưỡng được quy đổi theo tổng khối lượng nguyên liệu đầu vào ghi trong ảnh. Đây không phải khối lượng món sau chế biến.'
          : isBasisVerified
            ? 'Khối lượng thành phẩm/phần ăn được đối chiếu với ảnh nguồn và đánh dấu đã duyệt; khối lượng nguyên liệu đầu vào vẫn được lưu riêng.'
          : isRawInputMassOnly
            ? 'Danh sách nguyên liệu và tổng khối lượng đầu vào đã được duyệt nhưng chưa đủ thành phần định lượng để tính dinh dưỡng.'
            : 'Chưa xác minh được tổng khối lượng nguyên liệu từ ảnh; giá trị dinh dưỡng nguồn được giữ nguyên nhưng chưa dùng để tính khẩu phần.',
      },
      review: isBasisVerified
        ? { status: 'approved', reviewedBy: basis.reviewer, reviewedOn: basis.reviewedOn }
        : recipeBasis
          ? { status: 'demo-estimate', confidence: 'low', method: recipeBasis.method }
        : isRawInputMassOnly
          ? { status: 'needs-source-verification', reason: 'serving-mass-unresolved', reviewedBy: sourceBasis.reviewer, reviewedOn: sourceBasis.reviewedOn }
          : { status: 'needs-source-verification' },
      provenance: { groups: { nutrition: {
        sourceReference: hasReviewedSourceBasis ? basisEvidence.sourceImageUrl : sourceReference,
        sourceSnapshotReference: sourceReference,
        method: recipeBasis
          ? `Source nutrient amounts remain unchanged and are normalized by an estimated ${recipeBasis.amount} g prepared mass. Recipe inputs and water/density assumptions are low-confidence demo data.`
          : 'Source nutrient values remain unchanged. Reviewed image ingredient totals and cooked yield remain separately identified.',
      } } },
      catalogVersion: index.version,
    };
    nutritionBySourceRecordId.set(recordId, foodRecord);
    const hasAllCoreNutrients = Boolean(projectedPer100g) && CORE_NUTRIENT_KEYS.every(key =>
      Number.isFinite(projectedPer100g[key]));
    if (hasAllCoreNutrients) completeRecordIds.push(recordId);
    else incompleteRecordIds.push(recordId);
    catalogFoods.push({ browse: browseRecord, food: foodRecord });
    const existingCategory = categoryCounts.get(measurement.group);
    if (existingCategory) {
      existingCategory.count += 1;
    } else {
      categoryCounts.set(measurement.group, {
        key: measurement.group,
        label: measurement.categoryLabel,
        count: 1,
      });
    }
  }
  const orderedBrowseRecordIds = [...completeRecordIds, ...incompleteRecordIds];

  const snapshotPlannerFoods = completeRecordIds.map(recordId => {
    const detail = nutritionBySourceRecordId.get(recordId);
    if (detail.recipeDraft?.plannerEligibility === 'excluded') return null;
    const values = detail.nutrition.values;
    const per100g = plannerProjection(values, detail.nutrition.basis);
    if (!per100g) return null;
    const cookingMinutes = detail.recipeDraft?.cookingTimeMinutes;
    // Exclude generated cooking/noodle hydration liquid rows; recipe names and
    // cleaned ingredient lists are both sanitized against unresolved OCR noise.
    const roleIngredients = (detail.recipeDraft?.ingredients || []).filter(item => ![
      'estimated-cooking-water', 'estimated-noodle-hydration',
    ].includes(item?.role));
    const plannerName = detail.recipeDraft?.displayName || detail.name;
    const recipeRoles = classifyRecipeRoles({ name: plannerName, ingredients: roleIngredients });
    const ingredientAliases = (detail.recipeDraft?.ingredients || []).map(item => item?.name).filter(name => typeof name === 'string' && name.trim());
    const demoAllergenRecord = allergenEvidenceByRecordId.get(recordId);
    const allergenEvidence = demoAllergenRecord ? {
      status: 'synthetic-demo',
      crossContactStatus: 'synthetic-demo',
      coveredAllergens: supportedAllergens,
      ...demoAllergenRecord,
      provenance: {
        sourceId: allergenSource.id,
        sourceRecordId: recordId,
        edition: allergenEvidenceDocument.version,
        method: 'Synthetic school-project classification; not based on labels, manufacturer records, or testing.',
      },
    } : {
      status: 'unknown',
      crossContactStatus: 'unknown',
      coveredAllergens: [],
      contains: [],
      mayContain: [],
      crossContactRisks: [],
    };
    const price = detail.priceReference;
    const estimatedPrice = price?.budgetEligible
      && price.packageBaseUnit === 'g'
      && price.packageAmount === 100
      && Number.isSafeInteger(price.budgetPriceVnd)
      && price.priceKind === 'category-estimate'
      ? {
        valueVndPer100g: price.budgetPriceVnd,
        unit: 'VND',
        basis: '100g',
        status: 'estimated',
        version: `price-midpoint-v1:${index.version}`,
        estimateType: 'category-range-midpoint',
        budgetEligible: true,
        provenance: {
          sourceId: 'project-price-estimates',
          sourceRecordId: price.id,
          edition: priceSource.snapshot,
          method: 'Arithmetic mean of the category range, rounded to the nearest 500 VND per 100 g; excludes undated WinMart observations.',
        },
      }
      : null;
    return {
      id: detail.id,
      version: `${recordId}-${detail.source.edition}`,
      name: plannerName,
      aliases: [
        'món Việt',
        ...ingredientAliases,
        ...(Number.isFinite(cookingMinutes) && cookingMinutes <= 15 ? ['dễ nấu'] : []),
        ...(per100g.sodiumMg <= 250 ? ['ít muối'] : []),
      ],
      category: detail.category || 'Món ăn',
      allergens: allergenEvidence.contains || [],
      mayContainAllergens: allergenEvidence.mayContain || [],
      crossContactAllergens: allergenEvidence.crossContactRisks || [],
      allergenEvidence,
      tags: recipeRoles.roles,
      mealRoles: recipeRoles,
      preparation: {
        minutes: Number.isFinite(cookingMinutes) ? cookingMinutes : null,
        method: detail.recipeDraft?.cookingMethod || '',
      },
      serving: { amount: 100, unit: 'g', household: '', conversions: [] },
      nutrition: { basis: detail.basis, values },
      per100g,
      price: estimatedPrice,
      priceReference: price,
      provenance: {
        groups: {
          nutrition: {
            sourceId: detail.source.id,
            sourceRecordId: recordId,
            edition: detail.source.edition,
            method: isEstimatedBasis(detail.nutrition.basis)
              ? `Source amounts kept unchanged; per-100-g coefficients use a low-confidence ${detail.nutrition.basis.amount} g demo recipe-mass estimate.`
              : 'Mapped from local NIN lookup snapshot by component key and unit.',
          },
          serving: isEstimatedBasis(detail.nutrition.basis) ? {
            sourceId: detail.source.id,
            sourceRecordId: recordId,
            edition: detail.source.edition,
            sourceReference: detail.provenance.groups.nutrition.sourceSnapshotReference,
            method: `Low-confidence demo prepared mass estimate (${detail.nutrition.basis.kind}).`,
          } : null,
        },
      },
      source: detail.source,
      review: isEstimatedBasis(detail.nutrition.basis)
        ? { status: 'demo-estimate', confidence: 'low' }
        : { status: 'needs-source-verification' },
    };
  }).filter(Boolean);

  const snapshotPlannerCatalog = {
    version: index.version,
    status: snapshotPlannerFoods.length ? 'development-snapshot' : 'pending-reviewed-bases',
    environmentScope: index.environmentScope,
    sources: [
      {
        id: 'vietnam-nin',
        kind: 'external',
        name: 'Viện Dinh dưỡng Quốc gia · bản tra cứu được cung cấp',
        url: NIN_LOOKUP_URL,
      },
      {
        id: 'project-price-estimates',
        kind: 'internal',
        name: 'Midpoint ước tính giá theo nhóm, chỉ cho prototype phát triển/kiểm thử',
        url: null,
      },
      {
        id: allergenSource.id,
        kind: 'synthetic-fixture',
        name: allergenSource.name,
        url: null,
      },
    ],
    nutrientUnits: { ...NUTRIENT_UNITS },
  };

  function syncFoodImageCropsIfChanged() {
    const nextSignature = readFileSignature(cropsFilePath);
    if (nextSignature === lastCropsSignature) return false;
    try {
      const nextMap = loadOptionalFoodImageCrops(dataDirectory, nutritionSnapshot);
      imageCropsByPath = nextMap;
      lastCropsSignature = nextSignature;
      for (const item of nutrition) {
        item.imageCrop = lookupImageCrop(item.imageUrl, imageCropsByPath);
      }
      for (const media of foodMediaByNormalizedName.values()) {
        media.imageCrop = lookupImageCrop(media.imageUrl, imageCropsByPath);
      }
      for (const foodRecord of nutritionBySourceRecordId.values()) {
        foodRecord.imageCrop = lookupImageCrop(foodRecord.imageUrl, imageCropsByPath);
      }
      return true;
    } catch {
      return false;
    }
  }

  function withFreshImageCrop(record, fallbackImageUrl = null) {
    if (!record || typeof record !== 'object') return record;
    const imageUrl = typeof record.imageUrl === 'string' && record.imageUrl
      ? record.imageUrl
      : (typeof fallbackImageUrl === 'string' && fallbackImageUrl ? fallbackImageUrl : null);
    if (!imageUrl) return record;
    const freshCrop = lookupImageCrop(imageUrl, imageCropsByPath);
    const next = { ...record, imageUrl };
    if (freshCrop) next.imageCrop = freshCrop;
    else delete next.imageCrop;
    return next;
  }

  function refreshPlanImageCrops(plan) {
    syncFoodImageCropsIfChanged();
    if (!plan || typeof plan !== 'object' || !Array.isArray(plan.plan)) return plan;
    return {
      ...plan,
      plan: plan.plan.map(meal => {
        if (!meal || typeof meal !== 'object') return meal;
        const refreshedPortions = Array.isArray(meal.portions)
          ? meal.portions.map(portion => {
            if (!portion || typeof portion !== 'object') return portion;
            const recordId = String(portion.foodId || '').startsWith('vietnam-nin:')
              ? String(portion.foodId).slice('vietnam-nin:'.length)
              : '';
            const detail = recordId ? nutritionBySourceRecordId.get(recordId) : null;
            const refreshedIngredients = Array.isArray(portion.recipeIngredients)
              ? portion.recipeIngredients.map(ingredient => {
                if (!ingredient || typeof ingredient !== 'object') return ingredient;
                const matchedMedia = !ingredient.imageUrl && ingredient.name
                  ? foodMediaByNormalizedName.get(normalizeSearch(ingredient.name))
                  : null;
                return withFreshImageCrop(ingredient, matchedMedia?.imageUrl);
              })
              : portion.recipeIngredients;
            return withFreshImageCrop({
              ...portion,
              ...(refreshedIngredients !== undefined ? { recipeIngredients: refreshedIngredients } : {}),
            }, detail?.imageUrl);
          })
          : meal.portions;
        const heroPortion = Array.isArray(refreshedPortions)
          ? refreshedPortions.find(portion => typeof portion?.imageUrl === 'string' && portion.imageUrl)
          : null;
        return withFreshImageCrop({
          ...meal,
          ...(refreshedPortions !== undefined ? { portions: refreshedPortions } : {}),
        }, heroPortion?.imageUrl);
      }),
    };
  }

  function enrichPlannedMeal(meal) {
    syncFoodImageCropsIfChanged();
    const portions = Array.isArray(meal.portions) ? meal.portions : [];
    const enrichedPortions = portions.map(portion => {
      const recordId = String(portion.foodId || '').startsWith('vietnam-nin:')
        ? String(portion.foodId).slice('vietnam-nin:'.length)
        : '';
      const detail = recordId ? nutritionBySourceRecordId.get(recordId) : null;
      const recipe = detail?.recipeDraft;
      const recipeMass = recipe?.massAccounting?.estimatedPreparedMassGrams;
      const scale = Number.isFinite(recipeMass) && recipeMass > 0 ? portion.grams / recipeMass : 1;
      const recipeIngredients = (recipe?.ingredients || []).map(item => {
        const catalogId = ingredientId(normalizeIngredientName(item.name));
        const catalogIngredient = ingredientById.get(catalogId);
        const rawAmount = Number.isFinite(item.amount) ? item.amount * scale : null;
        let shoppingAmount = rawAmount;
        let shoppingUnit = item.unit || null;
        if (isLiquidMilk(item.name) && item.unit === 'g' && Number.isFinite(rawAmount)) {
          shoppingAmount = rawAmount / liquidDensityEstimate(item.name).gramsPerMl;
          shoppingUnit = 'ml';
        } else if (Number.isFinite(rawAmount) && catalogIngredient?.shopping?.purchaseUnit) {
          shoppingUnit = catalogIngredient.shopping.purchaseUnit;
          const conversion = {
            'g:kg': value => value / 1000,
            'kg:g': value => value * 1000,
            'ml:l': value => value / 1000,
            'l:ml': value => value * 1000,
          }[`${item.unit}:${shoppingUnit}`];
          if (conversion) shoppingAmount = conversion(rawAmount);
        }
        const matchedMedia = foodMediaByNormalizedName.get(normalizeSearch(catalogIngredient?.name || item.name));
        return {
          foodId: catalogId,
          name: catalogIngredient?.name || item.name,
          ...(matchedMedia ? {
            imageUrl: matchedMedia.imageUrl,
            ...(matchedMedia.imageCrop ? { imageCrop: matchedMedia.imageCrop } : {}),
          } : {}),
          amount: rawAmount === null ? null : Math.round(rawAmount * 1000) / 1000,
          unit: item.unit || null,
          shoppingAmount: shoppingAmount === null ? null : Math.round(shoppingAmount * 1000) / 1000,
          shoppingUnit: catalogIngredient?.shopping?.purchaseUnit || shoppingUnit,
          stockPolicy: catalogIngredient?.shopping?.stockPolicy || 'tracked',
          groceryEligible: catalogIngredient?.availableForGrocery === true,
          source: {
            id: catalogIngredient?.provenance?.sourceId || 'project-recipe-drafts',
            recordId: catalogIngredient?.provenance?.recipeIds?.[0] || catalogId,
            edition: recipeSource.snapshot,
            catalogVersion: index.version,
          },
        };
      });
      const ref = detail?.priceReference || (detail?.category ? categoryPriceFallback.get(detail.category) : null);
      const portionRefPrice = resolvePortionPriceSummary(ref, portion.grams);
      const foodIngredients = detail?.recipeDraft?.ingredients || [];
      const portionVerified = detail?.recipeDraft?.cookingMethodReviewed === true;
      const portionDisplayName = detail?.recipeDraft?.displayName || detail?.name || portion.food;
      const dataPrepMinutes = detail?.recipeDraft?.cookingTimeMinutes;
      const generated = generateRecipeCookingDraft({
        name: portionDisplayName,
        dishType: detail?.recipeDraft?.dishType,
        ingredients: foodIngredients,
      });
      const portionPrepMinutes = Number.isFinite(dataPrepMinutes) && dataPrepMinutes > 0
        ? dataPrepMinutes
        : generated.cookingTimeMinutes;
      let portionInstructions = [];
      if (portion.portionMode !== 'fixed' && foodIngredients.length > 0) {
        if (portionVerified && typeof detail?.recipeDraft?.cookingMethod === 'string' && detail.recipeDraft.cookingMethod.trim()) {
          portionInstructions = [detail.recipeDraft.cookingMethod.trim()];
        } else if (!portionVerified) {
          portionInstructions = [generated.cookingMethod];
        }
      }
      return {
        ...portion,
        recipeIngredients,
        ...(detail?.imageUrl ? {
          imageUrl: detail.imageUrl,
          ...(detail.imageCrop ? { imageCrop: detail.imageCrop } : {}),
        } : {}),
        recipeIngredientReviewStatus: recipe?.ingredientReviewStatus || 'unverified',
        recipeIngredientSource: recipe?.ingredientSource || null,
        ...(portionPrepMinutes !== null ? { preparationTimeMinutes: portionPrepMinutes } : {}),
        ...(portionInstructions.length ? { instructions: portionInstructions } : {}),
        ...(portionRefPrice ? { referencePriceSummary: portionRefPrice } : {}),
      };
    });
    const heroPortion = enrichedPortions.find(portion => typeof portion.imageUrl === 'string' && portion.imageUrl);
    const selectedFoods = portions.map(portion => {
      const recordId = String(portion.foodId || '').startsWith('vietnam-nin:')
        ? String(portion.foodId).slice('vietnam-nin:'.length)
        : '';
      const food = recordId ? nutritionBySourceRecordId.get(recordId) : null;
      return food ? { food, portion } : null;
    }).filter(Boolean);
    let low = 0;
    let midpoint = 0;
    let high = 0;
    let pricedPortions = 0;
    let allBudgetEligible = enrichedPortions.length > 0;
    for (const enrichedPortion of enrichedPortions) {
      const pPrice = enrichedPortion.referencePriceSummary;
      if (!pPrice) continue;
      low += pPrice.lowVnd;
      midpoint += pPrice.midpointVnd;
      high += pPrice.highVnd;
      if (!pPrice.budgetEligible) allBudgetEligible = false;
      pricedPortions += 1;
    }
    const referencePriceSummary = pricedPortions > 0 && pricedPortions === portions.length ? {
      lowVnd: Math.round(low),
      midpointVnd: Math.round(midpoint),
      highVnd: Math.round(high),
      unit: 'VND',
      budgetEligible: allBudgetEligible,
      estimateType: 'category-range-midpoint',
      note: 'Giá tham khảo prototype lấy trung bình cộng của giá thấp nhất và giá cao nhất trong khoảng giá dự kiến; không phải báo giá cửa hàng.',
    } : null;
    const cookingMinutes = enrichedPortions
      .map(portion => portion.preparationTimeMinutes)
      .filter(Number.isFinite);
    const cookingInstructionsVerified = selectedFoods.length > 0
      && selectedFoods.every(({ food }) => food.recipeDraft?.cookingMethodReviewed === true);
    const allServingsPrepared = selectedFoods.length > 0
      && selectedFoods.every(({ portion }) => portion.portionMode === 'fixed');
    const instructions = selectedFoods.map(({ food, portion }) => {
      if (portion.portionMode === 'fixed') return null;
      const ingredients = food.recipeDraft?.ingredients || [];
      if (!ingredients.length) return null;
      const displayName = food.recipeDraft?.displayName || food.name;
      const generated = generateRecipeCookingDraft({ name: displayName, dishType: food.recipeDraft?.dishType, ingredients });
      if (!cookingInstructionsVerified) return `Gợi ý tham khảo: ${displayName}: ${generated.cookingMethod}`;
      const method = food.recipeDraft?.cookingMethod;
      return typeof method === 'string' && method.trim() ? `${food.name}: ${method.trim()}` : null;
    }).filter(Boolean);
    const cookingInstructionBasis = cookingInstructionsVerified ? 'source-reviewed'
      : allServingsPrepared ? 'prepared-serving'
        : 'generated-reference';
    return {
      ...meal,
      portions: enrichedPortions,
      ...(heroPortion ? {
        imageUrl: heroPortion.imageUrl,
        ...(heroPortion.imageCrop ? { imageCrop: heroPortion.imageCrop } : {}),
      } : {}),
      instructions,
      cookingInstructionsVerified,
      cookingInstructionBasis,
      preparationTimeMinutes: cookingMinutes.length ? Math.max(...cookingMinutes) : null,
      ...(!cookingInstructionsVerified && !allServingsPrepared ? {
        preparationTimeEstimate: {
          status: 'estimated',
          confidence: 'low',
          note: 'Thời gian chỉ là ước tính minh họa theo kiểu nấu và số nguyên liệu.',
        },
      } : {}),
      ...(referencePriceSummary ? { referencePriceSummary } : {}),
    };
  }
  function getFoodReference(foodId) {
    syncFoodImageCropsIfChanged();
    const recordId = String(foodId || '').startsWith('vietnam-nin:')
      ? String(foodId).slice('vietnam-nin:'.length)
      : '';
    const food = recordId ? nutritionBySourceRecordId.get(recordId) : null;
    if (!food) return null;
    return {
      nutritionFoodId: food.id,
      category: food.category,
      imageUrl: food.imageUrl,
      imageCrop: food.imageCrop,
      recipeDraft: food.recipeDraft,
      priceReference: food.priceReference,
    };
  }
  const ingredients = ingredientDocument.records.map(record => ({
    ...record,
    source: {
      id: record.provenance.sourceId,
      recordId: record.provenance.recipeIds[0] || record.id,
      edition: record.provenance.recipeSnapshot,
      measurement: record.measurement,
      attribution: record.provenance.attribution,
      license: record.provenance.license,
      label: record.provenance.sourceId.includes('vietnam-nin-images')
        ? 'Ứng viên nguyên liệu từ ảnh nguồn · cần rà soát'
        : 'Bản nháp công thức dự án · đơn vị tham khảo',
    },
    catalogVersion: index.version,
  }));
  const ingredientById = new Map(ingredients.map(record => [record.id, record]));
  function searchIngredients(query) {
    return search(ingredients, query, record => record.availableForGrocery);
  }
  const catalogCategories = [...categoryCounts.values()].sort((left, right) => right.count - left.count);

  function search(collection, query, predicate = () => true) {
    const needle = normalizeSearch(query);
    const filtered = collection.filter(predicate);
    if (!needle) return filtered;
    const ingredientValues = item => Array.isArray(item.ingredients)
      ? item.ingredients.flatMap(ingredient => ingredient && typeof ingredient === 'object'
        ? [ingredient.name, ingredient.nutritionFoodCode, ingredient.nutritionFoodId, ingredient.code]
        : [ingredient])
      : [item.ingredients];
    return rankSearchMatches(
      filtered,
      query,
      item => (item.code && normalizeSearch(item.code) === needle) ? item.code : (item.name || item.diseaseGroupLabel || item.code || ''),
      item => [
        item.nameEnglish, item.code, item.sku, item.category, item.subcategory, item.diseaseGroupLabel,
        item.nutritionFoodCode, item.nutritionFoodId,
        item.description, item.provenance?.section, ...ingredientValues(item), ...(item.tags || []),
      ].filter(Boolean).join(' '),
    );
  }

  const foodSourceLimitations = [
    'Khối lượng dùng làm mẫu số là ước tính từ công thức demo; nước và quy đổi thể tích chưa được đo hoặc xác minh chuyên môn.',
    'Dưỡng chất thiếu hoặc ngoài phạm vi kiểm tra hiển thị là chưa có dữ liệu; không được xem là 0.',
    'Bản nháp công thức và khoảng giá kèm theo chỉ mang tính tham khảo; dữ liệu không xác nhận dị ứng hay thay thế tư vấn y tế.',
  ];

  return Object.freeze({
    index,
    searchNutrition(query) {
      syncFoodImageCropsIfChanged();
      return search(nutrition, query);
    },
    searchRecipes(query) { return search(recipes, query); },
    searchPrices(query, category) {
      const categoryKey = normalizeSearch(category);
      return search(prices, query, item => !categoryKey || normalizeSearch(item.category) === categoryKey || normalizeSearch(item.subcategory) === categoryKey || normalizeSearch(item.categorySlug) === categoryKey);
    },
    getFoodReference,
    searchIngredients,
    getIngredientById(id) { return ingredientById.get(id) || null; },
    createMealPlanningContext() {
      return Object.freeze({
        catalog: snapshotPlannerCatalog,
        foods: snapshotPlannerFoods,
        enrichMeal: enrichPlannedMeal,
        refreshPlanImageCrops,
      });
    },
    searchHospitalDiets(query, { category = '', conditionType = '' } = {}) {
      const categoryKey = normalizeSearch(category);
      return search(hospitalDiets, query, item => (!categoryKey
        || normalizeSearch(item.diseaseGroup) === categoryKey
        || normalizeSearch(item.diseaseGroupLabel) === categoryKey)
        && (!conditionType || item.conditionTypes.includes(conditionType)));
    },
    createNutritionFoodSource() {
      const snapshotLimitations = ['Khối lượng thành phẩm dùng làm mẫu số là ước tính độ tin cậy thấp từ công thức demo và lượng nước; không phải khối lượng thành phẩm đã đo.', 'Dưỡng chất thiếu hoặc ngoài phạm vi kiểm tra hiển thị là chưa có dữ liệu; không được xem là 0.', 'Dữ liệu không xác nhận dị ứng hoặc thay thế tư vấn y tế; bộ tối ưu MILP từ snapshot chỉ là prototype trong môi trường phát triển/kiểm thử.'];
      return Object.freeze({
        async search(query, { page = 1 } = {}) {
          syncFoodImageCropsIfChanged();
          const matches = search(nutrition, query);
          const start = (page - 1) * FOOD_PAGE_SIZE;
          return {
            items: matches.slice(start, start + FOOD_PAGE_SIZE).map(item => nutritionBySourceRecordId.get(item.id.replace(/^nin-/, ''))),
            page,
            pageSize: FOOD_PAGE_SIZE,
            count: matches.length,
            catalogVersion: index.version,
            environmentScope: index.environmentScope,
            notice: index.notice,
            limitations: foodSourceLimitations,
          };
        },
        async list({ page = 1 } = {}) {
          syncFoodImageCropsIfChanged();
          const start = (page - 1) * FOOD_PAGE_SIZE;
          return {
            items: orderedBrowseRecordIds.slice(start, start + FOOD_PAGE_SIZE).map(recordId => nutritionBySourceRecordId.get(recordId)),
            page,
            pageSize: FOOD_PAGE_SIZE,
            count: orderedBrowseRecordIds.length,
            catalogVersion: index.version,
            environmentScope: index.environmentScope,
            notice: index.notice,
            limitations: foodSourceLimitations,
          };
        },
        async listCatalog({ query = '', category = '', page = 1, pageSize = FOOD_PAGE_SIZE } = {}) {
          syncFoodImageCropsIfChanged();
          const needle = normalizeSearch(query);
          const categoryNeedle = normalizeSearch(category);
          const categoryFiltered = catalogFoods.filter(({ food }) => !categoryNeedle
            || food.measurement.group === category
            || normalizeSearch(food.measurement.categoryLabel) === categoryNeedle);
          const matches = needle
            ? rankSearchMatches(
              categoryFiltered,
              query,
              ({ browse, food }) => browse.name || food.name || '',
              ({ browse, food }) => [browse.nameEnglish, browse.code, food.category].filter(Boolean).join(' '),
            )
            : categoryFiltered;
          const safePageSize = Math.max(1, Math.min(60, Number(pageSize) || FOOD_PAGE_SIZE));
          const start = (page - 1) * safePageSize;
          return {
            items: matches.slice(start, start + safePageSize).map(entry => entry.food),
            page,
            pageSize: safePageSize,
            count: matches.length,
            totalCatalogCount: catalogFoods.length,
            categories: catalogCategories,
            catalogVersion: index.version,
            environmentScope: index.environmentScope,
            notice: index.notice,
            limitations: snapshotLimitations,
          };
        },
        async getFood(recordId) {
          syncFoodImageCropsIfChanged();
          const food = nutritionBySourceRecordId.get(recordId);
          if (!food) {
            const error = new Error('Không tìm thấy bản ghi trong snapshot dinh dưỡng.');
            error.code = 'INVALID_FOOD_ID';
            throw error;
          }
          return {
            ...food,
            priceReference: food.priceReference ? {
              ...food.priceReference,
              budgetPriceVnd: null,
              budgetEligible: false,
            } : null,
          };
        },
      });
    },
  });
}

module.exports = { DEFAULT_DATA_DIRECTORY, loadDatabaseBrowser, loadOptionalFoodImageCrops, lookupImageCrop, mapSnapshotNutrition, normalizeSearch, numberOrNull, parseCsv, readGeneratedDataset, readNutritionLinkedDataset, safeNinImageUrl, sha256, validateAlignedRecords };
