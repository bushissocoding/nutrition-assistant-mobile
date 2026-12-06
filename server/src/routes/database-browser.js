const express = require('express');

const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 100;
const MAX_OFFSET = 1000000;
const CONDITION_TYPES = new Set([
  'heart-failure-stage-1-2', 'heart-failure-stage-3', 'heart-failure-stage-4',
  'acute-kidney-disease', 'chronic-kidney-disease-stage-1-2',
  'chronic-kidney-disease-stage-3-4', 'diabetes', 'hypertension', 'other',
]);

function parseListQuery(query) {
  const rawSearch = query.q === undefined ? '' : query.q;
  if (typeof rawSearch !== 'string' || rawSearch.length > 100 || (rawSearch && rawSearch.trim().length < 2)) {
    const error = new Error('Từ khóa phải dài từ 2 đến 100 ký tự.');
    error.code = 'INVALID_DATASET_QUERY';
    throw error;
  }
  const rawLimit = query.limit === undefined ? String(DEFAULT_LIMIT) : query.limit;
  const rawOffset = query.offset === undefined ? '0' : query.offset;
  if (typeof rawLimit !== 'string' || !/^\d{1,3}$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > MAX_LIMIT
    || typeof rawOffset !== 'string' || !/^\d{1,7}$/.test(rawOffset) || Number(rawOffset) > MAX_OFFSET) {
    const error = new Error('Phân trang không hợp lệ.');
    error.code = 'INVALID_DATASET_PAGINATION';
    throw error;
  }
  const category = query.category === undefined ? '' : query.category;
  if (typeof category !== 'string' || category.length > 100) {
    const error = new Error('Danh mục không hợp lệ.');
    error.code = 'INVALID_DATASET_CATEGORY';
    throw error;
  }
  return { query: rawSearch.trim(), limit: Number(rawLimit), offset: Number(rawOffset), category: category.trim() };
}

function sendError(res, error) {
  if (['INVALID_DATASET_QUERY', 'INVALID_DATASET_PAGINATION', 'INVALID_DATASET_CATEGORY', 'INVALID_DATASET_CONDITION'].includes(error?.code)) {
    return res.status(400).json({ error: error.message, code: error.code });
  }
  return res.status(500).json({ error: 'Không tải được dữ liệu tham khảo.', code: 'DATASET_UNAVAILABLE' });
}

function createDatabaseBrowserRouter(databaseBrowser) {
  const router = express.Router();
  router.get('/', (_req, res) => res.json(databaseBrowser.index));

  for (const [route, method] of [
    ['/nutrition', 'searchNutrition'],
    ['/recipes', 'searchRecipes'],
    ['/prices', 'searchPrices'],
    ['/ingredients', 'searchIngredients'],
  ]) {
    router.get(route, (req, res) => {
      try {
        const options = parseListQuery(req.query);
        const matches = method === 'searchPrices'
          ? databaseBrowser[method](options.query, options.category)
          : method === 'searchIngredients'
            ? databaseBrowser[method](options.query).filter(item => !options.category || item.measurement?.group === options.category || item.category === options.category)
            : databaseBrowser[method](options.query);
        const items = matches.slice(options.offset, options.offset + options.limit);
        return res.json({
          items,
          count: items.length,
          pagination: { limit: options.limit, offset: options.offset, total: matches.length, hasMore: options.offset + items.length < matches.length },
          catalogVersion: databaseBrowser.index.version,
          disclaimer: databaseBrowser.index.notice,
          ...(method === 'searchIngredients' ? {
            totalCatalogCount: databaseBrowser.index.counts.groceryIngredients,
            categories: [...new Map(databaseBrowser.searchIngredients('').map(item => [item.measurement.group, {
              key: item.measurement.group,
              label: item.measurement.categoryLabel,
            }])).values()].map(category => ({
              ...category,
              count: databaseBrowser.searchIngredients('').filter(item => item.measurement.group === category.key).length,
            })).sort((left, right) => left.label.localeCompare(right.label, 'vi')),
            sourceNotice: 'Tên, đơn vị và lượng nguyên liệu lấy từ bản nháp công thức hoặc chép tay từ ảnh pilot; các lượng ước tính có độ tin cậy thấp và chỉ dùng cho demo. Danh sách chưa được thẩm định độc lập và không xác nhận dị ứng. Nhãn ghép hoặc lựa chọn tùy ý chưa thể chọn mua vì không có lượng riêng cho từng thành phần.',
          } : {}),
        });
      } catch (error) { return sendError(res, error); }
    });
  }
  router.get('/hospital-diets', (req, res) => {
    try {
      const options = parseListQuery(req.query);
      const hasConditionType = req.query.conditionType !== undefined;
      const conditionType = hasConditionType ? req.query.conditionType : '';
      if (hasConditionType && (typeof conditionType !== 'string' || !CONDITION_TYPES.has(conditionType) || conditionType === 'unspecified')) {
        const error = new Error('Loại tình trạng không hợp lệ.');
        error.code = 'INVALID_DATASET_CONDITION';
        throw error;
      }
      const matches = databaseBrowser.searchHospitalDiets(options.query, { category: options.category, conditionType });
      const items = matches.slice(options.offset, options.offset + options.limit);
      return res.json({
        items,
        count: items.length,
        pagination: { limit: options.limit, offset: options.offset, total: matches.length, hasMore: options.offset + items.length < matches.length },
        catalogVersion: databaseBrowser.index.version,
        disclaimer: databaseBrowser.index.notice,
      });
    } catch (error) { return sendError(res, error); }
  });
  return router;
}

function createDatabaseBrowserUnavailableRouter() {
  const router = express.Router();
  router.all('*', (_req, res) => res.status(503).json({ error: 'Bộ dữ liệu tham khảo chỉ được bật trong môi trường phát triển.', code: 'DATASET_UNAVAILABLE' }));
  return router;
}

module.exports = { DEFAULT_LIMIT, MAX_LIMIT, MAX_OFFSET, createDatabaseBrowserRouter, createDatabaseBrowserUnavailableRouter, parseListQuery };
