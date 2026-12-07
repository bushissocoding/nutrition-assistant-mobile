const express = require('express');
const { createHash } = require('node:crypto');
const { logApiFailure } = require('../observability/request-telemetry');
const { createCurrentConsentMiddleware } = require('../middleware/current-consent');
const {
  AccountGroceryRepositoryError,
  createAccountGroceryRepository,
} = require('../repositories/account-grocery-repository');
const {
  AccountGroceryValidationError,
  normalizeMarkAllPatch,
  normalizePantryItemPatch,
  normalizePantryMutation,
  normalizeShoppingBatchInput,
  normalizeShoppingItemPatch,
  normalizeSyncPurchasedInput,
  validateFoodMeasurementUnit,
} = require('../services/account-grocery');
const { validIdempotencyKey } = require('../repositories/meal-plan-repository');
const { FOOD_ID_PATTERN, FoodSourceError, parseFoodId } = require('../services/food-source');
const { sendFoodSourceError } = require('./sourced-foods');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createCustomPantryFoodId(name) {
  const normalized = String(name).normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
  return `custom:${createHash('sha256').update(normalized).digest('hex')}`;
}

function parsePantryPage(query) {
  if (Object.keys(query).some(key => !['limit', 'offset'].includes(key))) throw new AccountGroceryRepositoryError('Truy vấn kho nhà không hợp lệ.', 400, 'INVALID_PAGINATION');
  const parse = (value, fallback, maximum) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^\d{1,5}$/.test(value)) return null;
    const number = Number(value);
    return number <= maximum ? number : null;
  };
  const limit = parse(query.limit, 100, 100);
  const offset = parse(query.offset, 0, 10000);
  if (!limit || offset === null) throw new AccountGroceryRepositoryError('Phân trang kho nhà không hợp lệ.', 400, 'INVALID_PAGINATION');
  return { limit, offset };
}

async function resolveFood(foodSource, foodId) {
  if (!foodSource || typeof foodSource.getFood !== 'function') {
    throw new FoodSourceError('FOOD_SOURCE_UNAVAILABLE');
  }
  const parsed = parseFoodId(foodId);
  if (!parsed) throw new FoodSourceError('INVALID_FOOD_ID', 'Mã thực phẩm không hợp lệ.');
  const food = await foodSource.getFood(parsed.recordId);
  if (food?.id !== foodId) throw new FoodSourceError('INVALID_FOOD_ID', 'Mã thực phẩm không khớp bản ghi của nguồn đã đăng ký.');
  return food;
}

async function resolveGroceryCatalogItem(foodSource, databaseBrowser, foodId) {
  if (foodId.startsWith('ingredient:')) {
    const ingredient = databaseBrowser?.getIngredientById?.(foodId);
    if (!ingredient?.availableForGrocery || !ingredient.source?.id || !ingredient.source?.recordId || !ingredient.catalogVersion) {
      throw new FoodSourceError('INVALID_FOOD_ID', 'Nguyên liệu không có đơn vị hoặc nguồn hợp lệ để thêm vào kho.');
    }
    return ingredient;
  }
  return resolveFood(foodSource, foodId);
}

function asyncRoute(handler) {
  return (req, res) => Promise.resolve().then(() => handler(req, res)).catch(error => {
    if (error instanceof AccountGroceryValidationError || error instanceof AccountGroceryRepositoryError || Number.isInteger(error?.status)) {
      return res.status(error.status).json({ error: error.message, code: error.code || 'GROCERY_UNAVAILABLE' });
    }
    if (error instanceof FoodSourceError) return sendFoodSourceError(res, error);
    logApiFailure(req, 'account_grocery_operation_failed', 'GROCERY_UNAVAILABLE');
    return res.status(503).json({ error: 'Không thể xử lý kho thực phẩm lúc này. Hãy thử lại sau.', code: 'GROCERY_UNAVAILABLE' });
  });
}

async function buildGroceryItemRecord(foodSource, input, databaseBrowser = null) {
  const food = await resolveGroceryCatalogItem(foodSource, databaseBrowser, input.foodId);
  validateFoodMeasurementUnit(food, input.unit);
  return {
    ...input,
    name: food.name,
    source: {
      id: food.source.id,
      recordId: food.source.recordId,
      edition: food.source.edition,
      ...(food.source.label ? { label: food.source.label } : {}),
      ...(food.categoryId === undefined ? {} : { categoryId: food.categoryId }),
      ...(food.measurement ? { measurement: food.measurement } : {}),
      ...(food.source.attribution ? { attribution: food.source.attribution } : {}),
      ...(food.source.license ? { license: food.source.license } : {}),
    },
    catalogVersion: food.catalogVersion,
  };
}

function validatePatchMeasurementUnit(item, unit) {
  if (!unit) return;
  validateFoodMeasurementUnit({
    name: item?.name,
    categoryId: item?.source?.categoryId,
    measurement: item?.source?.measurement,
  }, unit);
}

function createAccountGroceryRouter({ foodSource, databaseBrowser = null, repository = createAccountGroceryRepository(), requireCurrentConsent = createCurrentConsentMiddleware() } = {}) {
  const router = express.Router();
  router.use(requireCurrentConsent);

  function enrichGroceryItem(item) {
    if (!item || typeof item.foodId !== 'string') return item;
    if (item.foodId.startsWith('ingredient:') && typeof databaseBrowser?.getIngredientById === 'function') {
      const ingredient = databaseBrowser.getIngredientById(item.foodId);
      if (!ingredient) return item;
      return { ...item, category: ingredient.category, measurement: ingredient.measurement, ingredientDraft: true };
    }
    if (typeof databaseBrowser?.getFoodReference !== 'function') return item;
    const reference = databaseBrowser.getFoodReference(item.foodId);
    if (!reference) return item;
    return {
      ...item,
      category: reference.category,
      priceReference: reference.priceReference,
    };
  }

  function enrichShoppingList(list) {
    if (!list || !Array.isArray(list.items) || typeof databaseBrowser?.getFoodReference !== 'function') return list;
    return {
      ...list,
      items: list.items.map(enrichGroceryItem),
    };
  }

  router.get('/shopping-list', asyncRoute(async (req, res) => {
    const list = await repository.getCurrent({ db: req.userDatabase, userId: req.auth.user.id });
    return res.json({ list: enrichShoppingList(list) });
  }));

  router.post('/shopping-list', asyncRoute(async (req, res) => {
    const keys = req.body && !Array.isArray(req.body) ? Object.keys(req.body) : [];
    const isPlanRequest = keys.length === 1 && keys[0] === 'savedPlanId'
      && typeof req.body.savedPlanId === 'string' && UUID.test(req.body.savedPlanId);
    const isManualRequest = keys.length === 1 && keys[0] === 'mode' && req.body.mode === 'manual';
    if (!isPlanRequest && !isManualRequest) {
      return res.status(400).json({ error: 'savedPlanId phải là ID của thực đơn đã lưu hoặc mode phải là manual.', code: 'VALIDATION_ERROR' });
    }
    const requestKey = req.get('Idempotency-Key');
    if (!validIdempotencyKey(requestKey)) return res.status(400).json({ error: 'Cần Idempotency-Key dài 8–128 ký tự ASCII.', code: 'INVALID_IDEMPOTENCY_KEY' });
    const result = isManualRequest
      ? await repository.createManual({ db: req.userDatabase, userId: req.auth.user.id, requestKey })
      : await repository.createFromPlan({ db: req.userDatabase, userId: req.auth.user.id, savedPlanId: req.body.savedPlanId, requestKey });
    return res.status(result.replayed ? 200 : 201).json({ list: enrichShoppingList(result.list), replayed: result.replayed });
  }));

  router.delete('/shopping-list', asyncRoute(async (req, res) => {
    await repository.clearCurrent({ db: req.userDatabase });
    return res.sendStatus(204);
  }));

  router.post('/shopping-list/items', asyncRoute(async (req, res) => {
    const input = normalizePantryMutation(req.body);
    const itemRecord = input.customName ? {
      foodId: createCustomPantryFoodId(input.customName),
      amount: input.amount,
      unit: input.unit,
      name: input.customName,
      source: { id: 'USER-ENTERED' },
      catalogVersion: 'user-entered-v1',
    } : await buildGroceryItemRecord(foodSource, input, databaseBrowser);
    const item = await repository.addShoppingItem({
      db: req.userDatabase,
      userId: req.auth.user.id,
      item: { ...itemRecord, purchased: false },
    });
    return res.status(201).json({ item: enrichGroceryItem(item) });
  }));

  router.post('/shopping-list/items/batch', asyncRoute(async (req, res) => {
    const batch = normalizeShoppingBatchInput(req.body);
    const itemRecords = await Promise.all(batch.items.map(item => buildGroceryItemRecord(foodSource, item, databaseBrowser)));
    const result = await repository.upsertShoppingItems({
      db: req.userDatabase,
      userId: req.auth.user.id,
      items: itemRecords,
      mergeExisting: batch.mergeExisting,
      replaceIncompatible: batch.replaceIncompatible,
    });
    return res.json({
      ...result,
      ...(Array.isArray(result.items) ? { items: result.items.map(enrichGroceryItem) } : {}),
      ...(result.list ? { list: enrichShoppingList(result.list) } : {}),
    });
  }));

  router.post('/shopping-list/mark-all', asyncRoute(async (req, res) => {
    const patch = normalizeMarkAllPatch(req.body);
    const result = await repository.markAllShoppingItems({
      db: req.userDatabase,
      userId: req.auth.user.id,
      purchased: patch.purchased,
    });
    if (!result) return res.status(409).json({ error: 'Chưa có danh sách đi chợ hiện tại.', code: 'SHOPPING_LIST_REQUIRED' });
    return res.json({ ...result, ...(result.list ? { list: enrichShoppingList(result.list) } : {}) });
  }));

  router.post('/shopping-list/sync-purchased', asyncRoute(async (req, res) => {
    const input = normalizeSyncPurchasedInput(req.body);
    const result = await repository.syncPurchasedToPantry({
      db: req.userDatabase,
      userId: req.auth.user.id,
      overwriteIncompatible: input.overwriteIncompatible,
    });
    return res.json({
      ...result,
      ...(result.list ? { list: enrichShoppingList(result.list) } : {}),
      ...(result.pantry ? { pantry: {
        ...result.pantry,
        items: Array.isArray(result.pantry.items) ? result.pantry.items.map(enrichGroceryItem) : [],
      } } : {}),
    });
  }));

  router.patch('/shopping-list/items/:id', asyncRoute(async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Không tìm thấy nguyên liệu.', code: 'SHOPPING_ITEM_NOT_FOUND' });
    const patch = normalizeShoppingItemPatch(req.body);
    if (patch.unit !== undefined && typeof repository.getCurrent === 'function') {
      const current = await repository.getCurrent({ db: req.userDatabase, userId: req.auth.user.id });
      const existing = current?.items?.find(entry => entry.id === req.params.id);
      if (existing) validatePatchMeasurementUnit(existing, patch.unit);
    }
    const row = { ...(patch.amount === undefined ? {} : { amount: patch.amount }), ...(patch.unit === undefined ? {} : { unit: patch.unit }), ...(patch.purchased === undefined ? {} : { purchased: patch.purchased }) };
    const item = await repository.updateShoppingItem({ db: req.userDatabase, userId: req.auth.user.id, itemId: req.params.id, patch: row });
    if (!item) return res.status(404).json({ error: 'Không tìm thấy nguyên liệu.', code: 'SHOPPING_ITEM_NOT_FOUND' });
    return res.json({ item: enrichGroceryItem(item) });
  }));

  router.delete('/shopping-list/items/:id', asyncRoute(async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Không tìm thấy nguyên liệu.', code: 'SHOPPING_ITEM_NOT_FOUND' });
    if (!await repository.deleteShoppingItem({ db: req.userDatabase, userId: req.auth.user.id, itemId: req.params.id })) {
      return res.status(404).json({ error: 'Không tìm thấy nguyên liệu.', code: 'SHOPPING_ITEM_NOT_FOUND' });
    }
    return res.sendStatus(204);
  }));

  router.get('/pantry', asyncRoute(async (req, res) => {
    const page = parsePantryPage(req.query);
    const result = await repository.listPantry({ db: req.userDatabase, userId: req.auth.user.id, ...page });
    return res.json({ items: result.items.map(enrichGroceryItem), pagination: { limit: result.limit, offset: result.offset, total: result.total, hasMore: result.total !== null && result.offset + result.items.length < result.total } });
  }));

  router.get('/pantry/food/:foodId', asyncRoute(async (req, res) => {
    if (!FOOD_ID_PATTERN.test(req.params.foodId)) return res.status(404).json({ error: 'Không tìm thấy nguyên liệu trong kho.', code: 'PANTRY_ITEM_NOT_FOUND' });
    const item = await repository.getPantryItemByFoodId({ db: req.userDatabase, userId: req.auth.user.id, foodId: req.params.foodId });
    if (!item) return res.status(404).json({ error: 'Không tìm thấy nguyên liệu trong kho.', code: 'PANTRY_ITEM_NOT_FOUND' });
    return res.json({ item: enrichGroceryItem(item) });
  }));

  router.get('/pantry/:id', asyncRoute(async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Không tìm thấy nguyên liệu trong kho.', code: 'PANTRY_ITEM_NOT_FOUND' });
    const item = await repository.getPantryItem({ db: req.userDatabase, userId: req.auth.user.id, itemId: req.params.id });
    if (!item) return res.status(404).json({ error: 'Không tìm thấy nguyên liệu trong kho.', code: 'PANTRY_ITEM_NOT_FOUND' });
    return res.json({ item: enrichGroceryItem(item) });
  }));

  router.post('/pantry', asyncRoute(async (req, res) => {
    const input = normalizePantryMutation(req.body, { allowCustom: false });
    const item = await buildGroceryItemRecord(foodSource, input, databaseBrowser);
    const result = await repository.createPantryItem({
      db: req.userDatabase,
      userId: req.auth.user.id,
      item,
    });
    return res.status(result.replayed ? 200 : 201).json({ ...result, item: enrichGroceryItem(result.item) });
  }));

  router.patch('/pantry/:id', asyncRoute(async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Không tìm thấy nguyên liệu trong kho.', code: 'PANTRY_ITEM_NOT_FOUND' });
    const patch = normalizePantryItemPatch(req.body);
    if (patch.unit !== undefined && typeof repository.getPantryItem === 'function') {
      const existing = await repository.getPantryItem({ db: req.userDatabase, userId: req.auth.user.id, itemId: req.params.id });
      if (existing) validatePatchMeasurementUnit(existing, patch.unit);
    }
    const item = await repository.updatePantryItem({ db: req.userDatabase, userId: req.auth.user.id, itemId: req.params.id, patch });
    if (!item) return res.status(404).json({ error: 'Không tìm thấy nguyên liệu trong kho.', code: 'PANTRY_ITEM_NOT_FOUND' });
    return res.json({ item: enrichGroceryItem(item) });
  }));

  router.delete('/pantry/:id', asyncRoute(async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Không tìm thấy nguyên liệu trong kho.', code: 'PANTRY_ITEM_NOT_FOUND' });
    if (!await repository.deletePantryItem({ db: req.userDatabase, userId: req.auth.user.id, itemId: req.params.id })) {
      return res.status(404).json({ error: 'Không tìm thấy nguyên liệu trong kho.', code: 'PANTRY_ITEM_NOT_FOUND' });
    }
    return res.sendStatus(204);
  }));
  return router;
}

module.exports = { FOOD_ID_PATTERN, UUID, createAccountGroceryRouter, createCustomPantryFoodId, parsePantryPage, resolveFood };
