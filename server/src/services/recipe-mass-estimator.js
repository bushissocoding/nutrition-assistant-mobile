'use strict';

function normalize(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd').toLocaleLowerCase('vi').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function round(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function waterTargetForRecipe(recipe) {
  const sourceName = String(recipe?.name || '').trim().toLocaleLowerCase('vi');
  const name = normalize(recipe?.name);
  const dryNoodleDish = /\b(?:xao|tron|kho|chien|ran|nuong|rang|cham|dam|cuon|nam bo|cha|dau mam tom)\b/.test(name);
  const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
  if (dryNoodleDish) return null;
  if (/\blau\b/.test(name) && !/(?:^|\s)lấu(?:\s|$)/iu.test(sourceName)) {
    return { amountMl: 500, reason: 'one-serving-hotpot-broth-estimate' };
  }
  if (/^canh\b/.test(name)) return { amountMl: 300, reason: 'one-serving-vietnamese-soup-estimate' };
  if (/\bchao\b/.test(name) && !/(?:^|\s)chảo(?:\s|$)/iu.test(sourceName)) {
    const alreadyPreparedPorridge = ingredients.some(ingredient => /\bchao\b/.test(normalize(ingredient?.name)));
    return alreadyPreparedPorridge ? null : { amountMl: 350, reason: 'one-serving-porridge-liquid-estimate' };
  }
  if (/\bsup\b/.test(name)) return { amountMl: 300, reason: 'one-serving-soup-liquid-estimate' };
  const noodleSoup = /(?:^|\s)(?:phở|pho)(?:\s|$)/iu.test(sourceName)
    || /\b(?:hu tieu|mi nuoc|bun (?:bo|rieu|ca|moc|thang|oc|mang|thai|hue|ngan|mam)|mien (?:ga|luon|mang|oc))\b/.test(name);
  if (noodleSoup) return { amountMl: 350, reason: 'one-serving-noodle-broth-estimate' };
  return null;
}

function isWaterOrBroth(name) {
  const normalized = normalize(name);
  return /\bnuoc\s*(?:loc|sach|dung(?:\s+(?:lau|ninh))?|soi|canh)\b|nuoc hoac nuoc dung/.test(normalized);
}

function isDryRice(name) {
  const normalized = normalize(name);
  return /\bgao\b/.test(normalized)
    && !/\b(?:com|bot|thinh|banh|bong|ruou|miso|giay|bun|pho|mien|hu tieu)\b/.test(normalized);
}

function liquidDensityEstimate(name) {
  const normalized = normalize(name);
  if (/dau|oil/.test(normalized)) return { gramsPerMl: 0.92, method: 'vegetable-oil-density-demo-estimate' };
  if (/sua|milk|yakult/.test(normalized)) return { gramsPerMl: 1.03, method: 'milk-density-demo-estimate' };
  if (/nuoc|tra|che|ca phe|coffee|juice|nuoc ep|sua chua uong/.test(normalized)) {
    return { gramsPerMl: 1, method: 'water-like-liquid-density-demo-estimate' };
  }
  return { gramsPerMl: 1, method: 'unclassified-volume-density-demo-estimate' };
}

function estimateRecipeMass(recipe) {
  if (!recipe || typeof recipe !== 'object' || !Array.isArray(recipe.ingredients)) {
    throw new TypeError('A recipe with an ingredients array is required.');
  }
  const ingredients = recipe.ingredients.map(ingredient => ({ ...ingredient }));
  const additions = [];
  const waterTarget = waterTargetForRecipe(recipe);
  const existingWaterMl = ingredients.reduce((total, ingredient) => {
    if (ingredient.role === 'estimated-cooking-water') {
      const previouslyEstimatedDishWater = Number(ingredient.estimatedDishWaterMl);
      return total + (Number.isFinite(previouslyEstimatedDishWater) && previouslyEstimatedDishWater >= 0
        ? previouslyEstimatedDishWater : Number(ingredient.amount) || 0);
    }
    if (!isWaterOrBroth(ingredient.name) || !Number.isFinite(ingredient.amount) || ingredient.amount <= 0) return total;
    const unit = ingredient.unit?.toLocaleLowerCase('en');
    if (unit === 'ml' || unit === 'g') return total + ingredient.amount;
    if (unit === 'l' || unit === 'kg') return total + ingredient.amount * 1000;
    if (unit === 'mg') return total + ingredient.amount / 1000;
    return total;
  }, 0);
  const dryRiceGrams = ingredients.reduce((total, ingredient) => {
    if (!isDryRice(ingredient.name) || ingredient.unit?.toLocaleLowerCase('en') !== 'g'
      || !Number.isFinite(ingredient.amount) || ingredient.amount <= 0) return total;
    return total + ingredient.amount;
  }, 0);
  const existingRiceWaterMl = ingredients.reduce((total, ingredient) => total
    + (ingredient.role === 'estimated-cooking-water' ? Number(ingredient.estimatedRiceWaterMl) || 0 : 0), 0);
  const targetRiceWaterMl = Math.round(dryRiceGrams * 1.35);
  const riceWaterMl = Math.max(0, targetRiceWaterMl - existingRiceWaterMl);
  const soupWaterMl = waterTarget ? Math.max(0, waterTarget.amountMl - existingWaterMl) : 0;
  const totalWaterMlToAdd = riceWaterMl + soupWaterMl;
  if (totalWaterMlToAdd > 0) {
    const name = riceWaterMl && soupWaterMl
      ? 'Nước nấu ước tính'
      : riceWaterMl ? 'Nước hấp thụ khi nấu gạo (ước tính)' : 'Nước dùng ước tính';
    const addition = {
      name,
      amount: round(totalWaterMlToAdd),
      unit: 'ml',
      role: 'estimated-cooking-water',
      estimateMethod: riceWaterMl && soupWaterMl
        ? 'rice-hydration-and-dish-water-target-v1'
        : riceWaterMl ? 'dry-rice-absorbed-water-1.35x-v1' : waterTarget.reason,
      estimatedRiceWaterMl: riceWaterMl,
      estimatedDishWaterMl: soupWaterMl,
      reviewStatus: 'demo-estimate',
    };
    additions.push(addition);
    ingredients.push(addition);
  }

  let explicitIngredientMassGrams = 0;
  let liquidMassGrams = 0;
  const densityMethods = new Set();
  for (const ingredient of ingredients) {
    const amount = ingredient.amount;
    const unit = typeof ingredient.unit === 'string' ? ingredient.unit.trim().toLocaleLowerCase('en') : '';
    if (!Number.isFinite(amount) || amount <= 0) throw new TypeError(`Invalid amount in recipe ingredient: ${ingredient.name || '(unnamed)'}.`);
    if (unit === 'g') {
      if (ingredient.role !== 'estimated-cooking-water') explicitIngredientMassGrams += amount;
      continue;
    }
    if (unit === 'kg') {
      if (ingredient.role !== 'estimated-cooking-water') explicitIngredientMassGrams += amount * 1000;
      continue;
    }
    if (unit === 'mg') {
      if (ingredient.role !== 'estimated-cooking-water') explicitIngredientMassGrams += amount / 1000;
      continue;
    }
    if (unit === 'ml') {
      const density = liquidDensityEstimate(ingredient.name);
      liquidMassGrams += amount * density.gramsPerMl;
      densityMethods.add(density.method);
      continue;
    }
    if (unit === 'l') {
      const density = liquidDensityEstimate(ingredient.name);
      liquidMassGrams += amount * 1000 * density.gramsPerMl;
      densityMethods.add(density.method);
      continue;
    }
    throw new TypeError(`Unsupported ingredient unit for mass estimate: ${unit || '(missing)'}.`);
  }

  const normalized = {
    status: 'estimated',
    method: 'recipe-ingredient-mass-with-class-specific-water-v1',
    confidence: 'low',
    explicitIngredientMassGrams: round(explicitIngredientMassGrams),
    existingWaterMl: round(existingWaterMl),
    estimatedAddedWaterMl: round(ingredients.reduce((total, ingredient) => total
      + (ingredient.role === 'estimated-cooking-water' ? Number(ingredient.amount) || 0 : 0), 0)),
    estimatedWaterTargetMl: waterTarget?.amountMl ?? null,
    waterTargetReason: waterTarget?.reason ?? (riceWaterMl ? 'dry-rice-hydration' : null),
    liquidMassGrams: round(liquidMassGrams),
    estimatedPreparedMassGrams: round(explicitIngredientMassGrams + liquidMassGrams),
    methodDetails: [
      'Recipe ingredient amounts are demonstration estimates unless individually linked to a transcribed source-image line.',
      'One serving of canh uses a 300 ml broth target; noodle soup uses 350 ml, porridge 350 ml, clear soup 300 ml, and hotpot 500 ml.',
      'Dry rice uses an estimated 1.35 ml absorbed water per gram; other explicitly named liquids use ingredient-class density estimates.',
      'No evaporation or trimming loss is subtracted; prepared mass is an estimated gross serving mass.',
    ],
    densityMethods: [...densityMethods].sort(),
    additions,
  };
  if (normalized.estimatedPreparedMassGrams <= 0) throw new TypeError('Estimated prepared mass must be positive.');
  return normalized;
}

module.exports = { estimateRecipeMass, liquidDensityEstimate, waterTargetForRecipe };
