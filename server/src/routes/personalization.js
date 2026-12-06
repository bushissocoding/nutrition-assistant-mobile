'use strict';

const express = require('express');
const {
  AVOIDED_INGREDIENT_SET,
  MAX_SPECIAL_DIETS,
  MONTHLY_BUDGET_MIN_VND,
  SPECIAL_DIET_SET,
  isValidMonthlyBudget,
} = require('../../../shared/domain/personalization.cjs');
const { logApiFailure } = require('../observability/request-telemetry');
const { PersonalizationRepositoryError, createPersonalizationRepository } = require('../repositories/personalization-repository');

const VARIETY_VALUES = new Set(['simple', 'balanced', 'varied']);
const FOOD_PREFERENCES = new Set(['vegetarian', 'low_sugar', 'low_salt', 'mild', 'Vietnamese', 'easy_cook']);
const KEYS = ['dietaryVariety', 'foodPreferences', 'allergyReminder', 'trackConfirmedTargets'];
const OPTIONAL_KEYS = ['monthlyBudgetVnd', 'includeSnack', 'specialDiets', 'avoidedIngredients'];

function isValidUniqueEnumList(value, allowedSet, maxLength = allowedSet.size) {
  return Array.isArray(value)
    && value.length <= maxLength
    && value.every(item => typeof item === 'string' && allowedSet.has(item))
    && new Set(value).size === value.length;
}

function normalizePersonalization(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new PersonalizationRepositoryError('Lựa chọn cá nhân hóa không hợp lệ.', 400, 'INVALID_PERSONALIZATION');
  }
  const hasMonthlyBudget = Object.hasOwn(body, 'monthlyBudgetVnd');
  const hasSpecialDiets = Object.hasOwn(body, 'specialDiets');
  const hasAvoidedIngredients = Object.hasOwn(body, 'avoidedIngredients');
  const hasIncludeSnack = Object.hasOwn(body, 'includeSnack');
  const allowedKeys = new Set([...KEYS, ...OPTIONAL_KEYS]);
  const bodyKeys = Object.keys(body);

  if (KEYS.some(key => !Object.hasOwn(body, key))
    || bodyKeys.some(key => !allowedKeys.has(key))
    || !VARIETY_VALUES.has(body.dietaryVariety)
    || !isValidUniqueEnumList(body.foodPreferences, FOOD_PREFERENCES)
    || typeof body.allergyReminder !== 'boolean'
    || typeof body.trackConfirmedTargets !== 'boolean'
    || (hasMonthlyBudget && !isValidMonthlyBudget(body.monthlyBudgetVnd))
    || (hasIncludeSnack && typeof body.includeSnack !== 'boolean')
    || (hasSpecialDiets && !isValidUniqueEnumList(body.specialDiets, SPECIAL_DIET_SET, MAX_SPECIAL_DIETS))
    || (hasAvoidedIngredients && !isValidUniqueEnumList(body.avoidedIngredients, AVOIDED_INGREDIENT_SET))) {
    throw new PersonalizationRepositoryError('Lựa chọn cá nhân hóa không hợp lệ.', 400, 'INVALID_PERSONALIZATION');
  }

  return {
    dietaryVariety: body.dietaryVariety,
    foodPreferences: [...body.foodPreferences],
    allergyReminder: body.allergyReminder,
    trackConfirmedTargets: body.trackConfirmedTargets,
    ...(hasMonthlyBudget ? { monthlyBudgetVnd: body.monthlyBudgetVnd } : {}),
    ...(hasIncludeSnack ? { includeSnack: body.includeSnack } : {}),
    ...(hasSpecialDiets ? { specialDiets: [...body.specialDiets] } : {}),
    ...(hasAvoidedIngredients ? { avoidedIngredients: [...body.avoidedIngredients] } : {}),
  };
}

function createPersonalizationRouter({ repository = createPersonalizationRepository() } = {}) {
  const router = express.Router();
  const handle = handler => (req, res) => Promise.resolve(handler(req, res)).catch(error => {
    if (error instanceof PersonalizationRepositoryError || Number.isInteger(error?.status)) {
      return res.status(error.status).json({ error: error.message, code: error.code || 'PERSONALIZATION_UNAVAILABLE' });
    }
    logApiFailure(req, 'personalization_operation_failed', 'PERSONALIZATION_UNAVAILABLE');
    return res.status(503).json({ error: 'Không thể xử lý lựa chọn cá nhân hóa lúc này. Hãy thử lại sau.', code: 'PERSONALIZATION_UNAVAILABLE' });
  });

  router.get('/', handle(async (req, res) => {
    const preferences = await repository.get({ db: req.userDatabase, userId: req.auth.user.id });
    return res.json({ preferences });
  }));
  router.put('/', handle(async (req, res) => {
    const preferences = normalizePersonalization(req.body);
    const saved = await repository.save({ db: req.userDatabase, preferences });
    return res.json({ preferences: saved });
  }));
  return router;
}

module.exports = {
  AVOIDED_INGREDIENT_SET,
  FOOD_PREFERENCES,
  KEYS,
  MAX_SPECIAL_DIETS,
  MONTHLY_BUDGET_MIN_VND,
  SPECIAL_DIET_SET,
  VARIETY_VALUES,
  createPersonalizationRouter,
  normalizePersonalization,
};
