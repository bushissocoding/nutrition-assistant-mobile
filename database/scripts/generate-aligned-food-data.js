const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { parseCsv } = require('../../server/src/services/database-browser');

const ROOT = path.resolve(__dirname, '../..');
const DATA = path.join(ROOT, 'database/data');
const CREATED_ON = '2026-12-02';
const nutritionPath = path.join(DATA, 'Nutrition/vdd_mon_an.json');
const pricesCsvPath = path.join(DATA, 'price/winmart_prices.csv');
const pricesJsonPath = path.join(DATA, 'price/winmart_prices.json');
const foodPricesPath = path.join(DATA, 'price/food_prices.json');
const foodPricesCsvPath = path.join(DATA, 'price/food_prices.csv');
const foodRecipesPath = path.join(DATA, 'recipe/food_recipes.json');
const foodRecipesCsvPath = path.join(DATA, 'recipe/food_recipes.csv');

const PRICE_BASELINES_VND_PER_100 = Object.freeze({
  produce: 7500,
  fruit: 6990,
  meat: 19990,
  seafood: 30862,
  dairy: 18844,
  grain: 3780,
  bakery: 18571,
  snacks: 33200,
  seasonings: 12550,
  drinks: 20091,
  eggsAndTofu: 4353,
  prepared: 22460,
  instantFood: 16773,
  other: 12550,
});

const PRICE_REFERENCES = Object.freeze([
  { name: 'Bắp cải trắng', priceVnd: 27000, packageAmount: null, packageUnit: 'unit not stated', url: 'https://winmart.vn/products/bap-cai-trang--s10054020' },
  { name: 'Cải bó xôi gói 300g', priceVnd: 22500, packageAmount: 300, packageUnit: 'g', url: 'https://winmart.vn/products/cai-bo-xoi-300g--s10281704' },
  { name: 'Nấm kim châm 150g', priceVnd: 14900, packageAmount: 150, packageUnit: 'g', url: 'https://winmart.vn/products/nam-kim-cham-150g--s10053991' },
  { name: 'Giá đỗ 300g', priceVnd: 9000, packageAmount: 300, packageUnit: 'g', url: 'https://winmart.vn/products/gia-do-300g--s10281716' },
  { name: 'Cần tây lớn WinEco', priceVnd: 47900, packageAmount: null, packageUnit: 'unit not stated', url: 'https://winmart.vn/products/wineco-can-tay-lon-l1--s10054767' },
]);

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function normalize(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLocaleLowerCase('vi-VN')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function words(value) {
  return new Set(normalize(value).split(/\s+/).filter(Boolean));
}

function classifyFood(name) {
  const tokens = words(name);
  const has = (...values) => values.some(value => tokens.has(value));
  const text = normalize(name);
  if (/sua|pho mai|sua chua|sua tuoi|sua bot|sua dau nanh|sua de/.test(text)) return 'dairy';
  if (/(^| )(tom|muc|cua|oc|hen|ngheu|so|trach|luon)( |$)/.test(text)
    || /(^| )ca (trich|nuc|ngu|thu|hoi|ro|tre|chim|basa|loc|com|duoi|song|bien)( |$)/.test(text)) return 'seafood';
  if (/(^| )(thit|heo|lon|ga|vit|ngan|suon|gio|cha|xuc|nai|bo)( |$)/.test(text) && !/qua bo|bo vo|bo sap/.test(text)) {
    if (has('canh', 'bun', 'pho', 'chao', 'com', 'mien', 'hu', 'tieu', 'goi', 'banh', 'xoi', 'soup', 'kho', 'xao', 'chien', 'hap', 'nuong', 'rang')) return 'prepared';
    return 'meat';
  }
  if (/(qua bo|bo vo|bo sap|xoai|chuoi|cam|buoi|dua|tao|vai|nhan|mit|le|nho|oi|sau rieng|quyt|kiwi|na|hong|chom chom|thanh long|mang cut|du du|du hau|khoai lang)/.test(text)) return 'fruit';
  if (has('trung', 'dau hu', 'dau phu', 'dau non')) return 'eggsAndTofu';
  if (has('gao', 'nep', 'com', 'bun', 'pho', 'mien', 'mi', 'hu', 'tieu', 'khoai', 'san', 'ngo', 'lua', 'yach')) {
    if (has('banh', 'keo', 'che', 'kem')) return 'bakery';
    return 'grain';
  }
  if (has('rau', 'cai', 'nam', 'mang', 'hanh', 'toi', 'gung', 'xa', 'lach', 'can', 'tay', 'gia', 'do', 'bi', 'muop', 'cu')) return 'produce';
  if (has('nuoc', 'tra', 'cafe', 'phe', 'sinh', 'to', 'ep')) return 'drinks';
  if (has('muoi', 'mam', 'tuong', 'dau', 'duong', 'tieu', 'giam', 'sa')) return 'seasonings';
  if (has('banh', 'keo', 'che', 'kem', 'mut')) return 'snacks';
  if (has('pho', 'bun', 'chao', 'com', 'mi', 'soup', 'sup', 'canh', 'sot', 'kho', 'xao', 'chien', 'hap', 'luoc', 'nuong', 'rang', 'om')) return 'prepared';
  return 'other';
}

function categoryLabel(group) {
  return ({
    produce: 'Rau củ', fruit: 'Trái cây', meat: 'Thịt', seafood: 'Hải sản', dairy: 'Sữa và chế phẩm',
    grain: 'Ngũ cốc và tinh bột', bakery: 'Bánh và món ngọt', snacks: 'Bánh kẹo', seasonings: 'Gia vị',
    drinks: 'Đồ uống', eggsAndTofu: 'Trứng và đậu hũ', prepared: 'Món chế biến', instantFood: 'Thực phẩm ăn liền', other: 'Khác',
  })[group] || 'Khác';
}

function estimateFor(group, foodCode) {
  const base = PRICE_BASELINES_VND_PER_100[group] || PRICE_BASELINES_VND_PER_100.other;
  const suffix = Number.parseInt(sha256(Buffer.from(foodCode)).slice(0, 4), 16) % 25;
  const center = Math.round(base * (0.88 + suffix / 100) / 100) * 100;
  const low = Math.max(100, Math.floor(center * 0.75 / 100) * 100);
  const high = Math.ceil(center * 1.25 / 100) * 100;
  return { lowVnd: low, typicalVnd: center, highVnd: high };
}

function inferredMethod(name, group) {
  const tokens = words(name);
  const has = (...values) => values.some(value => tokens.has(value));
  if (has('luoc')) return 'boil';
  if (has('hap')) return 'steam';
  if (has('xao', 'rang')) return 'stir-fry';
  if (has('kho', 'om')) return 'braise';
  if (has('nuong')) return 'grill';
  if (has('chien')) return 'pan-fry';
  if (has('canh', 'soup', 'sup', 'chao', 'pho', 'bun', 'mien', 'tieu')) return 'simmer';
  if (group === 'fruit') return 'fresh-serving';
  if (group === 'drinks' || group === 'dairy') return 'serve';
  if (group === 'bakery' || group === 'snacks') return 'assemble';
  if (group === 'seafood') return 'steam';
  if (group === 'meat') return 'stir-fry';
  if (group === 'produce') return 'stir-fry';
  return 'serve';
}

function recipeDraft(food, group, rowIndex) {
  const name = String(food.name_vi || food.name_en || 'Thực phẩm mẫu').trim();
  const method = inferredMethod(name, group);
  const nutritionFoodId = `vietnam-nin:${String(food.code).replace(/[^A-Za-z0-9._-]/g, '-')}-${rowIndex + 1}`;
  const main = { name, amount: 200, unit: 'g', nutritionFoodCode: food.code, nutritionFoodId, role: 'linked-demo-food' };
  let support = [];
  let steps;
  if (method === 'boil' || method === 'steam') {
    support = [{ name: 'Nước', amount: 500, unit: 'ml' }, { name: 'Muối', amount: 2, unit: 'g' }];
    steps = [`Rửa và sơ chế ${name} theo cách phù hợp với nguyên liệu.`, `Đun sôi nước rồi ${method === 'steam' ? 'hấp' : 'luộc'} đến khi đạt độ mềm mong muốn.`, 'Nêm nhẹ, chia một phần và dùng nóng.'];
  } else if (method === 'stir-fry' || method === 'pan-fry') {
    support = [{ name: 'Dầu ăn', amount: 10, unit: 'ml' }, { name: 'Tỏi băm', amount: 5, unit: 'g' }, { name: 'Gia vị', amount: 3, unit: 'g' }];
    steps = [`Sơ chế ${name} thành phần vừa ăn.`, `Làm nóng dầu, phi thơm tỏi rồi ${method === 'pan-fry' ? 'áp chảo' : 'xào'} nguyên liệu đến khi chín phù hợp.`, 'Nêm vừa khẩu vị và dùng ngay.'];
  } else if (method === 'braise') {
    support = [{ name: 'Nước', amount: 120, unit: 'ml' }, { name: 'Nước mắm', amount: 10, unit: 'ml' }, { name: 'Đường', amount: 4, unit: 'g' }];
    steps = [`Sơ chế ${name} theo cách phù hợp với nguyên liệu.`, 'Cho nguyên liệu cùng nước và gia vị vào nồi, đun nhỏ lửa đến khi chín mềm.', 'Nếm lại gia vị và dùng nóng.'];
  } else if (method === 'grill') {
    support = [{ name: 'Dầu ăn', amount: 5, unit: 'ml' }, { name: 'Gia vị', amount: 4, unit: 'g' }];
    steps = [`Sơ chế ${name} và thấm khô bề mặt.`, 'Thoa lượng dầu và gia vị vừa phải, nướng đến khi chín phù hợp.', 'Để nghỉ ngắn rồi chia phần dùng.'];
  } else if (method === 'simmer') {
    support = [{ name: 'Nước dùng hoặc nước', amount: 300, unit: 'ml' }, { name: 'Rau thơm', amount: 10, unit: 'g' }, { name: 'Gia vị', amount: 4, unit: 'g' }];
    steps = [`Chuẩn bị ${name} và các thành phần phụ.`, 'Đun phần nước dùng, thêm nguyên liệu chính và nấu nhỏ lửa đến khi nóng đều.', 'Thêm rau thơm, nêm vừa khẩu vị rồi dùng nóng.'];
  } else if (method === 'fresh-serving' || method === 'assemble' || method === 'serve') {
    support = group === 'fruit' ? [{ name: 'Sữa chua không đường (tùy chọn)', amount: 80, unit: 'g' }] : [];
    steps = [`Kiểm tra và sơ chế ${name} theo hướng dẫn bảo quản hoặc nhãn sản phẩm.`, 'Chia thành một phần dùng thử; có thể thêm thành phần phụ tùy chọn nếu phù hợp.', 'Dùng ngay sau khi chuẩn bị.'];
  }
  return {
    id: `recipe-${food.code}-${rowIndex + 1}`,
    nutritionFoodCode: food.code,
    nutritionFoodId,
    nutritionSourceRow: rowIndex + 1,
    name,
    description: 'Bản nháp gợi ý theo tên thực phẩm; công thức và khẩu phần chưa được kiểm tra.',
    dishType: `Gợi ý minh họa · ${categoryLabel(group)}`,
    servingSize: '1 phần minh họa; khối lượng chưa được thẩm định',
    cookingTimeMinutes: method === 'fresh-serving' || method === 'serve' || method === 'assemble' ? 5 : 20,
    ingredients: [main, ...support],
    cookingMethod: steps.join(' '),
    tags: ['draft', group],
    nutritionUsage: 'Chỉ liên kết tới mã thực phẩm để tra cứu; thành phần và cách làm chưa được kiểm chứng nên không dùng để tính dinh dưỡng.',
    budgetUsage: 'Không dùng để tính ngân sách; các nguyên liệu phụ chưa có ánh xạ giá đầy đủ.',
    status: 'draft',
    creationMethod: 'nutrition-assistant-template-v1',
    source: { id: 'project-recipe-drafts', name: 'Gợi ý công thức minh họa do dự án', url: null, createdOn: CREATED_ON },
  };
}

function serializeCsv(rows, headers = [...new Set(rows.flatMap(row => Object.keys(row)))]) {
  const escape = value => {
    const text = value === null || value === undefined
      ? ''
      : typeof value === 'object' ? JSON.stringify(value) : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `${headers.join(',')}\n${rows.map(row => headers.map(header => escape(row[header])).join(',')).join('\n')}${rows.length ? '\n' : ''}`;
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function main() {
  const nutritionBytes = fs.readFileSync(nutritionPath);
  const nutrition = JSON.parse(nutritionBytes.toString('utf8'));
  if (!Array.isArray(nutrition) || nutrition.length === 0) throw new Error('Nutrition input must be a non-empty JSON array.');
  const csvBytes = fs.readFileSync(pricesCsvPath);
  const csvRows = parseCsv(csvBytes);
  const headers = csvRows.length ? Object.keys(csvRows[0]) : [];
  const nutritionByName = new Map();
  const seenNutritionIds = new Set();
  for (const [rowIndex, food] of nutrition.entries()) {
    const name = normalize(food.name_vi || food.name_en);
    const code = String(food.code || '').trim();
    if (!name || !code) throw new Error(`Nutrition name/code is missing: ${name} (${code}).`);
    const sourceIdentity = `${code}-${rowIndex + 1}`;
    if (seenNutritionIds.has(sourceIdentity)) throw new Error(`Nutrition source identity is duplicated: ${sourceIdentity}.`);
    seenNutritionIds.add(sourceIdentity);
    const matches = nutritionByName.get(name) || [];
    matches.push({ food, rowIndex });
    nutritionByName.set(name, matches);
  }

  const inputPriceSnapshot = sha256(csvBytes);
  const exactPriceRows = [];
  const exactPricesByCode = new Map();
  for (const [index, row] of csvRows.entries()) {
    const nameMatches = nutritionByName.get(normalize(row.name)) || [];
    if (nameMatches.length !== 1) continue;
    const [{ food, rowIndex }] = nameMatches;
    const matched = { ...row, _sourceRow: index + 1 };
    exactPriceRows.push(matched);
    const matches = exactPricesByCode.get(`${food.code}-${rowIndex + 1}`) || [];
    matches.push(matched);
    exactPricesByCode.set(`${food.code}-${rowIndex + 1}`, matches);
  }

  const priceRecords = [];
  for (const [rowIndex, food] of nutrition.entries()) {
    const code = String(food.code).trim();
    const nutritionFoodId = `vietnam-nin:${code.replace(/[^A-Za-z0-9._-]/g, '-')}-${rowIndex + 1}`;
    const group = classifyFood(food.name_vi || food.name_en);
    const exactMatches = exactPricesByCode.get(`${code}-${rowIndex + 1}`) || [];
    if (exactMatches.length) {
      for (const row of exactMatches) {
        priceRecords.push({
          id: `winmart-${String(row.sku || code).replace(/[^A-Za-z0-9._-]/g, '-')}`,
          nutritionFoodCode: code,
          nutritionFoodId,
          nutritionSourceRow: rowIndex + 1,
          name: String(row.name || food.name_vi),
          category: categoryLabel(group),
          priceKind: 'observed-exact-name-match',
          priceStatus: 'observed-undated',
          sku: String(row.sku || ''),
          packageAmount: Number(row.parsed_amount) || null,
          packageBaseUnit: String(row.parsed_base_unit || ''),
          effectivePriceVnd: Number(row.effective_price_vnd) || null,
          pricePer100BaseUnitsVnd: Number(row.price_per_100_base_unit_vnd) || null,
          priceEstimateRangeVnd: null,
          url: String(row.url || '') || null,
          sourceRow: row._sourceRow,
          source: {
            id: 'winmart-price-scrape',
            name: 'WinMart price snapshot supplied with the project',
            snapshot: inputPriceSnapshot,
            capturedOn: null,
            note: 'Exact normalized product-name match. Snapshot date is not recorded; this is not a current quote.',
          },
        });
      }
      continue;
    }

    const estimate = estimateFor(group, code);
    priceRecords.push({
      id: `price-estimate-${code}-${rowIndex + 1}`,
      nutritionFoodCode: code,
      nutritionFoodId,
      nutritionSourceRow: rowIndex + 1,
      name: String(food.name_vi || food.name_en || 'Thực phẩm mẫu'),
      category: categoryLabel(group),
      priceKind: 'category-estimate',
      priceStatus: 'estimate-not-a-retail-quote',
      sku: null,
      packageAmount: 100,
      packageBaseUnit: group === 'drinks' || group === 'dairy' ? 'ml' : 'g',
      effectivePriceVnd: null,
      pricePer100BaseUnitsVnd: null,
      priceEstimateRangeVnd: estimate,
      estimateMethod: 'Deterministic category range based on broad price bands from the supplied price snapshot and WinMart example listings; not a product quote.',
      estimateConfidence: 'low',
      budgetEligible: false,
      url: null,
      source: { id: 'project-price-estimates', name: 'Prototype category price estimate', createdOn: CREATED_ON },
    });
  }

  const recipeRecords = nutrition.map((food, rowIndex) => recipeDraft(food, classifyFood(food.name_vi || food.name_en), rowIndex));
  const filteredPriceCsv = serializeCsv(exactPriceRows, headers);
  const retainedSourceRows = exactPriceRows.map(({ _sourceRow, ...row }) => row);
  const retainedPriceJson = retainedSourceRows.map(row => ({
    sku: row.sku,
    name: row.name,
    category: row.parent_category,
    subcategory: row.sub_category,
    effectivePriceVnd: Number(row.effective_price_vnd) || null,
    packageAmount: Number(row.parsed_amount) || null,
    packageBaseUnit: row.parsed_base_unit,
    pricePer100BaseUnitsVnd: Number(row.price_per_100_base_unit_vnd) || null,
    url: row.url || null,
  }));

  fs.writeFileSync(pricesCsvPath, filteredPriceCsv);
  writeJson(pricesJsonPath, retainedPriceJson);
  writeJson(foodPricesPath, {
    schemaVersion: 1,
    createdOn: CREATED_ON,
    nutritionSnapshot: sha256(nutritionBytes),
    counts: {
      nutritionFoods: nutrition.length,
      exactObservedMatches: exactPriceRows.length,
      priceEstimates: priceRecords.length - exactPriceRows.length,
    },
    references: PRICE_REFERENCES,
    notice: 'Only exact normalized name matches retain a supplied retailer observation. Every other value is a low-confidence category estimate, not a current store quote, and is disabled for budget calculations.',
    records: priceRecords,
  });
  fs.writeFileSync(foodPricesCsvPath, serializeCsv(priceRecords));
  writeJson(foodRecipesPath, {
    schemaVersion: 1,
    createdOn: CREATED_ON,
    nutritionSnapshot: sha256(nutritionBytes),
    counts: { nutritionFoods: nutrition.length, draftRecipes: recipeRecords.length },
    notice: 'Original recipe suggestions based on nutrition-record names and generic templates. They have not been reviewed and are not used for nutrient or budget calculations.',
    records: recipeRecords,
  });
  fs.writeFileSync(foodRecipesCsvPath, serializeCsv(recipeRecords));

  console.log(JSON.stringify({
    nutritionFoods: nutrition.length,
    draftRecipes: recipeRecords.length,
    exactPriceMatchesRetained: exactPriceRows.length,
    priceEstimates: priceRecords.length - exactPriceRows.length,
    retainedPriceRows: exactPriceRows.map(row => ({ name: row.name, sku: row.sku, sourceRow: row._sourceRow })),
  }, null, 2));
}

main();
