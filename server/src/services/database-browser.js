const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const DEFAULT_DATA_DIRECTORY = path.resolve(__dirname, '../../..', 'database/data');
const NIN_URL = 'https://chuyentrang.viendinhduong.vn/viewfilenew/vi/thu-vien-sach-chuyen-nganh/189/1.html';
const RECIPE_REPOSITORY_URL = 'https://github.com/QuocAn55/A-New-Dataset-and-Empirical-Evaluation-for-Vietnamese-Food-Recommendation-System';
const RECIPE_PAPER_URL = 'https://aclanthology.org/2024.paclic-1.4/';
const WINMART_URL = 'https://winmart.vn/';
const NIN_LOOKUP_URL = 'https://viendinhduong.vn/vi/cong-cu-va-tien-ich/gia-tri-dinh-duong-thuc-pham';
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
  return createHash('sha256').update(bytes).digest('hex');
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

function buildRatingSummaries(rows) {
  const summaries = new Map();
  for (const row of rows) {
    const foodId = String(row.foodId || '').trim();
    const rating = numberOrNull(row.rating);
    if (!foodId || rating === null || rating < 0 || rating > 5) continue;
    const current = summaries.get(foodId) || { total: 0, count: 0 };
    current.total += rating;
    current.count += 1;
    summaries.set(foodId, current);
  }
  return summaries;
}

function createSource(id, name, url, snapshot, file, notes) {
  return { id, name, url, snapshot, file, notes };
}

function loadDatabaseBrowser({ dataDirectory = DEFAULT_DATA_DIRECTORY } = {}) {
  const nutritionBytes = readBytes(dataDirectory, 'Nutrition/vdd_mon_an.json');
  const nutritionRows = JSON.parse(nutritionBytes.toString('utf8'));
  if (!Array.isArray(nutritionRows)) throw new Error('Nutrition snapshot must contain an array.');

  const recipeFile = readCsv(dataDirectory, 'recipe/Clean Dataset/foods.csv');
  const ratingFile = readCsv(dataDirectory, 'recipe/Clean Dataset/ratings.csv');
  const priceFile = readCsv(dataDirectory, 'price/winmart_prices.csv');
  const categoryBytes = readBytes(dataDirectory, 'price/winmart_categories.json');
  const priceCategories = JSON.parse(categoryBytes.toString('utf8'));
  if (!Array.isArray(priceCategories)) throw new Error('Price categories snapshot must contain an array.');

  const ratingSummaries = buildRatingSummaries(ratingFile.rows);
  const nutritionSource = createSource(
    'vietnam-nin-lookup-scrape',
    'Viện Dinh dưỡng Quốc gia Việt Nam — bảng tra cứu được người dùng thu thập',
    NIN_URL,
    sha256(nutritionBytes),
    'database/data/Nutrition/vdd_mon_an.json',
    'Giữ nguyên thành phần và đơn vị từ tệp đầu vào; phiên bản sách và cơ sở khẩu phần của bản scrape chưa được xác nhận.'
  );
  const recipeSource = createSource(
    'vifoodrec',
    'ViFoodRec — Chi Thanh Dang, Thuy Hong Thi Dang và Quoc An Tran Huynh',
    RECIPE_REPOSITORY_URL,
    sha256(recipeFile.bytes),
    'database/data/recipe/Clean Dataset/foods.csv',
    'README của bộ dữ liệu mô tả dữ liệu món ăn được thu thập từ Cooky và Mon Ngon Moi Ngay; các giá trị dinh dưỡng giữ nguyên như nguồn và không có cơ sở khẩu phần đã xác nhận.'
  );
  const ratingSource = createSource(
    'vifoodrec-ratings',
    'ViFoodRec — dữ liệu xếp hạng',
    RECIPE_PAPER_URL,
    sha256(ratingFile.bytes),
    'database/data/recipe/Clean Dataset/ratings.csv',
    'Chỉ tổng hợp theo mã món; không trả về mã người dùng. Tác giả mô tả một phần giá trị bị thiếu đã được điền bằng trung vị.'
  );
  const priceSource = createSource(
    'winmart-price-scrape',
    'WinMart — bản giá được người dùng thu thập',
    WINMART_URL,
    sha256(priceFile.bytes),
    'database/data/price/winmart_prices.csv',
    'Ngày chụp giá không có trong tệp; giá có thể đã thay đổi và chỉ dùng để tham khảo trong prototype.'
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
    imageUrl: typeof row.image_url === 'string' ? row.image_url : null,
    components: (Array.isArray(row.nutritional_components) ? row.nutritional_components : []).map(component => ({
      key: typeof component?.key === 'string' ? component.key : '',
      name: typeof component?.name === 'string' ? component.name : '',
      amount: component?.amount === null || component?.amount === undefined || component?.amount === '' ? null : component.amount,
      unit: typeof component?.unit_name === 'string' ? component.unit_name : '',
    })),
    source: nutritionSource,
  }));

  const recipes = recipeFile.rows.map((row, index) => {
    const sourceId = String(row.food_id || '').trim();
    const rating = ratingSummaries.get(sourceId);
    return {
      id: `vifoodrec-${sourceId || 'row'}-${index + 1}`,
      sourceRecordId: sourceId,
      sourceRow: index + 1,
      name: String(row.dish_name || 'Chưa có tên'),
      description: String(row.description || ''),
      dishType: String(row.dish_type || ''),
      servingSize: String(row.serving_size || ''),
      cookingTimeMinutes: numberOrNull(row.cooking_time),
      ingredients: String(row.ingredients || ''),
      cookingMethod: String(row.cooking_method || ''),
      tags: String(row.dish_tags || '').split(',').map(tag => tag.trim()).filter(Boolean),
      nutritionAsPublished: {
        energyKcal: numberOrNull(row.calories),
        fatG: numberOrNull(row.fat),
        fiberG: numberOrNull(row.fiber),
        sugarG: numberOrNull(row.sugar),
        proteinG: numberOrNull(row.protein),
        basis: 'Cơ sở khẩu phần không được ghi rõ trong tệp nguồn; không dùng để tính theo gram.',
      },
      imageUrl: String(row.image_link || '') || null,
      ratingSummary: rating ? { average: Math.round((rating.total / rating.count) * 100) / 100, count: rating.count } : null,
      source: recipeSource,
    };
  });

  const prices = priceFile.rows.map((row, index) => ({
    id: `winmart-${String(row.sku || index + 1).replace(/[^A-Za-z0-9._-]/g, '-')}`,
    sku: String(row.sku || ''),
    name: String(row.name || ''),
    category: String(row.parent_category || ''),
    subcategory: String(row.sub_category || ''),
    categorySlug: String(row.category_slug || ''),
    priceVnd: numberOrNull(row.price_vnd),
    salePriceVnd: numberOrNull(row.sale_price_vnd),
    effectivePriceVnd: numberOrNull(row.effective_price_vnd),
    packageUnit: String(row.unit || ''),
    packageAmount: numberOrNull(row.parsed_amount),
    packageBaseUnit: String(row.parsed_base_unit || ''),
    pricePer100BaseUnitsVnd: numberOrNull(row.price_per_100_base_unit_vnd),
    url: String(row.url || '') || null,
    sourceRow: index + 1,
    source: priceSource,
  }));

  const sources = [nutritionSource, recipeSource, ratingSource, priceSource];
  const version = createHash('sha256').update(sources.map(source => `${source.id}:${source.snapshot}`).join('\n')).digest('hex').slice(0, 16);
  const index = Object.freeze({
    version: `local-${version}`,
    environmentScope: 'development-and-test-only',
    counts: { nutrition: nutrition.length, recipes: recipes.length, ratings: ratingFile.rows.length, prices: prices.length, priceCategories: priceCategories.length },
    priceCategories: priceCategories.map(category => ({
      name: String(category.sub_category || ''),
      parent: String(category.parent_category || ''),
      slug: String(category.slug || ''),
    })),
    sources,
    notice: 'Bản chụp tham khảo để tra cứu và ghi nhận dinh dưỡng trong môi trường phát triển; chưa được thẩm định lâm sàng. Dữ liệu này không tự tạo kế hoạch ăn uống, xác nhận an toàn dị ứng hoặc tính ngân sách.',
  });
  const nutritionBySourceRecordId = new Map();
  for (const [rowIndex, row] of nutritionRows.entries()) {
    const browseRecord = nutrition[rowIndex];
    const recordId = browseRecord.id.replace(/^nin-/, '');
    const sourceReference = `sha256:${nutritionSource.snapshot}#/database/data/Nutrition/vdd_mon_an.json/${rowIndex}`;
    const mapped = mapSnapshotNutrition(row.nutritional_components, sourceReference);
    nutritionBySourceRecordId.set(recordId, {
      id: `vietnam-nin:${recordId}`,
      name: browseRecord.name,
      nameEnglish: browseRecord.nameEnglish,
      categoryId: browseRecord.categoryId,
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
    });
  }

  function search(collection, query, predicate = () => true) {
    const needle = normalizeSearch(query);
    return collection.filter(item => predicate(item) && (!needle || normalizeSearch([
      item.name, item.nameEnglish, item.code, item.sku, item.category, item.subcategory,
      item.description, item.ingredients, ...(item.tags || []),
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
    createNutritionFoodSource() {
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
            limitations: ['Khẩu phần mặc định là 100 g phần ăn được theo cổng tra cứu của Viện; edition sách trong snapshot chưa xác định.', 'Dưỡng chất thiếu hoặc ngoài phạm vi kiểm tra hiển thị là chưa có dữ liệu; không được xem là 0.', 'Không dùng snapshot này để tạo thực đơn cá nhân hoặc đánh giá dị ứng.'],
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

module.exports = { DEFAULT_DATA_DIRECTORY, loadDatabaseBrowser, mapSnapshotNutrition, normalizeSearch, numberOrNull, parseCsv, buildRatingSummaries };
