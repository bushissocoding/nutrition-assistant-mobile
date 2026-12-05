const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { classifyFoodMeasurement } = require('./food-measurement');
const { buildIngredientCatalog } = require('./ingredient-catalog');
const { canonicalizeList } = require('./allergen-evidence');

const DEFAULT_DATA_DIRECTORY = path.resolve(__dirname, '../../..', 'database/data');
const NIN_URL = 'https://chuyentrang.viendinhduong.vn/viewfilenew/vi/thu-vien-sach-chuyen-nganh/189/1.html';
const WINMART_URL = 'https://winmart.vn/';
const NIN_LOOKUP_URL = 'https://viendinhduong.vn/vi/cong-cu-va-tien-ich/gia-tri-dinh-duong-thuc-pham';
const NIN_IMAGE_PREFIX = '/storage/app/uploads/public/';
const CORE_NUTRIENTS = Object.freeze({
  'nang-luong': { key: 'energyKcal', unit: 'kcal', max: 1000 },
  'chat-dam': { key: 'proteinG', unit: 'g', max: 100 },
  'chat-beo': { key: 'fatG', unit: 'g', max: 100 },
  'chat-bot-duong': { key: 'carbohydrateG', unit: 'g', max: 100 },
  xo: { key: 'fiberG', unit: 'g', max: 100 },
  natri: { key: 'sodiumMg', unit: 'mg', max: 100000 },
});
const CORE_NUTRIENT_KEYS = Object.freeze(Object.values(CORE_NUTRIENTS).map(spec => spec.key));
const NUTRIENT_UNITS = Object.freeze(Object.fromEntries(Object.values(CORE_NUTRIENTS).map(spec => [spec.key, spec.unit])));
const FOOD_PAGE_SIZE = 30;
const SNAPSHOT_MEAL_TEMPLATES = Object.freeze([
  {
    id: 'vn-breakfast-xoi-ngo-tao',
    slot: 'Bữa sáng',
    name: 'Xôi ngô và táo ta',
    items: [
      { recordId: 'VPF-000362-71', grams: 140 },
      { recordId: 'VPF-000422-11', grams: 140 },
    ],
  },
  {
    id: 'vn-breakfast-banh-canh-ga-dao',
    slot: 'Bữa sáng',
    name: 'Bánh canh thịt gà và đào',
    items: [
      { recordId: 'VPF-000215-218', grams: 170 },
      { recordId: 'VPF-000406-27', grams: 150 },
    ],
  },
  {
    id: 'vn-breakfast-banh-my-op-la-rau',
    slot: 'Bữa sáng',
    name: 'Bánh mỳ ốp la, cà chua và chuối tiêu',
    items: [
      { recordId: 'VPF-000309-124', grams: 120 },
      { recordId: 'VPF-000198-235', grams: 100 },
      { recordId: 'VPF-000401-32', grams: 140 },
    ],
  },
  {
    id: 'vn-breakfast-chao-do-xanh-chay',
    slot: 'Bữa sáng',
    name: 'Cháo đỗ xanh, đậu phụ rán và chuối tiêu (ăn chay)',
    items: [
      { recordId: 'VPF-000242-191', grams: 220 },
      { recordId: 'VPF-000124-309', grams: 80 },
      { recordId: 'VPF-000401-32', grams: 140 },
    ],
  },
  {
    id: 'vn-lunch-com-suon-cai-chip-nam',
    slot: 'Bữa trưa',
    name: 'Cơm sườn và rau cải chíp xào nấm',
    items: [
      { recordId: 'VPF-000013-420', grams: 120 },
      { recordId: 'VPF-000174-259', grams: 140 },
    ],
  },
  {
    id: 'vn-lunch-bo-cuon-cai-dau-dua',
    slot: 'Bữa trưa',
    name: 'Bò cuốn lá cải, đậu đũa luộc và táo ta',
    items: [
      { recordId: 'VPF-000196-237', grams: 150 },
      { recordId: 'VPF-000070-363', grams: 130 },
      { recordId: 'VPF-000422-11', grams: 140 },
    ],
  },
  {
    id: 'vn-lunch-chay-dau-nam-dau-dua',
    slot: 'Bữa trưa',
    name: 'Đậu phụ kho nấm, đậu đũa luộc và táo ta (ăn chay)',
    items: [
      { recordId: 'VPF-000048-385', grams: 120 },
      { recordId: 'VPF-000070-363', grams: 140 },
      { recordId: 'VPF-000422-11', grams: 150 },
    ],
  },
  {
    id: 'vn-lunch-com-hen-cai-ngong',
    slot: 'Bữa trưa',
    name: 'Cơm hến và rau cải ngồng xào tỏi',
    items: [
      { recordId: 'VPF-000008-425', grams: 200 },
      { recordId: 'VPF-000176-257', grams: 150 },
    ],
  },
  {
    id: 'vn-dinner-muc-hap-dau-dua-salad',
    slot: 'Bữa tối',
    name: 'Mực hấp, đậu đũa luộc và salad rau củ',
    items: [
      { recordId: 'VPF-000080-353', grams: 110 },
      { recordId: 'VPF-000070-363', grams: 130 },
      { recordId: 'VPF-000213-220', grams: 130 },
    ],
  },
  {
    id: 'vn-dinner-bo-xao-nam-canh-bi-do',
    slot: 'Bữa tối',
    name: 'Thịt bò xào nấm, canh bí đỏ và đậu đũa luộc',
    items: [
      { recordId: 'VPF-000189-244', grams: 80 },
      { recordId: 'VPF-000020-413', grams: 130 },
      { recordId: 'VPF-000070-363', grams: 120 },
    ],
  },
  {
    id: 'vn-dinner-chay-cai-chip-dau-phu-tao',
    slot: 'Bữa tối',
    name: 'Rau cải chíp xào nấm, đậu phụ rán và đào (ăn chay)',
    items: [
      { recordId: 'VPF-000174-259', grams: 140 },
      { recordId: 'VPF-000124-309', grams: 90 },
      { recordId: 'VPF-000406-27', grams: 150 },
    ],
  },
  {
    id: 'vn-dinner-tom-nuong-sup-ngo-cai-ngong',
    slot: 'Bữa tối',
    name: 'Tôm nướng, súp ngô cua và rau cải ngồng xào tỏi',
    items: [
      { recordId: 'VPF-000110-323', grams: 100 },
      { recordId: 'VPF-000254-179', grams: 180 },
      { recordId: 'VPF-000176-257', grams: 150 },
    ],
  },
]);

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
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi').trim().replace(/\s+/g, ' ');
}

function numberOrNull(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function getPrototypeBudgetPrice(record) {
  const range = record?.priceEstimateRangeVnd;
  if (record?.priceKind !== 'category-estimate' || !range
    || !Number.isSafeInteger(range.lowVnd) || !Number.isSafeInteger(range.highVnd)
    || range.lowVnd < 0 || range.highVnd < range.lowVnd
    || record.packageAmount !== 100 || !['g', 'ml'].includes(record.packageBaseUnit)) return null;
  return Math.round((range.lowVnd + range.highVnd) / 2);
}

function mapSnapshotNutrition(components, sourceReference) {
  const values = {};
  const warnings = [];
  for (const [sourceKey, spec] of Object.entries(CORE_NUTRIENTS)) {
    const matches = (Array.isArray(components) ? components : []).filter(component => component?.key === sourceKey);
    if (matches.length !== 1) {
      const reason = matches.length > 1 ? 'Multiple source components map to this nutrient.' : 'Component is absent from the source record.';
      values[spec.key] = { value: null, unit: spec.unit, status: 'missing', reason };
      if (matches.length > 1) warnings.push(spec.key);
      continue;
    }

    const component = matches[0];
    const raw = component.amount;
    const unit = component.unit_name === 'Kcal' ? 'kcal' : component.unit_name;
    const factors = { g: { g: 1, mg: 1000 }, mg: { mg: 1, g: 0.001 }, kcal: { kcal: 1 } };
    const factor = factors[unit]?.[spec.unit];
    if (raw === null || raw === undefined || raw === '') {
      values[spec.key] = { value: null, unit: spec.unit, status: 'missing', reason: 'Source component is blank or null.' };
    } else if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || factor === undefined || raw * factor > spec.max) {
      values[spec.key] = { value: null, unit: spec.unit, status: 'missing', reason: 'Source amount or unit did not pass the supported range check.' };
      warnings.push(spec.key);
    } else {
      values[spec.key] = {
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

function loadDatabaseBrowser({ dataDirectory = DEFAULT_DATA_DIRECTORY } = {}) {
  const nutritionBytes = readBytes(dataDirectory, 'Nutrition/vdd_mon_an.json');
  const nutritionRows = JSON.parse(nutritionBytes.toString('utf8'));
  if (!Array.isArray(nutritionRows)) throw new Error('Nutrition snapshot must contain an array.');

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
    'Giữ nguyên thành phần và đơn vị từ tệp đầu vào; phiên bản sách và cơ sở khẩu phần của bản scrape chưa được xác nhận.'
  );
  const recipeSource = createSource(
    'project-recipe-drafts',
    'Gợi ý công thức minh họa do dự án tạo',
    null,
    sha256(recipeFile.bytes),
    'database/data/recipe/food_recipes.json',
    'Các bản nháp theo mẫu từ tên thực phẩm; chưa được rà soát và không dùng để tính dưỡng chất.'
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

  const nutrition = nutritionRows.map((row, rowIndex) => ({
    id: `nin-${String(row.code || 'record').replace(/[^A-Za-z0-9._-]/g, '-')}-${rowIndex + 1}`,
    code: String(row.code || ''),
    sourceRecordId: String(row._id || ''),
    sourceRow: rowIndex + 1,
    name: String(row.name_vi || row.name_en || 'Chưa có tên'),
    nameEnglish: typeof row.name_en === 'string' ? row.name_en : null,
    categoryId: row.category_id === undefined || row.category_id === null ? null : String(row.category_id),
    description: typeof row.description === 'string' ? row.description : '',
    imageUrl: safeNinImageUrl(row.image_url ?? row.image),
    components: (Array.isArray(row.nutritional_components) ? row.nutritional_components : []).map(component => ({
      key: typeof component?.key === 'string' ? component.key : '',
      name: typeof component?.name === 'string' ? component.name : '',
      amount: component?.amount === null || component?.amount === undefined || component?.amount === '' ? null : component.amount,
      unit: typeof component?.unit_name === 'string' ? component.unit_name : '',
    })),
    source: nutritionSource,
  }));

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
    'Danh mục nguyên liệu tổng hợp từ bản nháp công thức dự án',
    null,
    sha256(ingredientBytes),
    'database/data/ingredients/ingredients.json',
    'Tên và đơn vị được tổng hợp từ bản nháp công thức CC BY 4.0; các đơn vị/khối lượng chưa được thẩm định.'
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
    notice: `Trong môi trường phát triển/kiểm thử, snapshot dinh dưỡng NIN hỗ trợ tra cứu, tính nhật ký theo gram và các mẫu thực đơn minh họa đủ 6 dưỡng chất. Danh mục có ${ingredientDocument.counts.groceryAvailable.toLocaleString('vi-VN')} mục mua sắm với đơn vị được ghi nhận rõ; nhãn ghép hoặc lựa chọn tùy ý cần rà soát trước khi dùng. Ngân sách dùng midpoint của từng khoảng giá theo nhóm, chỉ là giá prototype và không phải báo giá tại cửa hàng; hai quan sát WinMart chưa rõ ngày chụp không được dùng để tính.`,
  });
  const nutritionBySourceRecordId = new Map();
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
    const recipeRecord = recipeByFoodId.get(foodId) || null;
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
      measurement,
      basis: { amount: 100, unit: 'g', ediblePortion: true },
      nutrition: { values: mapped.values },
      dataType: 'NIN online lookup snapshot',
      qualityWarnings: mapped.warnings,
      recipeDraft: recipeRecord ? {
        id: recipeRecord.id,
        dishType: recipeRecord.dishType || null,
        servingSize: recipeRecord.servingSize || null,
        cookingTimeMinutes: recipeRecord.cookingTimeMinutes ?? null,
        ingredients: recipeRecord.ingredients || [],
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
        note: 'Cơ sở 100 g phần ăn được theo trang tra cứu của Viện; phiên bản sách của bản scrape chưa được xác nhận. Giá trị ngoài phạm vi hỗ trợ được để trống, không tự sửa.',
      },
      catalogVersion: index.version,
    };
    nutritionBySourceRecordId.set(recordId, foodRecord);
    const hasAllCoreNutrients = CORE_NUTRIENT_KEYS.every(key =>
      mapped.values[key]?.status === 'reported' && Number.isFinite(mapped.values[key].value));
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

  const referencedTemplateRecordIds = [...new Set(SNAPSHOT_MEAL_TEMPLATES.flatMap(template => template.items.map(item => item.recordId)))];
  for (const recordId of referencedTemplateRecordIds) {
    if (!allergenEvidenceByRecordId.has(recordId)) throw new Error(`Synthetic allergen fixture is missing planner food ${recordId}.`);
    const food = nutritionBySourceRecordId.get(recordId);
    if (!food) throw new Error(`Snapshot meal template references unknown nutrition record ${recordId}.`);
    const missingKey = CORE_NUTRIENT_KEYS.find(key => food.nutrition.values[key]?.status !== 'reported' || !Number.isFinite(food.nutrition.values[key].value));
    if (missingKey) throw new Error(`Snapshot meal template record ${recordId} is missing core nutrient ${missingKey}.`);
  }

  const snapshotPlannerFoods = referencedTemplateRecordIds.map(recordId => {
    const detail = nutritionBySourceRecordId.get(recordId);
    const values = detail.nutrition.values;
    const per100g = Object.fromEntries(CORE_NUTRIENT_KEYS.map(key => [key, values[key].value]));
    const cookingMinutes = detail.recipeDraft?.cookingTimeMinutes;
    const demoAllergenRecord = allergenEvidenceByRecordId.get(recordId);
    const allergenEvidence = {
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
    };
    const aliases = [
      'món Việt',
      ...(Number.isFinite(cookingMinutes) && cookingMinutes <= 15 ? ['dễ nấu'] : []),
      ...(per100g.sodiumMg <= 250 ? ['ít muối'] : []),
    ];
    return {
      id: detail.id,
      version: `${recordId}-${detail.source.edition}`,
      name: detail.name,
      aliases,
      category: detail.category || 'Món ăn',
      allergens: allergenEvidence.contains,
      mayContainAllergens: allergenEvidence.mayContain,
      crossContactAllergens: allergenEvidence.crossContactRisks,
      allergenEvidence,
      tags: [],
      serving: { amount: 100, unit: 'g', household: '', conversions: [] },
      nutrition: { basis: detail.basis, values },
      per100g,
      provenance: {
        groups: {
          nutrition: {
            sourceId: detail.source.id,
            sourceRecordId: recordId,
            edition: detail.source.edition,
            method: 'Mapped from local NIN lookup snapshot by component key and unit.',
          },
          serving: null,
        },
      },
      source: detail.source,
      review: { status: 'needs-source-verification' },
    };
  });

  const snapshotPlannerCatalog = {
    version: index.version,
    status: 'development-snapshot',
    environmentScope: index.environmentScope,
    sources: [
      {
        id: 'vietnam-nin',
        kind: 'external',
        name: 'Viện Dinh dưỡng Quốc gia · bản tra cứu được cung cấp',
        url: NIN_LOOKUP_URL,
      },
      {
        id: 'project-snapshot-meal-templates',
        kind: 'internal',
        name: 'Mẫu bữa ăn minh họa từ kho dữ liệu cục bộ',
        url: null,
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

  const templateMetaById = new Map();
  const snapshotMealTemplates = SNAPSHOT_MEAL_TEMPLATES.map(template => {
    const instructions = [];
    const priceInputs = [];
    let maxCookingMinutes = 0;
    for (const item of template.items) {
      const detail = nutritionBySourceRecordId.get(item.recordId);
      const method = detail?.recipeDraft?.cookingMethod;
      if (typeof method === 'string' && method.trim()) {
        instructions.push(`${detail.name}: ${method.trim()}`);
      }
      const minutes = detail?.recipeDraft?.cookingTimeMinutes;
      if (Number.isFinite(minutes) && minutes > maxCookingMinutes) maxCookingMinutes = minutes;
      const price = detail?.priceReference;
      const estimate = price?.priceEstimateRangeVnd;
      if (!price?.budgetEligible || price.packageBaseUnit !== 'g' || price.packageAmount !== 100
        || !Number.isSafeInteger(price.budgetPriceVnd) || !estimate) {
        priceInputs.push(null);
      } else {
        priceInputs.push({
          priceId: price.id,
          foodId: detail.id,
          amount: item.grams,
          unit: 'g',
          packageAmount: price.packageAmount,
          packageBaseUnit: price.packageBaseUnit,
          lowVnd: estimate.lowVnd,
          midpointVnd: price.budgetPriceVnd,
          highVnd: estimate.highVnd,
        });
      }
    }
    const preparationTimeMinutes = maxCookingMinutes || 15;
    const hasCompletePrice = priceInputs.length === template.items.length && priceInputs.every(Boolean);
    const midpointCost = hasCompletePrice
      ? priceInputs.reduce((sum, item) => sum + item.midpointVnd * item.amount / item.packageAmount, 0)
      : null;
    templateMetaById.set(template.id, { preparationTimeMinutes });
    return {
      id: template.id,
      version: `snapshot-${index.version}`,
      slot: template.slot,
      name: template.name,
      instructions,
      provenance: {
        sourceId: 'project-snapshot-meal-templates',
        sourceRecordId: template.id,
        edition: index.version,
        method: 'Mẫu bữa ăn minh họa ghép từ các bản ghi đủ 6 dưỡng chất cốt lõi trong snapshot cục bộ.',
      },
      price: hasCompletePrice ? {
        unit: 'VND',
        status: 'estimate',
        amountVnd: Math.round(midpointCost),
        basis: 'template-1x',
        version: `price-midpoint-v1:${index.version}`,
        estimateType: 'category-range-midpoint',
        budgetEligible: true,
        components: priceInputs,
        provenance: {
          sourceId: 'project-price-estimates',
          sourceRecordId: `${template.id}-midpoint-estimate`,
          edition: priceSource.snapshot,
          method: 'Tính tổng midpoint (lowVnd + highVnd) / 2 cho từng giá ước tính theo nhóm, theo lượng gram của mỗi phần; không dùng hai quan sát WinMart chưa rõ ngày chụp.',
        },
      } : { unit: 'VND', status: 'missing' },
      items: template.items.map(item => ({ foodId: `vietnam-nin:${item.recordId}`, grams: item.grams })),
    };
  });

  function enrichPlannedMeal(meal) {
    const meta = templateMetaById.get(meal.id);
    let low = 0;
    let midpoint = 0;
    let high = 0;
    let pricedPortions = 0;
    const portions = Array.isArray(meal.portions) ? meal.portions : [];
    for (const portion of portions) {
      const recordId = String(portion.foodId || '').startsWith('vietnam-nin:')
        ? String(portion.foodId).slice('vietnam-nin:'.length)
        : '';
      const ref = recordId ? nutritionBySourceRecordId.get(recordId)?.priceReference : null;
      const estimate = ref?.priceEstimateRangeVnd;
      if (!ref?.budgetEligible || ref.priceKind !== 'category-estimate' || ref.packageAmount !== 100
        || ref.packageBaseUnit !== 'g' || !Number.isFinite(portion.grams)
        || !Number.isSafeInteger(estimate?.lowVnd) || !Number.isSafeInteger(estimate?.highVnd)
        || !Number.isSafeInteger(ref.budgetPriceVnd)) continue;
      low += (estimate.lowVnd * portion.grams) / 100;
      midpoint += (ref.budgetPriceVnd * portion.grams) / 100;
      high += (estimate.highVnd * portion.grams) / 100;
      pricedPortions += 1;
    }
    const referencePriceSummary = pricedPortions > 0 && pricedPortions === portions.length ? {
      lowVnd: Math.round(low),
      midpointVnd: Math.round(midpoint),
      highVnd: Math.round(high),
      unit: 'VND',
      budgetEligible: true,
      estimateType: 'category-range-midpoint',
      note: 'Ước tính prototype từ midpoint từng khoảng giá theo nhóm; không phải báo giá cửa hàng.',
    } : null;
    return {
      ...meal,
      preparationTimeMinutes: meta?.preparationTimeMinutes ?? 15,
      ...(referencePriceSummary ? { referencePriceSummary } : {}),
    };
  }

  function getFoodReference(foodId) {
    const recordId = String(foodId || '').startsWith('vietnam-nin:')
      ? String(foodId).slice('vietnam-nin:'.length)
      : '';
    const food = recordId ? nutritionBySourceRecordId.get(recordId) : null;
    if (!food) return null;
    return {
      nutritionFoodId: food.id,
      category: food.category,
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
      label: 'Bản nháp công thức dự án · đơn vị tham khảo',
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
    const ingredientValues = item => Array.isArray(item.ingredients)
      ? item.ingredients.flatMap(ingredient => ingredient && typeof ingredient === 'object'
        ? [ingredient.name, ingredient.nutritionFoodCode, ingredient.nutritionFoodId, ingredient.code]
        : [ingredient])
      : [item.ingredients];
    return collection.filter(item => predicate(item) && (!needle || normalizeSearch([
      item.name, item.nameEnglish, item.code, item.sku, item.category, item.subcategory, item.diseaseGroupLabel,
      item.nutritionFoodCode, item.nutritionFoodId,
      item.description, item.provenance?.section, ...ingredientValues(item), ...(item.tags || []),
    ].filter(Boolean).join(' ')).includes(needle)));
  }

  const foodSourceLimitations = [
    'Khẩu phần mặc định là 100 g phần ăn được theo cổng tra cứu của Viện; edition sách trong snapshot chưa xác định.',
    'Dưỡng chất thiếu hoặc ngoài phạm vi kiểm tra hiển thị là chưa có dữ liệu; không được xem là 0.',
    'Bản nháp công thức và khoảng giá kèm theo chỉ mang tính tham khảo; dữ liệu không xác nhận dị ứng hay thay thế tư vấn y tế.',
  ];

  return Object.freeze({
    index,
    searchNutrition(query) { return search(nutrition, query); },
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
        mealTemplates: snapshotMealTemplates,
        enrichMeal: enrichPlannedMeal,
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
      const snapshotLimitations = ['Khẩu phần mặc định là 100 g phần ăn được theo cổng tra cứu của Viện; edition sách trong snapshot chưa xác định.', 'Dưỡng chất thiếu hoặc ngoài phạm vi kiểm tra hiển thị là chưa có dữ liệu; không được xem là 0.', 'Dữ liệu không xác nhận dị ứng hoặc thay thế tư vấn y tế; chỉ các mẫu cố định trong môi trường phát triển/kiểm thử mới dùng snapshot này để minh họa kế hoạch.'];
      return Object.freeze({
        async search(query, { page = 1 } = {}) {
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
          const needle = normalizeSearch(query);
          const categoryNeedle = normalizeSearch(category);
          const matches = catalogFoods.filter(({ browse, food }) => {
            const categoryMatch = !categoryNeedle
              || food.measurement.group === category
              || normalizeSearch(food.measurement.categoryLabel) === categoryNeedle;
            if (!categoryMatch) return false;
            if (!needle) return true;
            return normalizeSearch([
              browse.name,
              browse.nameEnglish,
              browse.code,
              food.category,
            ].filter(Boolean).join(' ')).includes(needle);
          });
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
          const food = nutritionBySourceRecordId.get(recordId);
          if (!food) {
            const error = new Error('Không tìm thấy bản ghi trong snapshot dinh dưỡng.');
            error.code = 'INVALID_FOOD_ID';
            throw error;
          }
          return food;
        },
      });
    },
  });
}

module.exports = { DEFAULT_DATA_DIRECTORY, SNAPSHOT_MEAL_TEMPLATES, loadDatabaseBrowser, mapSnapshotNutrition, normalizeSearch, numberOrNull, parseCsv, readGeneratedDataset, readNutritionLinkedDataset, safeNinImageUrl, sha256, validateAlignedRecords };
