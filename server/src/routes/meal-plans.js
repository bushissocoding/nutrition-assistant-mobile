const express = require('express');
const { createHash } = require('node:crypto');
const { AVOIDED_INGREDIENT_SET, MAX_SPECIAL_DIETS, SPECIAL_DIET_SET } = require('../../../shared/domain/personalization.cjs');
const { getProfile } = require('../repositories/profile-repository');
const { createMealPlanRepository, MealPlanRepositoryError, validIdempotencyKey } = require('../repositories/meal-plan-repository');
const { createCurrentConsentMiddleware } = require('../middleware/current-consent');
const { createSourcedMealPlan } = require('../services/sourced-meal-plans');
const { MAX_FIXED_SERVING_GRAMS } = require('../../../shared/domain/meal-roles.cjs');

const CORE_MEAL_SLOTS = ['Bữa sáng', 'Bữa trưa', 'Bữa tối'];
const SNACK_MEAL_SLOTS = ['Bữa phụ'];
const MEAL_SLOTS = [...CORE_MEAL_SLOTS, ...SNACK_MEAL_SLOTS];
const MAX_MEAL_SIGNATURES = 128;

function isDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function dateKeyOffset(value, offset) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function parseMealSignatures(value, maximum = MAX_MEAL_SIGNATURES) {
  if (!Array.isArray(value) || value.length > maximum) return null;
  const result = [];
  for (const signature of value) {
    if (!signature || typeof signature !== 'object' || Array.isArray(signature)
      || Object.keys(signature).some(key => !['slot', 'foodIds'].includes(key))
      || !MEAL_SLOTS.includes(signature.slot === 'Bữa phụ sáng' || signature.slot === 'Bữa phụ chiều' ? 'Bữa phụ' : signature.slot)
      || !Array.isArray(signature.foodIds) || signature.foodIds.length < 1 || signature.foodIds.length > 5
      || signature.foodIds.some(id => typeof id !== 'string' || !id.trim() || id.length > 100)) return null;
    result.push({
      slot: signature.slot === 'Bữa phụ sáng' || signature.slot === 'Bữa phụ chiều' ? 'Bữa phụ' : signature.slot,
      foodIds: [...new Set(signature.foodIds)].sort(),
    });
  }
  return result;
}

function parseFixedMeals(value) {
  if (!Array.isArray(value) || value.length > MEAL_SLOTS.length) return null;
  const meals = [];
  for (const meal of value) {
    if (!meal || typeof meal !== 'object' || Array.isArray(meal)
      || Object.keys(meal).some(key => !['slot', 'portions'].includes(key))
      || !MEAL_SLOTS.includes(meal.slot) || meals.some(existing => existing.slot === meal.slot)
      || !Array.isArray(meal.portions) || meal.portions.length < 1 || meal.portions.length > 5) return null;
    const portions = [];
    for (const portion of meal.portions) {
      if (!portion || typeof portion !== 'object' || Array.isArray(portion)
        || Object.keys(portion).some(key => !['foodId', 'grams'].includes(key))
        || typeof portion.foodId !== 'string' || !portion.foodId.trim() || portion.foodId.length > 100
        || !Number.isSafeInteger(portion.grams) || portion.grams < 20 || portion.grams > MAX_FIXED_SERVING_GRAMS
        || portions.some(existing => existing.foodId === portion.foodId)) return null;
      portions.push({ foodId: portion.foodId, grams: portion.grams });
    }
    meals.push({ slot: meal.slot, portions: portions.sort((left, right) => left.foodId.localeCompare(right.foodId)) });
  }
  return meals;
}

function parseRecentDaySignatures(value) {
  if (!Array.isArray(value) || value.length > 28) return null;
  const days = [];
  for (const day of value) {
    if (!day || typeof day !== 'object' || Array.isArray(day)
      || Object.keys(day).some(key => key !== 'meals')) return null;
    const meals = parseMealSignatures(day.meals, MEAL_SLOTS.length);
    if (!meals || meals.length < CORE_MEAL_SLOTS.length
      || !CORE_MEAL_SLOTS.every(slot => meals.some(meal => meal.slot === slot))) return null;
    days.push({ meals });
  }
  return days;
}

function isValidUniqueList(value, allowedSet, maxLength = allowedSet.size) {
  return Array.isArray(value)
    && value.length <= maxLength
    && value.every(item => typeof item === 'string' && allowedSet.has(item))
    && new Set(value).size === value.length;
}

function parsePlanInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  if (Object.keys(input).some(key => !['contractVersion', 'preferences', 'dietaryVariety', 'includeSnack', 'budgetVnd', 'scheduledDate', 'recentMealSignatures', 'recentDaySignatures', 'fixedMeals', 'excludedMealSignatures', 'specialDiets', 'avoidedIngredients', 'previewOnly'].includes(key))) return null;
  if (input.contractVersion !== undefined && input.contractVersion !== 1) return null;
  if (input.preferences !== undefined && (typeof input.preferences !== 'string' || input.preferences.length > 200)) return null;
  if (input.includeSnack !== undefined && typeof input.includeSnack !== 'boolean') return null;
  if (input.previewOnly !== undefined && typeof input.previewOnly !== 'boolean') return null;
  if (input.budgetVnd !== undefined && (!Number.isSafeInteger(input.budgetVnd) || input.budgetVnd < 0 || input.budgetVnd > 10000000)) return null;
  if (input.scheduledDate !== undefined && !isDateKey(input.scheduledDate)) return null;
  const recentMealSignatures = input.recentMealSignatures === undefined ? [] : parseMealSignatures(input.recentMealSignatures);
  const recentDaySignatures = input.recentDaySignatures === undefined ? [] : parseRecentDaySignatures(input.recentDaySignatures);
  const fixedMeals = input.fixedMeals === undefined ? [] : parseFixedMeals(input.fixedMeals);
  const excludedMealSignatures = input.excludedMealSignatures === undefined ? [] : parseMealSignatures(input.excludedMealSignatures, 100);
  if (!recentMealSignatures || !recentDaySignatures || !fixedMeals || !excludedMealSignatures) return null;
  if (input.specialDiets !== undefined && !isValidUniqueList(input.specialDiets, SPECIAL_DIET_SET, MAX_SPECIAL_DIETS)) return null;
  if (input.avoidedIngredients !== undefined && !isValidUniqueList(input.avoidedIngredients, AVOIDED_INGREDIENT_SET)) return null;
  const dietaryVariety = input.dietaryVariety === undefined ? 'balanced' : input.dietaryVariety;
  if (!['simple', 'balanced', 'varied'].includes(dietaryVariety)) return null;
  return {
    contractVersion: 1,
    preferences: typeof input.preferences === 'string' ? input.preferences.trim() : '',
    dietaryVariety,
    ...(input.includeSnack === undefined ? {} : { includeSnack: input.includeSnack }),
    ...(input.budgetVnd === undefined ? {} : { budgetVnd: input.budgetVnd }),
    ...(input.scheduledDate === undefined ? {} : { scheduledDate: input.scheduledDate }),
    ...(input.recentMealSignatures === undefined ? {} : { recentMealSignatures }),
    ...(input.recentDaySignatures === undefined ? {} : { recentDaySignatures }),
    ...(input.fixedMeals === undefined ? {} : { fixedMeals }),
    ...(input.excludedMealSignatures === undefined ? {} : { excludedMealSignatures }),
    ...(input.specialDiets === undefined ? {} : { specialDiets: [...input.specialDiets] }),
    ...(input.avoidedIngredients === undefined ? {} : { avoidedIngredients: [...input.avoidedIngredients] }),
    ...(input.previewOnly === undefined ? {} : { previewOnly: input.previewOnly }),
  };
}

function parseWeekInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !['contractVersion', 'preferences', 'dietaryVariety', 'includeSnack', 'budgetVnd', 'weekStart', 'recentDays', 'specialDiets', 'avoidedIngredients'].includes(key))
    || !isDateKey(input.weekStart)) return null;
  const weekStart = new Date(`${input.weekStart}T00:00:00.000Z`);
  if (weekStart.getUTCDay() !== 1) return null;
  const dailyInput = { ...input };
  delete dailyInput.weekStart;
  delete dailyInput.recentDays;
  const planInput = parsePlanInput(dailyInput);
  if (!planInput) return null;

  const recentDaysInput = input.recentDays === undefined ? [] : input.recentDays;
  if (!Array.isArray(recentDaysInput) || recentDaysInput.length > 13) return null;
  const minimumHistoryDate = dateKeyOffset(input.weekStart, -13);
  const recentDays = [];
  for (const [index, day] of recentDaysInput.entries()) {
    if (!day || typeof day !== 'object' || Array.isArray(day)
      || Object.keys(day).some(key => !['date', 'meals'].includes(key))
      || !isDateKey(day.date)
      || day.date < minimumHistoryDate || day.date >= input.weekStart
      || (index > 0 && day.date <= recentDays[index - 1].date)) return null;
    const meals = parseMealSignatures(day.meals, 4);
    if (!meals) return null;
    recentDays.push({ date: day.date, meals });
  }
  return { ...planInput, weekStart: input.weekStart, recentDays };
}

function pageValue(value, fallback, maximum) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d{1,5}$/.test(value)) return null;
  const parsed = Number(value);
  return parsed <= maximum ? parsed : null;
}

function createMealPlanRouter({ foods, mealTemplates, catalog, foodSource, snapshotPlanner = null, repository = createMealPlanRepository(), planGenerator = createSourcedMealPlan, requireCurrentConsent = createCurrentConsentMiddleware() } = {}) {
  const router = express.Router();
  router.use(requireCurrentConsent);
  const effectiveCatalogVersion = snapshotPlanner?.catalog?.version || catalog?.version || 'catalog-pending';

  function refreshPlanCrops(plan) {
    return typeof snapshotPlanner?.refreshPlanImageCrops === 'function'
      ? snapshotPlanner.refreshPlanImageCrops(plan)
      : plan;
  }

  function savedResponse(record) {
    return {
      ...refreshPlanCrops(record.plan),
      savedPlan: { id: record.id, createdAt: record.createdAt, catalogVersion: record.catalogVersion, profileUpdatedAt: record.profileUpdatedAt },
    };
  }

  async function createSavedPlan(req, { input, requestKey, profile }) {
    const { previewOnly, ...plannerInput } = input;
    if (previewOnly === true) {
      const result = await planGenerator({ foods, mealTemplates, catalog, profile, foodSource, snapshotPlanner, input: plannerInput });
      if (result.status === 'feasible' && result.planFeasible === true
        && Array.isArray(plannerInput.excludedMealSignatures) && plannerInput.excludedMealSignatures.length) {
        result.metadata = { ...result.metadata, excludedMealSignatures: plannerInput.excludedMealSignatures };
      }
      return { result, preview: true };
    }

    const replay = await repository.replay({
      db: req.userDatabase,
      userId: req.auth.user.id,
      requestKey,
      input: plannerInput,
      profileUpdatedAt: profile.updated_at || null,
      catalogVersion: effectiveCatalogVersion,
    });
    if (replay) return { record: replay.record, replayed: true };

    const result = await planGenerator({ foods, mealTemplates, catalog, profile, foodSource, snapshotPlanner, input: plannerInput });
    if (result.status !== 'feasible' || result.planFeasible !== true) return { result };
    if (Array.isArray(plannerInput.excludedMealSignatures) && plannerInput.excludedMealSignatures.length) {
      result.metadata = { ...result.metadata, excludedMealSignatures: plannerInput.excludedMealSignatures };
    }
    const saved = await repository.create({
      db: req.userDatabase,
      userId: req.auth.user.id,
      requestKey,
      input: plannerInput,
      plan: result,
      profileUpdatedAt: profile.updated_at || null,
      catalogVersion: result.metadata.catalogVersion,
    });
    return { record: saved.record, replayed: saved.replayed };
  }

  router.get('/', async (req, res) => {
    const limit = pageValue(req.query.limit, 20, 50);
    const offset = pageValue(req.query.offset, 0, 10000);
    if (!limit || offset === null) return res.status(400).json({ error: 'Phân trang kế hoạch không hợp lệ.', code: 'INVALID_PAGINATION' });
    try {
      const listed = await repository.list({ db: req.userDatabase, userId: req.auth.user.id, limit, offset });
      if (Array.isArray(listed?.items) && typeof snapshotPlanner?.refreshPlanImageCrops === 'function') {
        return res.json({
          ...listed,
          items: listed.items.map(item => (item?.plan ? { ...item, plan: refreshPlanCrops(item.plan) } : item)),
        });
      }
      return res.json(listed);
    }
    catch { return res.status(503).json({ error: 'Không thể tải lịch sử kế hoạch lúc này.', code: 'MEAL_PLAN_UNAVAILABLE' }); }
  });

  router.post('/week', async (req, res) => {
    const input = parseWeekInput(req.body);
    if (!input) return res.status(400).json({ error: 'Yêu cầu tạo tuần phải có ngày thứ Hai và lịch sử món hợp lệ.', code: 'INVALID_MEAL_PLAN_REQUEST' });
    const requestKey = req.get('Idempotency-Key');
    if (!validIdempotencyKey(requestKey)) return res.status(400).json({ error: 'Cần Idempotency-Key dài 8–128 ký tự ASCII.', code: 'INVALID_IDEMPOTENCY_KEY' });

    let profile;
    try { profile = await getProfile(req.userDatabase, req.auth.user.id); }
    catch { return res.status(503).json({ error: 'Không thể tải hồ sơ tài khoản lúc này.', code: 'PROFILE_UNAVAILABLE' }); }
    if (!profile) return res.status(409).json({ error: 'Hãy hoàn tất hồ sơ trước khi tạo kế hoạch.', code: 'PROFILE_REQUIRED' });

    try {
      const recentByDate = new Map(input.recentDays.map(day => [day.date, day.meals]));
      if (typeof repository.list === 'function') {
        const savedHistory = await repository.list({
          db: req.userDatabase,
          userId: req.auth.user.id,
          limit: 50,
          offset: 0,
        });
        const minimumHistoryDate = dateKeyOffset(input.weekStart, -13);
        const savedDates = new Set();
        for (const item of Array.isArray(savedHistory?.items) ? savedHistory.items : []) {
          const savedDate = item?.plan?.metadata?.scheduledDate;
          if (!isDateKey(savedDate) || savedDate < minimumHistoryDate || savedDate >= input.weekStart || savedDates.has(savedDate)) continue;
          savedDates.add(savedDate);
          recentByDate.set(savedDate, mealSignaturesFromPlan(item.plan));
        }
      }
      const days = [];
      for (let index = 0; index < 7; index += 1) {
        const date = dateKeyOffset(input.weekStart, index);
        const recentMealSignatures = [];
        for (let previousIndex = Math.max(-2, index - 2); previousIndex < index; previousIndex += 1) {
          recentMealSignatures.push(...(recentByDate.get(dateKeyOffset(input.weekStart, previousIndex)) || []));
        }
        const recentDaySignatures = Array.from({ length: 13 }, (_value, historyIndex) => dateKeyOffset(date, historyIndex - 13))
          .map(historyDate => recentByDate.get(historyDate))
          .filter(meals => Array.isArray(meals)
            && meals.filter(meal => CORE_MEAL_SLOTS.includes(meal.slot)).length === CORE_MEAL_SLOTS.length)
          .map(meals => meals.filter(meal => MEAL_SLOTS.includes(meal.slot)))
          .map(meals => ({ meals }));
        const dailyInput = { ...input, scheduledDate: date, recentMealSignatures, recentDaySignatures };
        delete dailyInput.weekStart;
        delete dailyInput.recentDays;
        const dayKey = `week-${createHash('sha256').update(`${requestKey}:${date}`).digest('hex').slice(0, 48)}`;
        const saved = await createSavedPlan(req, { input: dailyInput, requestKey: dayKey, profile });
        if (!saved.record) {
          return res.json({ ...saved.result, failedDate: date, completedDays: days });
        }
        const day = savedResponse(saved.record);
        days.push({ date, ...day });
        recentByDate.set(date, mealSignaturesFromPlan(day));
      }
      return res.status(201).json({
        status: 'feasible',
        planFeasible: true,
        weekStart: input.weekStart,
        days,
        disclaimer: days[0]?.disclaimer,
        metadata: { algorithmVersion: days[0]?.metadata?.algorithmVersion, catalogVersion: effectiveCatalogVersion },
      });
    } catch (error) {
      if (error instanceof MealPlanRepositoryError) return res.status(error.status).json({ error: error.message, code: error.code });
      return res.status(503).json({ error: 'Không thể tạo và lưu đề xuất cho tuần lúc này.', code: 'MEAL_PLAN_UNAVAILABLE' });
    }
  });

  router.post('/', async (req, res) => {
    const input = parsePlanInput(req.body);
    if (!input) return res.status(400).json({ error: 'Yêu cầu có trường không hợp lệ; dị ứng/giới hạn lấy từ hồ sơ.', code: 'INVALID_MEAL_PLAN_REQUEST' });
    const requestKey = req.get('Idempotency-Key');
    if (!validIdempotencyKey(requestKey)) return res.status(400).json({ error: 'Cần Idempotency-Key dài 8–128 ký tự ASCII.', code: 'INVALID_IDEMPOTENCY_KEY' });

    let profile;
    try { profile = await getProfile(req.userDatabase, req.auth.user.id); }
    catch { return res.status(503).json({ error: 'Không thể tải hồ sơ tài khoản lúc này.', code: 'PROFILE_UNAVAILABLE' }); }
    if (!profile) return res.status(409).json({ error: 'Hãy hoàn tất hồ sơ trước khi tạo kế hoạch.', code: 'PROFILE_REQUIRED' });

    try {
      const saved = await createSavedPlan(req, { input, requestKey, profile });
      if (saved.preview || !saved.record) return res.json(saved.result);
      return res.status(saved.replayed ? 200 : 201).json(savedResponse(saved.record));
    } catch (error) {
      if (error instanceof MealPlanRepositoryError) return res.status(error.status).json({ error: error.message, code: error.code });
      return res.status(503).json({ error: 'Không thể tạo hoặc tải lại kế hoạch đã lưu.', code: 'MEAL_PLAN_UNAVAILABLE' });
    }
  });
  return router;
}

function mealSignaturesFromPlan(plan) {
  if (!Array.isArray(plan?.plan)) return [];
  return plan.plan.flatMap(meal => {
    const foodIds = [...new Set((Array.isArray(meal.portions) ? meal.portions : [])
      .map(portion => portion?.foodId)
      .filter(id => typeof id === 'string' && id.trim()))].sort();
    return foodIds.length && MEAL_SLOTS.includes(meal.slot) ? [{ slot: meal.slot, foodIds }] : [];
  });
}

module.exports = { createMealPlanRouter, parseFixedMeals, parsePlanInput, parseWeekInput, pageValue };
