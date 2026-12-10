const { createHash } = require('node:crypto');
const { classifyFoodMeasurement, isAssumedWaterIngredient } = require('./food-measurement');

const UNIT_DIMENSIONS = Object.freeze({
  g: 'mass', kg: 'mass',
  ml: 'volume', l: 'volume',
  piece: 'count', bunch: 'count', pack: 'count', bottle: 'count',
});
const DIMENSION_UNITS = Object.freeze({ mass: ['g', 'kg'], volume: ['ml', 'l'] });
const UNIT_ORDER = ['g', 'kg', 'ml', 'l', 'piece', 'bunch', 'pack', 'bottle'];
const OPTIONAL_OR_ALTERNATIVE_PATTERN = /\b(?:hoac|tuy chon)\b/;

const HOUSEHOLD_STAPLE_PATTERN = /(?:^| )(?:duong|duong cat|duong phe|muoi|muoi an|nuoc mam|mam tom|nuoc tuong|xi dau|tieu|hat nem|mi chinh|bot canh|dau an|dau thuc vat|giam|nuoc loc|nuoc sach)(?: |$)/;

function isHouseholdStaple(value) {
  return HOUSEHOLD_STAPLE_PATTERN.test(normalizeIngredientName(value)) || isAssumedWaterIngredient(value);
}

function isLiquidMilk(value) {
  const name = normalizeIngredientName(value);
  return /(?:^| )(?:sua tuoi|sua bo|sua thanh trung|milk)(?: |$)/.test(name)
    && !/(?:^| )(?:sua chua|sua dac|sua bot)(?: |$)/.test(name);
}

function purchaseUnitForIngredient({ name, category, dimension, defaultUnit }) {
  const normalized = normalizeIngredientName(name);
  if (/^(?:nuoc mam|mam tom|nuoc tuong|xi dau|dau an|dau thuc vat)$/.test(normalized)) return 'bottle';
  if (isLiquidMilk(name)) return 'ml';
  if (category?.group === 'meat_seafood') return 'g';
  if (dimension === 'volume') return 'ml';
  return defaultUnit || 'g';
}

function normalizeIngredientName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLocaleLowerCase('vi')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function ingredientId(normalizedName) {
  const slug = normalizedName.replace(/ /g, '-').slice(0, 48).replace(/-+$/g, '') || 'unknown';
  const digest = createHash('sha256').update(normalizedName, 'utf8').digest('hex').slice(0, 12);
  return `ingredient:${slug}-${digest}`;
}

function buildIngredientCatalog({ records, recipeSnapshot } = {}) {
  if (!Array.isArray(records) || typeof recipeSnapshot !== 'string' || !recipeSnapshot.trim()) {
    throw new TypeError('A recipe records array and its source snapshot are required.');
  }
  const ingredients = new Map();
  let recipeOccurrences = 0;

  for (const recipe of records) {
    if (typeof recipe?.id !== 'string' || !recipe.id.trim() || !Array.isArray(recipe.ingredients)) continue;
    const reviewStatus = recipe.ingredientReviewStatus || 'verified';
    if (!['verified', 'source-image-transcribed', 'generated-demo-estimate', 'source-image-transcribed-demo-estimate', 'source-image-ocr-demo-estimate'].includes(reviewStatus)) continue;
    for (const entry of recipe.ingredients) {
      const name = typeof entry?.name === 'string' ? entry.name.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
      const normalizedName = normalizeIngredientName(name);
      if (!normalizedName) continue;
      const unit = typeof entry.unit === 'string' ? entry.unit.trim().toLocaleLowerCase('en') : '';
      const amount = Number(entry.amount);
      const dimension = UNIT_DIMENSIONS[unit] || 'unsupported';
      recipeOccurrences += 1;
      let row = ingredients.get(normalizedName);
      if (!row) {
        row = {
          id: ingredientId(normalizedName),
          name,
          normalizedName,
          category: classifyFoodMeasurement({ name }),
          occurrences: [],
          recipeIds: new Set(),
          linkedNutritionFoodIds: new Set(),
          dimensions: new Set(),
          observedUnits: new Set(),
          unsupportedUnits: new Set(),
          requiresReview: false,
        };
        ingredients.set(normalizedName, row);
      }
      if (/[,;]/.test(name) || OPTIONAL_OR_ALTERNATIVE_PATTERN.test(normalizedName)) row.requiresReview = true;
      if (entry.ingredientEvidenceStatus === 'ocr-candidate-awaiting-manual-review') row.requiresReview = true;
      row.recipeIds.add(recipe.id);
      if (typeof entry.nutritionFoodId === 'string' && entry.nutritionFoodId.trim()) {
        row.linkedNutritionFoodIds.add(entry.nutritionFoodId.trim());
      }
      row.occurrences.push({
        recipeId: recipe.id,
        ...(Number.isFinite(amount) && amount > 0 ? { amount } : {}),
        ...(unit ? { unit } : {}),
        ...(typeof entry.role === 'string' && entry.role.trim() ? { role: entry.role.trim() } : {}),
        recipeIngredientReviewStatus: reviewStatus,
        ...(typeof entry.sourceText === 'string' && entry.sourceText.trim() ? { sourceText: entry.sourceText } : {}),
        ...(typeof entry.sourceImageUrl === 'string' && entry.sourceImageUrl.trim() ? { sourceImageUrl: entry.sourceImageUrl } : {}),
        ...(typeof entry.sourceImageSha256 === 'string' && entry.sourceImageSha256.trim() ? { sourceImageSha256: entry.sourceImageSha256 } : {}),
        ...(typeof entry.sourceRecordId === 'string' && entry.sourceRecordId.trim() ? { sourceRecordId: entry.sourceRecordId } : {}),
        ...(Number.isInteger(entry.sourceRow) ? { sourceRow: entry.sourceRow } : {}),
        ...(typeof entry.sourceCode === 'string' && entry.sourceCode.trim() ? { sourceCode: entry.sourceCode } : {}),
        ...(typeof entry.ingredientEvidenceStatus === 'string' && entry.ingredientEvidenceStatus.trim()
          ? { ingredientEvidenceStatus: entry.ingredientEvidenceStatus } : {}),
        ...(typeof entry.sourceEvidenceReviewStatus === 'string' && entry.sourceEvidenceReviewStatus.trim()
          ? { sourceEvidenceReviewStatus: entry.sourceEvidenceReviewStatus } : {}),
        ...(typeof entry.estimateMethod === 'string' && entry.estimateMethod.trim() ? { estimateMethod: entry.estimateMethod } : {}),
        ...(typeof entry.nutritionFoodCode === 'string' && entry.nutritionFoodCode.trim() ? { nutritionFoodCode: entry.nutritionFoodCode.trim() } : {}),
        ...(typeof entry.nutritionFoodId === 'string' && entry.nutritionFoodId.trim() ? { nutritionFoodId: entry.nutritionFoodId.trim() } : {}),
      });
      if (dimension === 'unsupported') row.unsupportedUnits.add(unit || 'missing');
      else {
        row.dimensions.add(dimension);
        row.observedUnits.add(unit);
      }
    }
  }

  const catalogRecords = [...ingredients.values()].map(row => {
    const dimensions = [...row.dimensions];
    const hasDryGrainVolumeConflict = row.category.group === 'grain_dry'
      && [...row.observedUnits].some(unit => unit === 'ml' || unit === 'l');
    const observedDimension = dimensions.length === 1 && row.unsupportedUnits.size === 0 && !hasDryGrainVolumeConflict
      ? dimensions[0]
      : 'ambiguous';
    const dimension = isLiquidMilk(row.name) && row.unsupportedUnits.size === 0 ? 'volume' : observedDimension;
    const requiresCompositionReview = row.requiresReview;
    const requiresUnitReview = dimension === 'ambiguous';
    const requiresOcrReview = row.occurrences.some(occurrence => occurrence.ingredientEvidenceStatus === 'ocr-candidate-awaiting-manual-review');
    const requiresReview = requiresCompositionReview || requiresUnitReview || requiresOcrReview;
    const observedUnits = [...row.observedUnits].sort((a, b) => UNIT_ORDER.indexOf(a) - UNIT_ORDER.indexOf(b));
    const allowedUnits = dimension === 'mass' || dimension === 'volume'
      ? [...DIMENSION_UNITS[dimension]]
      : dimension === 'count' ? observedUnits : [];
    const defaultUnit = dimension === 'mass' ? 'g'
      : dimension === 'volume' ? 'ml'
        : dimension === 'count' ? observedUnits[0] || null
          : null;
    const sourceRecipeIds = [...row.recipeIds].sort((a, b) => a.localeCompare(b));
    const recipeIngredientReviewStatuses = [...new Set(row.occurrences.map(occurrence => occurrence.recipeIngredientReviewStatus))].sort();
    const hasDemoEstimate = recipeIngredientReviewStatuses.some(status => status.endsWith('demo-estimate'));
    const hasSourceImageIngredient = row.occurrences.some(occurrence => typeof occurrence.sourceImageUrl === 'string');
    const hasProjectRecipeIngredient = row.occurrences.some(occurrence => typeof occurrence.sourceImageUrl !== 'string');
    const ingredientSourceId = hasSourceImageIngredient
      ? hasProjectRecipeIngredient ? 'project-recipes-and-vietnam-nin-images' : 'vietnam-nin-lookup-images'
      : 'project-recipe-drafts';
    const measurement = {
      group: row.category.group,
      categoryLabel: row.category.categoryLabel,
      dimension,
      defaultUnit,
      allowedUnits,
      observedUnits,
      unitHint: allowedUnits.length
        ? isLiquidMilk(row.name)
          ? 'Ưu tiên mua theo ml hoặc l; công thức ghi g được quy đổi bằng mật độ demo.'
          : ''
        : 'Đơn vị trong các bản nháp chưa thống nhất; chưa thể thêm vào danh sách.',
    };
    const householdStaple = isHouseholdStaple(row.name);
    const shoppingUnit = purchaseUnitForIngredient({ name: row.name, category: row.category, dimension, defaultUnit });
    return {
      id: row.id,
      name: row.name,
      category: row.category.categoryLabel,
      measurement,
      availableForGrocery: allowedUnits.length > 0 && !requiresReview && !householdStaple,
      shopping: {
        purchaseUnit: shoppingUnit,
        stockPolicy: householdStaple ? 'assumed-household-staple' : 'tracked',
        amountTrackingRequired: !householdStaple,
        addToShoppingByDefault: !householdStaple,
        restockWhenMarkedOut: true,
      },
      requiresReview,
      compositionReviewRequired: requiresCompositionReview,
      allergenEvidence: {
        status: 'unknown',
        crossContactStatus: 'unknown',
        coveredAllergens: [],
        contains: [],
        mayContain: [],
        crossContactRisks: [],
        note: 'Bản nháp công thức không có dữ liệu đã xác minh về thành phần gây dị ứng hoặc nhiễm chéo.',
      },
      ...(requiresOcrReview ? { reviewReason: 'source-image-ocr-candidate-needs-manual-review' }
        : requiresCompositionReview ? { reviewReason: 'source-label-combines-multiple-or-optional-items' }
        : hasDryGrainVolumeConflict ? { reviewReason: 'dry-grain-volume-conflict' }
          : requiresUnitReview ? { reviewReason: 'unit-dimension-unresolved' } : {}),
      recipeOccurrenceCount: row.occurrences.length,
      demoEstimateOccurrenceCount: row.occurrences.filter(occurrence => occurrence.recipeIngredientReviewStatus.endsWith('demo-estimate')).length,
      recipeOccurrences: row.occurrences.sort((a, b) => a.recipeId.localeCompare(b.recipeId)),
      recipeIngredientReviewStatuses,
      provenance: {
        sourceId: ingredientSourceId,
        sourceFile: 'database/data/recipe/food_recipes.json',
        recipeSnapshot,
        recipeIds: sourceRecipeIds,
        linkedNutritionFoodIds: [...row.linkedNutritionFoodIds].sort((a, b) => a.localeCompare(b)),
        license: hasSourceImageIngredient ? null : 'CC-BY-4.0',
        attribution: hasSourceImageIngredient
          ? `Ứng viên nguyên liệu từ ảnh tra cứu Viện Dinh dưỡng${hasProjectRecipeIngredient ? ' cùng bản nháp công thức của Nutrition Assistant' : ''}; từng dòng giữ URL/ảnh băm nguồn. Chỉ sử dụng trong demo đồ án theo phạm vi đã cho phép.`
          : 'Nutrition Assistant dataset contributor, recipe drafts in database/data/recipe/food_recipes.json, CC BY 4.0.',
        method: 'Deduplicated by normalized ingredient name; recipe quantities retain their source-image or project-demo-estimate status. Metric conversions stay within the same dimension; explicitly estimated cooking water is kept as a separate volume ingredient.',
        reuseScope: 'development-and-test-only',
        reviewStatus: requiresOcrReview ? 'source-image-ocr-candidate-needs-review'
          : hasDemoEstimate ? 'demo-estimate'
          : requiresCompositionReview ? 'composition-review-required'
          : requiresUnitReview ? 'unit-review-required' : 'draft-reference',
        ...(hasDemoEstimate ? { estimateConfidence: 'low' } : {}),
        recipeIngredientReviewStatuses: [...new Set(row.occurrences.map(occurrence => occurrence.recipeIngredientReviewStatus))].sort(),
      },
    };
  }).sort((a, b) => a.id.localeCompare(b.id));

  return {
    schemaVersion: 1,
    source: {
      id: 'project-recipe-and-image-ingredients',
      file: 'database/data/recipe/food_recipes.json',
      snapshot: recipeSnapshot,
      attribution: 'Tổng hợp bản nháp công thức CC BY 4.0 và ứng viên OCR từ ảnh tra cứu Viện Dinh dưỡng; từng mục lưu phạm vi tái sử dụng và liên kết nguồn phù hợp.',
    },
    counts: {
      sourceRecipes: records.length,
      recipeOccurrences,
      uniqueIngredients: catalogRecords.length,
      groceryAvailable: catalogRecords.filter(item => item.availableForGrocery).length,
      assumedHouseholdStaples: catalogRecords.filter(item => item.shopping.stockPolicy === 'assumed-household-staple').length,
      groceryReviewRequired: catalogRecords.filter(item => !item.availableForGrocery).length,
      unitReviewRequired: catalogRecords.filter(item => item.measurement.dimension === 'ambiguous').length,
      compositionReviewRequired: catalogRecords.filter(item => item.compositionReviewRequired).length,
    },
    records: catalogRecords,
  };
}

module.exports = { UNIT_DIMENSIONS, buildIngredientCatalog, ingredientId, isHouseholdStaple, isLiquidMilk, normalizeIngredientName, purchaseUnitForIngredient };
