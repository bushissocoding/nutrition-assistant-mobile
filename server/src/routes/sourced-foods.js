const express = require('express');
const { calculateFood, calculateTotals } = require('../services/nutrition');
const { FOOD_ID_PATTERN, INSTITUTE_SOURCE_ID, FoodSourceError, PENDING_DATASET_MESSAGE, parseFoodId } = require('../services/food-source');

const RECORD_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const SOURCE_SLUG_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;

function parseFoodPage(rawPage) {
  if (typeof rawPage !== 'string' || !/^\d{1,3}$/.test(rawPage) || Number(rawPage) < 1 || Number(rawPage) > 100) {
    throw new FoodSourceError('INVALID_FOOD_PAGE', 'Trang tìm kiếm phải là số từ 1 đến 100.');
  }
  return Number(rawPage);
}

function parseFoodSearch(query, rawPage) {
  if (typeof query !== 'string' || query.trim().length < 2 || query.trim().length > 100) {
    throw new FoodSourceError('INVALID_FOOD_QUERY', 'Từ khóa cần dài từ 2 đến 100 ký tự.');
  }
  return { query: query.trim(), page: parseFoodPage(rawPage) };
}

function parseFoodCatalogQuery(query, category, rawPage, rawPageSize) {
  if (typeof query !== 'string' || query.trim().length > 100) {
    throw new FoodSourceError('INVALID_FOOD_QUERY', 'Từ khóa tối đa 100 ký tự.');
  }
  if (typeof category !== 'string' || category.trim().length > 64) {
    throw new FoodSourceError('INVALID_FOOD_QUERY', 'Danh mục món ăn không hợp lệ.');
  }
  if (typeof rawPage !== 'string' || !/^\d{1,3}$/.test(rawPage) || Number(rawPage) < 1 || Number(rawPage) > 100) {
    throw new FoodSourceError('INVALID_FOOD_PAGE', 'Trang tìm kiếm phải là số từ 1 đến 100.');
  }
  if (typeof rawPageSize !== 'string' || !/^\d{1,2}$/.test(rawPageSize) || Number(rawPageSize) < 1 || Number(rawPageSize) > 60) {
    throw new FoodSourceError('INVALID_FOOD_PAGE', 'Số món mỗi trang phải từ 1 đến 60.');
  }
  return {
    query: query.trim(),
    category: category.trim(),
    page: Number(rawPage),
    pageSize: Number(rawPageSize),
  };
}

function sendFoodSourceError(res, error) {
  if (error?.code === 'NUTRITION_BASIS_UNVERIFIED') {
    return res.status(503).json({ error: 'Cần có cơ sở khối lượng nguyên liệu theo gam được dẫn nguồn trước khi tính giá trị dinh dưỡng.', code: error.code });
  }
  if (error?.code === 'INVALID_FOOD_QUERY' || error?.code === 'INVALID_FOOD_PAGE' || error?.code === 'INVALID_FOOD_ID') {
    return res.status(400).json({ error: error.message, code: error.code });
  }
  const code = error?.code === 'FOOD_SOURCE_RATE_LIMITED' ? error.code : 'FOOD_SOURCE_UNAVAILABLE';
  const status = code === 'FOOD_SOURCE_RATE_LIMITED' ? 429 : 503;
  return res.status(status).json({ error: error?.message || PENDING_DATASET_MESSAGE, code });
}

function createSourcedFoodRouter({ foodSource } = {}) {
  const router = express.Router();

  router.get('/foods/browse', async (req, res) => {
    const rawPage = req.query.page === undefined ? '1' : req.query.page;
    try {
      const page = parseFoodPage(rawPage);
      if (!foodSource || typeof foodSource.list !== 'function') throw new FoodSourceError('FOOD_SOURCE_UNAVAILABLE');
      return res.json(await foodSource.list({ page }));
    } catch (error) { return sendFoodSourceError(res, error); }
  });

  router.get('/foods/search', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const rawPage = req.query.page === undefined ? '1' : req.query.page;
    try {
      const normalized = parseFoodSearch(query, rawPage);
      if (!foodSource) throw new FoodSourceError('FOOD_SOURCE_UNAVAILABLE');
      return res.json(await foodSource.search(normalized.query, { page: normalized.page }));
    } catch (error) { return sendFoodSourceError(res, error); }
  });

  router.get('/foods/catalog', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const rawPage = req.query.page === undefined ? '1' : req.query.page;
    const rawPageSize = req.query.pageSize === undefined ? '30' : req.query.pageSize;
    try {
      const normalized = parseFoodCatalogQuery(query, category, rawPage, rawPageSize);
      if (!foodSource) throw new FoodSourceError('FOOD_SOURCE_UNAVAILABLE');
      if (typeof foodSource.listCatalog === 'function') {
        return res.json(await foodSource.listCatalog(normalized));
      }
      return res.json(await foodSource.search(normalized.query, { page: normalized.page }));
    } catch (error) { return sendFoodSourceError(res, error); }
  });

  router.get('/foods/:sourceId/:recordId', async (req, res) => {
    try {
      if (!SOURCE_SLUG_PATTERN.test(req.params.sourceId) || !RECORD_ID_PATTERN.test(req.params.recordId)) {
        throw new FoodSourceError('INVALID_FOOD_ID', 'Mã thực phẩm không hợp lệ.');
      }
      if (req.params.sourceId !== INSTITUTE_SOURCE_ID || !foodSource) throw new FoodSourceError('FOOD_SOURCE_UNAVAILABLE');
      return res.json({ food: await foodSource.getFood(req.params.recordId) });
    } catch (error) { return sendFoodSourceError(res, error); }
  });

  router.post('/nutrition/calculate-sourced', async (req, res) => {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length < 1 || items.length > 10) {
      return res.status(400).json({ error: 'items phải gồm 1–10 thực phẩm.', code: 'INVALID_NUTRITION_REQUEST' });
    }
    const normalized = [];
    for (const item of items) {
      if (!item || typeof item !== 'object' || Array.isArray(item)
        || Object.keys(item).some(key => !['foodId', 'grams'].includes(key))
        || typeof item.foodId !== 'string' || !FOOD_ID_PATTERN.test(item.foodId)
        || !Number.isFinite(item.grams) || item.grams <= 0 || item.grams > 5000) {
        return res.status(400).json({ error: 'foodId hoặc khối lượng không hợp lệ.', code: 'INVALID_NUTRITION_REQUEST' });
      }
      normalized.push({ ...parseFoodId(item.foodId), grams: item.grams });
    }
    if (normalized.some(item => item.sourceId !== INSTITUTE_SOURCE_ID)) {
      return res.status(400).json({ error: 'foodId phải thuộc nguồn Viện Dinh dưỡng đã đăng ký.', code: 'INVALID_FOOD_ID' });
    }
    try {
      if (!foodSource) throw new FoodSourceError('FOOD_SOURCE_UNAVAILABLE');
      const foods = await Promise.all(normalized.map(item => foodSource.getFood(item.recordId)));
      if (foods.some((food, index) => food?.id !== items[index].foodId)) {
        throw new FoodSourceError('INVALID_FOOD_ID', 'Mã thực phẩm không khớp bản ghi của nguồn đã đăng ký.');
      }
      const calculationItems = normalized.map((item, index) => ({ foodId: foods[index].id, grams: item.grams }));
      return res.json({
        totals: calculateTotals(calculationItems, foods),
        items: calculationItems.map(item => {
          const food = foods.find(candidate => candidate.id === item.foodId);
          return {
            food: food.name,
            foodId: food.id,
            grams: item.grams,
            nutrients: calculateFood(food, item.grams),
            nutritionBasis: food.nutrition.basis,
            massAccounting: food.massAccounting,
            source: food.source,
            catalogVersion: food.catalogVersion,
          };
        }),
        sources: [{ ...foods[0].source, catalogVersion: foods[0].catalogVersion }],
        disclaimer: foods.some(food => food.nutrition?.basis?.status === 'estimated')
          ? 'Kết quả giữ nguyên số liệu dinh dưỡng của bản chụp nguồn và tính trên cơ sở khối lượng thành phẩm ước tính trong công thức demo. Nước nấu, lượng nước gạo hút vào và quy đổi thể tích có độ tin cậy thấp; đây không phải khối lượng thành phẩm đã đo. Chỉ dùng trong demo, không phải tư vấn y tế hoặc kế hoạch ăn uống cá nhân.'
          : 'Kết quả giữ nguyên số liệu dinh dưỡng của bản chụp nguồn và tính theo khối lượng món sau chế biến đã xác minh. Tổng lượng nguyên liệu đầu vào có thể khác khối lượng thành phẩm do nước và hao hụt khi nấu. Chỉ dùng để tham khảo, không phải tư vấn y tế hoặc kế hoạch ăn uống cá nhân.',
        limitations: [
          ...(foods.some(food => food.nutrition?.basis?.status === 'estimated')
            ? ['Khối lượng mẫu số và lượng nước là ước tính demo chưa được đo hoặc xác minh chuyên môn.'] : []),
          ...([...new Set(foods.flatMap(food => food.qualityWarnings || []))].length
            ? ['Một số dưỡng chất thiếu hoặc không vượt qua kiểm tra đơn vị/giới hạn nên được hiển thị là chưa có dữ liệu.'] : []),
        ],
      });
    } catch (error) { return sendFoodSourceError(res, error); }
  });
  return router;
}

module.exports = { FOOD_ID_PATTERN, RECORD_ID_PATTERN, SOURCE_SLUG_PATTERN, createSourcedFoodRouter, parseFoodSearch, sendFoodSourceError };
