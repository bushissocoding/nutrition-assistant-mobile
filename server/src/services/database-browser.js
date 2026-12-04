const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { classifyFoodMeasurement } = require('./food-measurement');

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
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi').trim().replace(/\s+/g, ' ');
}

function numberOrNull(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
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

  const hospitalDietBytes = readBytes(dataDirectory, 'hospital-diets/hospital_diets.json');
  const hospitalDietDocument = JSON.parse(hospitalDietBytes.toString('utf8'));
  const hospitalDiets = hospitalDietDocument.records;
  if (!Array.isArray(hospitalDiets)) throw new Error('Hospital diet dataset must contain a records array.');

  // Generated files store the source digest with LF line endings; normalize for the alignment check
  // so a Windows checkout does not appear to contain changed nutrition data after CRLF conversion.
  const nutritionSnapshot = sha256(Buffer.from(nutritionBytes.toString('utf8').replace(/\r\n/g, '\n')));
  const recipeFile = readGeneratedDataset(dataDirectory, 'recipe/generated_recipes.json', nutritionSnapshot);
  const priceFile = readGeneratedDataset(dataDirectory, 'price/generated_prices.json', nutritionSnapshot);
  const nutritionSource = createSource(
    'vietnam-nin-lookup-scrape',
    'Viện Dinh dưỡng Quốc gia Việt Nam — bảng tra cứu được người dùng thu thập',
    NIN_URL,
    sha256(nutritionBytes),
    'database/data/Nutrition/vdd_mon_an.json',
    'Giữ nguyên thành phần và đơn vị từ tệp đầu vào; phiên bản sách và cơ sở khẩu phần của bản scrape chưa được xác nhận.'
  );
  const recipeSource = createSource(
    'project-generated-recipes',
    'Gợi ý công thức minh họa do dự án tạo',
    null,
    sha256(recipeFile.bytes),
    'database/data/recipe/generated_recipes.json',
    'Các bản nháp do mẫu tạo từ tên thực phẩm; chưa được rà soát và không dùng để tính dưỡng chất.'
  );
  const priceSource = createSource(
    'project-generated-price-estimates',
    'Ước tính giá minh họa do dự án tạo',
    null,
    sha256(priceFile.bytes),
    'database/data/price/generated_prices.json',
    'Khoảng giá có độ tin cậy thấp; không phải báo giá tại cửa hàng và không dùng để tính ngân sách.'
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
  validateAlignedRecords(recipeRecords, nutrition, 'Generated recipes', { onePerFood: true });
  validateAlignedRecords(priceRecords, nutrition, 'Generated prices', { onePerFood: true });
  const recipes = recipeRecords.map(record => ({
    ...record,
    source: { ...record.source, snapshot: recipeSource.snapshot, file: recipeSource.file },
  }));
  const prices = priceRecords.map(record => ({
    ...record,
    subcategory: '',
    categorySlug: normalizeSearch(record.category).replace(/\s+/g, '-'),
    source: record.priceKind === 'observed-exact-name-match'
      ? { ...record.source, url: record.url || WINMART_URL, file: 'database/data/price/winmart_prices.csv' }
      : { ...record.source, snapshot: priceSource.snapshot, file: priceSource.file },
  }));
  const matchedPrice = priceRecords.find(record => record.priceKind === 'observed-exact-name-match');
  const winmartSource = matchedPrice
    ? createSource('winmart-price-snapshot', 'WinMart — bản giá được cung cấp, ngày chụp chưa xác định', WINMART_URL, matchedPrice.source.snapshot, 'database/data/price/winmart_prices.csv', 'Chỉ giữ các sản phẩm khớp chính xác với tên thực phẩm; ngày chụp không có và không phải báo giá hiện tại.')
    : null;
  const priceCategories = [...new Set(prices.map(price => price.category))].sort().map(name => ({
    name,
    parent: 'Ước tính theo nhóm',
    slug: normalizeSearch(name).replace(/\s+/g, '-'),
  }));
  const sources = [nutritionSource, recipeSource, priceSource, hospitalDietSource, ...(winmartSource ? [winmartSource] : [])];
  const version = createHash('sha256').update(sources.map(source => `${source.id}:${source.snapshot}`).join('\n')).digest('hex').slice(0, 16);
  const index = Object.freeze({
    version: `local-${version}`,
    environmentScope: 'development-and-test-only',
    counts: {
      nutrition: nutrition.length,
      recipes: recipes.length,
      prices: prices.length,
      exactPriceMatches: prices.filter(price => price.priceKind === 'observed-exact-name-match').length,
      generatedPriceEstimates: prices.filter(price => price.priceKind === 'generated-category-estimate').length,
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
    notice: `Có ${recipes.length.toLocaleString('vi-VN')} bản nháp công thức tạo tự động; ${priceRecords.filter(price => price.priceKind === 'generated-category-estimate').length.toLocaleString('vi-VN')} trong ${prices.length.toLocaleString('vi-VN')} giá là khoảng ước tính minh họa, còn ${prices.filter(price => price.priceKind === 'observed-exact-name-match').length.toLocaleString('vi-VN')} quan sát WinMart chưa rõ ngày chụp. Các bản ghi được nối bằng mã dòng dinh dưỡng nhưng chưa được thẩm định; không dùng để tính dinh dưỡng, lập thực đơn hoặc tính ngân sách.`,
  });
  const nutritionBySourceRecordId = new Map();
  const catalogFoods = [];
  const categoryCounts = new Map();
  for (const [rowIndex, row] of nutritionRows.entries()) {
    const browseRecord = nutrition[rowIndex];
    const recordId = browseRecord.id.replace(/^nin-/, '');
    const sourceReference = `sha256:${nutritionSource.snapshot}#/database/data/Nutrition/vdd_mon_an.json/${rowIndex}`;
    const mapped = mapSnapshotNutrition(row.nutritional_components, sourceReference);
    const measurement = classifyFoodMeasurement({
      name: browseRecord.name,
      nameEnglish: browseRecord.nameEnglish,
      categoryId: browseRecord.categoryId,
    });
    const foodRecord = {
      id: `vietnam-nin:${recordId}`,
      name: browseRecord.name,
      nameEnglish: browseRecord.nameEnglish,
      categoryId: browseRecord.categoryId,
      category: measurement.categoryLabel,
      measurement,
      basis: { amount: 100, unit: 'g', ediblePortion: true },
      nutrition: { values: mapped.values },
      dataType: 'NIN online lookup snapshot',
      qualityWarnings: mapped.warnings,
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

  return Object.freeze({
    index,
    searchNutrition(query) { return search(nutrition, query); },
    searchRecipes(query) { return search(recipes, query); },
    searchPrices(query, category) {
      const categoryKey = normalizeSearch(category);
      return search(prices, query, item => !categoryKey || normalizeSearch(item.category) === categoryKey || normalizeSearch(item.subcategory) === categoryKey || normalizeSearch(item.categorySlug) === categoryKey);
    },
    searchHospitalDiets(query, { category = '', conditionType = '' } = {}) {
      const categoryKey = normalizeSearch(category);
      return search(hospitalDiets, query, item => (!categoryKey
        || normalizeSearch(item.diseaseGroup) === categoryKey
        || normalizeSearch(item.diseaseGroupLabel) === categoryKey)
        && (!conditionType || item.conditionTypes.includes(conditionType)));
    },
    createNutritionFoodSource() {
      const snapshotLimitations = ['Khẩu phần mặc định là 100 g phần ăn được theo cổng tra cứu của Viện; edition sách trong snapshot chưa xác định.', 'Dưỡng chất thiếu hoặc ngoài phạm vi kiểm tra hiển thị là chưa có dữ liệu; không được xem là 0.', 'Không dùng snapshot này để tạo thực đơn cá nhân hoặc đánh giá dị ứng.'];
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
            limitations: snapshotLimitations,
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

module.exports = { DEFAULT_DATA_DIRECTORY, loadDatabaseBrowser, mapSnapshotNutrition, normalizeSearch, numberOrNull, parseCsv, readGeneratedDataset, safeNinImageUrl, sha256, validateAlignedRecords };
