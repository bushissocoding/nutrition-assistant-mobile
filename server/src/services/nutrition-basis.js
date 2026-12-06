const MASS_TO_GRAMS = Object.freeze({ mg: 0.001, g: 1, kg: 1000 });
const VERIFIED_BASIS_KINDS = new Set([
  'source-listed-input-total',
  'cooked-yield',
  'measured-edible-portion',
]);
const PORTION_BASIS_KINDS = new Set(['cooked-yield', 'measured-edible-portion']);
const ESTIMATED_BASIS_KIND = 'estimated-prepared-mass';
const ESTIMATED_BASIS_METHOD = 'recipe-ingredient-mass-with-class-specific-water-v1';

function unresolvedMass(reason) {
  return { status: 'unresolved', amount: null, unit: 'g', reason };
}

function sumSourceIngredientMass(ingredients) {
  if (!Array.isArray(ingredients) || ingredients.length === 0) {
    return unresolvedMass('ingredient-list-empty-or-invalid');
  }

  let amount = 0;
  for (const ingredient of ingredients) {
    if (!ingredient || typeof ingredient !== 'object' || Array.isArray(ingredient)) {
      return unresolvedMass('ingredient-entry-invalid');
    }
    if (typeof ingredient.name !== 'string' || !ingredient.name.trim()) {
      return unresolvedMass('ingredient-name-missing');
    }
    if (ingredient.optional === true || ingredient.isOptional === true || ingredient.alternatives !== undefined) {
      return unresolvedMass('optional-or-alternative-ingredient');
    }
    if (typeof ingredient.amount !== 'number' || !Number.isFinite(ingredient.amount) || ingredient.amount <= 0) {
      return unresolvedMass('ingredient-amount-missing-or-invalid');
    }
    const unit = typeof ingredient.unit === 'string' ? ingredient.unit.trim().toLocaleLowerCase('en') : '';
    const factor = MASS_TO_GRAMS[unit];
    if (!factor) return unresolvedMass('ingredient-unit-is-not-explicit-mass');
    amount += ingredient.amount * factor;
  }

  return {
    status: 'resolved',
    amount: Math.round((amount + Number.EPSILON) * 1000) / 1000,
    unit: 'g',
    kind: 'source-listed-input-total',
    ingredientCount: ingredients.length,
  };
}

function isValidReviewDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function assertVerifiedBasis(basis) {
  const valid = basis
    && typeof basis === 'object'
    && !Array.isArray(basis)
    && basis.status === 'verified'
    && typeof basis.amount === 'number'
    && Number.isFinite(basis.amount)
    && basis.amount > 0
    && basis.unit === 'g'
    && VERIFIED_BASIS_KINDS.has(basis.kind)
    && typeof basis.sourceReference === 'string'
    && /^https:\/\//i.test(basis.sourceReference)
    && typeof basis.reviewer === 'string'
    && Boolean(basis.reviewer.trim())
    && isValidReviewDate(basis.reviewedOn);
  if (!valid) throw new TypeError('A verified nutrition basis with source evidence and review details is required.');
  return basis;
}

function assertDemoEstimatedBasis(basis) {
  const valid = basis
    && typeof basis === 'object'
    && !Array.isArray(basis)
    && basis.status === 'estimated'
    && typeof basis.amount === 'number'
    && Number.isFinite(basis.amount)
    && basis.amount > 0
    && basis.unit === 'g'
    && basis.kind === ESTIMATED_BASIS_KIND
    && basis.method === ESTIMATED_BASIS_METHOD
    && basis.environmentScope === 'development-and-test-only'
    && basis.confidence === 'low';
  if (!valid) throw new TypeError('A scoped, low-confidence demo mass estimate is required.');
  return basis;
}

function assertCalculableBasis(basis) {
  if (isVerifiedBasis(basis)) return assertVerifiedBasis(basis);
  if (isEstimatedBasis(basis)) return assertDemoEstimatedBasis(basis);
  throw new TypeError('A verified nutrition basis or scoped low-confidence demo basis is required.');
}

function assertPortionComparableBasis(basis) {
  assertVerifiedBasis(basis);
  if (!isPortionComparableBasis(basis)) {
    throw new TypeError('A prepared yield or measured edible portion basis is required; raw ingredient input mass is not a serving weight.');
  }
  return basis;
}

function isPortionComparableBasis(basis) {
  return basis?.status === 'verified' && PORTION_BASIS_KINDS.has(basis.kind);
}

function isVerifiedBasis(basis) {
  return basis?.status === 'verified' && VERIFIED_BASIS_KINDS.has(basis.kind);
}

function isEstimatedBasis(basis) {
  return basis?.status === 'estimated'
    && basis.kind === ESTIMATED_BASIS_KIND
    && basis.method === ESTIMATED_BASIS_METHOD
    && basis.environmentScope === 'development-and-test-only'
    && basis.confidence === 'low';
}

function validateNutrientValues(sourceValues) {
  if (!sourceValues || typeof sourceValues !== 'object' || Array.isArray(sourceValues)) {
    throw new TypeError('Source nutrient values must be an object.');
  }
  for (const [key, value] of Object.entries(sourceValues)) {
    if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
      throw new TypeError(`Source nutrient value ${key} must be a non-negative finite number or null.`);
    }
  }
}

function scaleNutrientValues(sourceValues, basis, portionGrams) {
  assertCalculableBasis(basis);
  validateNutrientValues(sourceValues);
  if (typeof portionGrams !== 'number' || !Number.isFinite(portionGrams) || portionGrams <= 0) {
    throw new TypeError('Portion mass must be a positive finite number of grams.');
  }
  const factor = portionGrams / basis.amount;
  return Object.fromEntries(Object.entries(sourceValues).map(([key, value]) => [
    key,
    value === null ? null : Math.round((value * factor + Number.EPSILON) * 10) / 10,
  ]));
}

function normalizeNutrientsToPer100g(sourceValues, basis) {
  assertVerifiedBasis(basis);
  validateNutrientValues(sourceValues);
  const factor = 100 / basis.amount;
  return Object.fromEntries(Object.entries(sourceValues).map(([key, value]) => [
    key,
    value === null ? null : Math.round((value * factor + Number.EPSILON) * 1000) / 1000,
  ]));
}

function normalizeNutrientsToPer100gForDemo(sourceValues, basis) {
  assertDemoEstimatedBasis(basis);
  validateNutrientValues(sourceValues);
  const factor = 100 / basis.amount;
  return Object.fromEntries(Object.entries(sourceValues).map(([key, value]) => [
    key,
    value === null ? null : Math.round((value * factor + Number.EPSILON) * 1000) / 1000,
  ]));
}

function normalizeNutrientsToPer100gForPortion(sourceValues, basis) {
  assertPortionComparableBasis(basis);
  return normalizeNutrientsToPer100g(sourceValues, basis);
}

function calculateNutrientsForPortion(sourceValues, basis, portionGrams) {
  // Source nutrient values are scaled using the declared recipe mass basis.
  // The local prototype may also use a clearly marked, low-confidence recipe-mass estimate.
  assertCalculableBasis(basis);
  return scaleNutrientValues(sourceValues, basis, portionGrams);
}

function validateRecipeBasisEvidenceRecord(record) {
  const errors = [];
  const requiredText = (value, field) => {
    if (typeof value !== 'string' || !value.trim()) errors.push(`${field} is required.`);
  };
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return { valid: false, errors: ['record must be an object.'], inputMass: null };
  }
  requiredText(record.sourceCode, 'sourceCode');
  requiredText(record.sourceRecordId, 'sourceRecordId');
  if (!/^[a-f0-9]{64}$/i.test(record.sourceNutrientComponentsSha256 || '')) errors.push('sourceNutrientComponentsSha256 must be a SHA-256 hex digest.');
  if (!['needs-manual-review', 'needs-review', 'verified', 'missing-source-detail'].includes(record.reviewStatus)) errors.push('reviewStatus is unsupported.');

  let sourceImage = null;
  if (record.sourceImageUrl !== null && record.sourceImageUrl !== undefined) {
    try {
      sourceImage = new URL(record.sourceImageUrl);
      if (sourceImage.protocol !== 'https:' || sourceImage.hostname !== 'viendinhduong.vn'
        || !sourceImage.pathname.startsWith('/storage/app/uploads/public/')) {
        errors.push('sourceImageUrl is outside the registered Institute image path.');
      }
    } catch {
      errors.push('sourceImageUrl must be an absolute HTTPS URL.');
    }
  }
  if (record.sourceImageSha256 !== null && record.sourceImageSha256 !== undefined
    && !/^[a-f0-9]{64}$/i.test(record.sourceImageSha256)) errors.push('sourceImageSha256 must be a SHA-256 hex digest when present.');

  const ingredientList = Array.isArray(record.ingredients) ? record.ingredients : [];
  if (!Array.isArray(record.ingredients)) errors.push('ingredients must be an array.');
  const inputMass = sumSourceIngredientMass(ingredientList);
  if (record.inputMassGrams !== null && record.inputMassGrams !== undefined) {
    if (inputMass.status !== 'resolved' || record.inputMassGrams !== inputMass.amount) {
      errors.push('inputMassGrams must equal the sum of explicit source ingredient masses.');
    }
  }

  const cookedYieldGrams = record.cookedYieldGrams;
  if (cookedYieldGrams !== null && cookedYieldGrams !== undefined
    && (typeof cookedYieldGrams !== 'number' || !Number.isFinite(cookedYieldGrams) || cookedYieldGrams <= 0)) {
    errors.push('cookedYieldGrams must be a positive finite number or null.');
  }
  if (cookedYieldGrams !== null && cookedYieldGrams !== undefined
    && (typeof record.cookedYieldSourceText !== 'string' || !record.cookedYieldSourceText.trim())) {
    errors.push('cookedYieldSourceText is required when cookedYieldGrams is present.');
  }
  if (record.reviewStatus === 'missing-source-detail') {
    if (sourceImage || ingredientList.length || record.nutritionBasis) errors.push('missing-source-detail records cannot contain image quantities or a nutrition basis.');
  }
  if (record.reviewStatus === 'verified') {
    try {
      assertVerifiedBasis(record.nutritionBasis);
      if (!sourceImage || !/^[a-f0-9]{64}$/i.test(record.sourceImageSha256 || '')) errors.push('verified records require a hashed source image.');
      if (!ingredientList.length || inputMass.status !== 'resolved') errors.push('verified records require complete explicit mass ingredients.');
      if (ingredientList.some(ingredient => typeof ingredient?.sourceText !== 'string' || !ingredient.sourceText.trim())) {
        errors.push('verified ingredient amounts require their original source text.');
      }
      if (inputMass.status === 'resolved' && record.inputMassGrams !== inputMass.amount) errors.push('verified records must store the exact raw input mass separately.');
      if (record.nutritionBasis.sourceReference !== record.sourceImageUrl) errors.push('verified nutrition basis must reference the reviewed source image.');
      if (record.nutritionBasis.kind === 'source-listed-input-total'
        && (inputMass.status !== 'resolved' || record.nutritionBasis.amount !== inputMass.amount)) {
        errors.push('verified input-total basis must equal the explicit ingredient mass sum.');
      }
      if (record.nutritionBasis.kind === 'cooked-yield' && cookedYieldGrams !== record.nutritionBasis.amount) {
        errors.push('verified cooked-yield basis must equal the separately recorded cookedYieldGrams.');
      }
      if (record.nutritionBasis.kind === 'measured-edible-portion'
        && (typeof record.basisEvidenceText !== 'string' || !record.basisEvidenceText.trim())) {
        errors.push('measured edible-portion basis requires explicit source evidence text.');
      }
    } catch (error) {
      errors.push(error.message);
    }
  } else if (record.nutritionBasis?.status === 'verified') {
    errors.push('nutritionBasis cannot be verified while record reviewStatus is not verified.');
  }

  return {
    valid: errors.length === 0,
    errors,
    inputMass: inputMass.status === 'resolved' ? inputMass : null,
  };
}

module.exports = {
  sumSourceIngredientMass,
  normalizeNutrientsToPer100g,
  normalizeNutrientsToPer100gForDemo,
  normalizeNutrientsToPer100gForPortion,
  assertPortionComparableBasis,
  isPortionComparableBasis,
  isVerifiedBasis,
  isEstimatedBasis,
  assertDemoEstimatedBasis,
  calculateNutrientsForPortion,
  validateRecipeBasisEvidenceRecord,
};
