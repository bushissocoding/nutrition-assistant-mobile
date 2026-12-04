'use strict';

const MAX_FOOD_PRICE_VND = 100000000;

function normalizeFoodName(value) {
  return typeof value === 'string' ? value.normalize('NFC').trim().toLocaleLowerCase('vi-VN') : '';
}

function suggestObservedPriceVnd(items, foodName, portionGrams) {
  if (!Array.isArray(items) || !Number.isFinite(portionGrams) || portionGrams <= 0) return null;
  const normalizedName = normalizeFoodName(foodName);
  if (!normalizedName) return null;
  const match = items.find(item => item?.priceKind === 'observed-exact-name-match'
    && item.packageBaseUnit === 'g'
    && normalizeFoodName(item.name) === normalizedName
    && Number.isFinite(item.pricePer100BaseUnitsVnd)
    && item.pricePer100BaseUnitsVnd >= 0);
  if (!match) return null;
  const suggestion = Math.round(match.pricePer100BaseUnitsVnd * portionGrams / 100);
  return Number.isSafeInteger(suggestion) && suggestion <= MAX_FOOD_PRICE_VND ? suggestion : null;
}

module.exports = { MAX_FOOD_PRICE_VND, suggestObservedPriceVnd };
