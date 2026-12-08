'use strict';

const { normalizeIngredientName } = require('./ingredient-catalog');

const COMPOSITE_RECIPE_ALIASES = new Map([
  [normalizeIngredientName('Thịt ba chỉ kho tàu'), normalizeIngredientName('Thịt lợn ba chỉ kho tàu')],
]);
const MASS_UNIT = 'g';
const PRECISION = 1000;
const MAX_EXPANSION_DEPTH = 8;

function roundMass(value) {
  return Math.round((value + Number.EPSILON) * PRECISION) / PRECISION;
}

function compositionSignature(recipe) {
  return JSON.stringify(recipe.ingredients.map(item => [normalizeIngredientName(item.name), item.amount, item.unit]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
}

function buildRecipeIndex(recipeRecords) {
  const index = new Map();
  for (const recipe of Array.isArray(recipeRecords) ? recipeRecords : []) {
    const key = normalizeIngredientName(recipe?.name);
    if (!key || !Array.isArray(recipe?.ingredients)) continue;
    const records = index.get(key) || [];
    records.push(recipe);
    index.set(key, records);
  }
  return index;
}

function expandableChild(recipe, parentId, activeRecipeIds = new Set()) {
  if (!recipe || recipe.id === parentId || activeRecipeIds.has(recipe.id)
    || !Array.isArray(recipe.ingredients) || recipe.ingredients.length < 2) return false;
  return recipe.ingredients.every(item => item && typeof item.name === 'string'
    && Number.isFinite(item.amount) && item.amount > 0 && item.unit === MASS_UNIT);
}

function resolveChildRecipe(ingredient, parentId, recipeIndex, activeRecipeIds) {
  const sourceKey = normalizeIngredientName(ingredient?.name);
  const targetKey = COMPOSITE_RECIPE_ALIASES.get(sourceKey) || sourceKey;
  const candidates = (recipeIndex.get(targetKey) || [])
    .filter(candidate => expandableChild(candidate, parentId, activeRecipeIds))
    .sort((left, right) => String(left.id).localeCompare(String(right.id)));
  if (!candidates.length) return { child: null, ambiguous: false };
  const signatures = new Set(candidates.map(compositionSignature));
  if (signatures.size !== 1) return { child: null, ambiguous: true };
  return { child: candidates[0], ambiguous: false };
}

function sourceCompositeEvidence(ingredient) {
  const fields = [
    'sourceText', 'sourceImageUrl', 'sourceImageSha256', 'sourceRecordId', 'sourceRow', 'sourceCode',
    'sourceAmountText', 'sourceEnergyKcalText', 'ingredientEvidenceStatus',
  ];
  return Object.fromEntries(fields.filter(field => ingredient[field] !== undefined).map(field => [field, ingredient[field]]));
}

function scaleChildIngredients(children, targetMass, parentRecipe, composite, childRecipe) {
  const childMass = children.reduce((total, ingredient) => total + ingredient.amount, 0);
  if (!(childMass > 0)) return null;
  const factor = targetMass / childMass;
  const scaled = children.map((ingredient, index) => ({
    ...ingredient,
    amount: index === children.length - 1 ? null : roundMass(ingredient.amount * factor),
    role: 'expanded-composite-ingredient',
    ...(ingredient.ingredientEvidenceStatus === 'ocr-candidate-awaiting-manual-review' ? {
      sourceEvidenceReviewStatus: ingredient.ingredientEvidenceStatus,
      ingredientEvidenceStatus: 'source-image-ocr-demo-estimate',
    } : {}),
    derivedFromComposite: {
      parentRecipeId: parentRecipe.id,
      compositeName: composite.name,
      originalAmount: composite.amount,
      originalUnit: composite.unit,
      childRecipeId: childRecipe.id,
      childNutritionFoodCode: childRecipe.nutritionFoodCode || null,
      childRecipeName: childRecipe.name,
      childIngredientOriginalAmount: ingredient.amount,
      childIngredientOriginalUnit: ingredient.unit,
      compositeSourceEvidence: sourceCompositeEvidence(composite),
      scalingMethod: 'preserve-composite-mass-proportional-to-child-recipe-ingredients-v1',
    },
  }));
  const assigned = scaled.slice(0, -1).reduce((total, ingredient) => total + ingredient.amount, 0);
  scaled.at(-1).amount = roundMass(targetMass - assigned);
  if (scaled.at(-1).amount <= 0) return null;
  return scaled;
}

function expandOne(ingredient, parentRecipe, recipeIndex, activeRecipeIds, activeRecipeNames, depth) {
  if (depth >= MAX_EXPANSION_DEPTH || ingredient?.unit !== MASS_UNIT
    || !Number.isFinite(ingredient.amount) || ingredient.amount <= 0) return { items: [ingredient], expanded: 0, ambiguous: 0 };
  const match = resolveChildRecipe(ingredient, parentRecipe.id, recipeIndex, activeRecipeIds);
  if (!match.child) return { items: [ingredient], expanded: 0, ambiguous: match.ambiguous ? 1 : 0 };
  const child = match.child;
  if (child.ingredients.some(item => activeRecipeNames.has(normalizeIngredientName(item.name)))) {
    return { items: [ingredient], expanded: 0, ambiguous: 0 };
  }
  const nextActive = new Set(activeRecipeIds);
  nextActive.add(child.id);
  const nextActiveNames = new Set(activeRecipeNames);
  nextActiveNames.add(normalizeIngredientName(child.name));
  const flattened = [];
  let expanded = 0;
  let ambiguous = 0;
  for (const childIngredient of child.ingredients) {
    const nested = expandOne(childIngredient, child, recipeIndex, nextActive, nextActiveNames, depth + 1);
    flattened.push(...nested.items);
    expanded += nested.expanded;
    ambiguous += nested.ambiguous;
  }
  const scaled = scaleChildIngredients(flattened, ingredient.amount, parentRecipe, ingredient, child);
  if (!scaled) return { items: [ingredient], expanded: 0, ambiguous };
  return { items: scaled, expanded: expanded + 1, ambiguous };
}

function expandCompositeRecipeIngredients({ ingredients, parentRecipe, recipeRecords } = {}) {
  if (!Array.isArray(ingredients) || !parentRecipe || !Array.isArray(recipeRecords)) {
    throw new TypeError('Ingredients, a parent recipe, and recipe records are required.');
  }
  const recipeIndex = buildRecipeIndex(recipeRecords);
  const active = new Set(parentRecipe.id ? [parentRecipe.id] : []);
  const activeNames = new Set(parentRecipe.name ? [normalizeIngredientName(parentRecipe.name)] : []);
  const output = [];
  let expandedCompositeCount = 0;
  let skippedAmbiguousCount = 0;
  for (const ingredient of ingredients) {
    const result = expandOne(ingredient, parentRecipe, recipeIndex, active, activeNames, 0);
    output.push(...result.items);
    expandedCompositeCount += result.expanded;
    skippedAmbiguousCount += result.ambiguous;
  }
  return { ingredients: output, expandedCompositeCount, skippedAmbiguousCount };
}

module.exports = { COMPOSITE_RECIPE_ALIASES, expandCompositeRecipeIngredients };
