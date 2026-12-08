const { PENDING_DATASET_MESSAGE, parseFoodId } = require('./food-source');
const { generatePlanWithRetainedMeals, validateMealPlanRequest } = require('./meal-planner');
const { MEAL_PLANNER_ALGORITHM_VERSION } = require('../../../shared/domain/meal-planner-version.cjs');
const { classifyRecipeRoles } = require('../../../shared/domain/meal-roles.cjs');
const {
  isEstimatedBasis,
  normalizeNutrientsToPer100g,
  normalizeNutrientsToPer100gForDemo,
} = require('./nutrition-basis');

function normalizeMatch(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function foodSearchTerm(food) {
  if (typeof food?.sourceSearchTerm === 'string' && food.sourceSearchTerm.trim()) return food.sourceSearchTerm.trim();
  const description = food?.preparation?.description;
  const match = typeof description === 'string' && /Source query:\s*([^.]*)/i.exec(description);
  return match?.[1]?.trim() || '';
}

function unavailable(code, message, catalogVersion = null) {
  return {
    contractVersion: 1,
    status: 'unavailable',
    planFeasible: false,
    plan: [],
    dailyTotals: null,
    estimatedCostVnd: null,
    grocery: [],
    warnings: [],
    unavailability: { code, message },
    disclaimer: 'Không tạo được kế hoạch từ dữ liệu có nguồn đầy đủ. Nội dung không phải tư vấn y khoa.',
    metadata: { catalogVersion, algorithmVersion: MEAL_PLANNER_ALGORITHM_VERSION, nutrientUnits: {} },
  };
}

function uniqueRecentFoodSignatures(signatures) {
  const byKey = new Map();
  for (const signature of signatures) {
    for (const foodId of new Set(signature.foodIds)) {
      byKey.set(`${signature.slot}:${foodId}`, { slot: signature.slot, foodIds: [foodId] });
    }
  }
  return [...byKey.values()];
}

function toPlannerFood(foodRecord, sourcedFood) {
  const values = sourcedFood?.nutrition?.values;
  const sourceBasis = sourcedFood?.nutrition?.basis;
  const source = sourcedFood?.source;
  const sourceRecordId = source?.recordId;
  const review = sourcedFood?.review;
  const nutritionProvenance = sourcedFood?.provenance?.groups?.nutrition;
  const basisKind = sourceBasis?.kind || (sourceBasis?.ediblePortion === true ? 'measured-edible-portion' : null);
  const estimatedBasis = isEstimatedBasis(sourceBasis);
  const verifiedBasis = sourceBasis?.status === undefined || sourceBasis?.status === 'verified';
  const validReview = estimatedBasis
    ? review?.status === 'demo-estimate'
    : review?.status === 'approved' && typeof review.reviewedBy === 'string' && Boolean(review.reviewedBy.trim());
  if (!values || typeof values !== 'object' || !source?.id || !sourceRecordId || !source.edition
    || !sourceBasis || !verifiedBasis && !estimatedBasis
    || !basisKind || !validReview
    || !nutritionProvenance?.sourceReference) return null;
  const basis = estimatedBasis ? sourceBasis : {
    amount: sourceBasis.amount,
    unit: sourceBasis.unit,
    status: 'verified',
    kind: basisKind,
    sourceReference: nutritionProvenance.sourceReference,
    reviewer: review.reviewedBy,
    reviewedOn: review.reviewedOn,
  };
  let per100g;
  try {
    const sourceValues = Object.fromEntries(Object.entries(values).map(([key, nutrient]) => [key, nutrient?.value ?? null]));
    per100g = estimatedBasis
      ? normalizeNutrientsToPer100gForDemo(sourceValues, basis)
      : normalizeNutrientsToPer100g(sourceValues, basis);
  } catch {
    return null;
  }
  return {
    id: sourcedFood.id,
    version: `${sourceRecordId}-${source.edition}`,
    name: sourcedFood.name,
    aliases: Array.isArray(foodRecord?.aliases) ? foodRecord.aliases : [],
    category: foodRecord.category,
    allergens: Array.isArray(sourcedFood.allergens) ? sourcedFood.allergens : [],
    mayContainAllergens: Array.isArray(sourcedFood.mayContainAllergens) ? sourcedFood.mayContainAllergens : [],
    crossContactAllergens: Array.isArray(sourcedFood.crossContactAllergens) ? sourcedFood.crossContactAllergens : [],
    allergenEvidence: sourcedFood.allergenEvidence || {
      status: 'unknown',
      crossContactStatus: 'unknown',
      coveredAllergens: [],
      contains: [],
      mayContain: [],
      crossContactRisks: [],
      note: 'Nguồn thực phẩm chưa cung cấp đánh giá dị ứng hoặc nhiễm chéo.',
    },
    tags: foodRecord.tags || [],
    mealRoles: foodRecord.mealRoles || classifyRecipeRoles({ ...sourcedFood.recipeDraft, name: sourcedFood.name }),
    preparation: foodRecord.preparation,
    serving: { amount: 100, unit: 'g', household: '', conversions: [] },
    nutrition: { basis: { ...basis, ediblePortion: sourceBasis.ediblePortion === true }, values },
    per100g,
    provenance: { groups: {
      nutrition: {
        sourceId: source.id,
        sourceRecordId,
        edition: source.edition,
        method: estimatedBasis
          ? `Source nutrient amounts are unchanged and normalized from a ${basis.amount} g low-confidence demo mass estimate (${basis.method}).`
          : `Source nutrient values mapped by nutrient ID and unit, then normalized from the reviewed ${basis.amount} g basis.`,
      },
      serving: {
        sourceId: source.id,
        sourceRecordId,
        edition: source.edition,
        sourceReference: nutritionProvenance.sourceReference,
        method: estimatedBasis
          ? `low-confidence prepared mass estimate from the project recipe and cooking-water assumptions (${basis.kind}).`
          : `Portion basis reviewed from the linked source image (${basis.kind}).`,
      },
    } },
    source,
    review: estimatedBasis
      ? { status: 'demo-estimate', confidence: 'low', method: basis.method }
      : { status: 'approved', reviewedBy: review.reviewedBy, reviewedOn: review.reviewedOn },
    price: foodRecord.price || null,
  };
}

async function createSourcedMealPlan({ foods, mealTemplates, catalog, profile, foodSource, snapshotPlanner, input } = {}) {
  const currentCatalogVersion = snapshotPlanner?.catalog?.version || catalog?.version || null;
  if (!profile) return unavailable('PROFILE_REQUIRED', 'Hãy hoàn tất hồ sơ trước khi tạo kế hoạch.', currentCatalogVersion);
  if (Array.isArray(profile.red_flags) && profile.red_flags.length) return unavailable('HEALTH_REVIEW_REQUIRED', 'Hồ sơ có dấu hiệu cần được nhân viên y tế đánh giá; chưa tạo kế hoạch.', currentCatalogVersion);
  if (snapshotPlanner && (snapshotPlanner.catalog?.status === 'pending-reviewed-bases'
    || !Array.isArray(snapshotPlanner.foods) || snapshotPlanner.foods.length === 0)) {
    return unavailable('NUTRITION_BASIS_UNVERIFIED', 'Chưa có đủ món với cơ sở dinh dưỡng đã được duyệt để lập thực đơn.', currentCatalogVersion);
  }
  if (!snapshotPlanner && (catalog?.status === 'pending' || !foodSource)) {
    return unavailable('FOOD_SOURCE_UNAVAILABLE', PENDING_DATASET_MESSAGE, currentCatalogVersion);
  }
  const allergies = Array.isArray(profile.allergies) ? profile.allergies : [];
  const scheduledDate = input?.scheduledDate;
  if (scheduledDate !== undefined && !validDateKey(scheduledDate)) {
    return unavailable('INVALID_MEAL_PLAN_REQUEST', 'Ngày thực đơn phải theo định dạng YYYY-MM-DD.', currentCatalogVersion);
  }

  let request;
  try {
    const allowedFields = ['contractVersion', 'preferences', 'dietaryVariety', 'includeSnack', 'budgetVnd', 'scheduledDate', 'recentMealSignatures', 'recentDaySignatures', 'fixedMeals', 'excludedMealSignatures', 'specialDiets', 'avoidedIngredients'];
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowedFields.includes(key))) {
      return unavailable('INVALID_MEAL_PLAN_REQUEST', 'Kế hoạch chỉ nhận sở thích, ngân sách theo ngày và phiên bản yêu cầu; dị ứng/giới hạn lấy từ hồ sơ tài khoản.', currentCatalogVersion);
    }
    request = validateMealPlanRequest({
      contractVersion: input.contractVersion,
      preferences: input.preferences,
      dietaryVariety: input.dietaryVariety,
      includeSnack: input.includeSnack,
      budgetVnd: input.budgetVnd,
      recentMealSignatures: uniqueRecentFoodSignatures(Array.isArray(input.recentMealSignatures) ? input.recentMealSignatures : []),
      recentDaySignatures: input.recentDaySignatures,
      fixedMeals: input.fixedMeals,
      excludedMealSignatures: uniqueRecentFoodSignatures(Array.isArray(input.excludedMealSignatures) ? input.excludedMealSignatures : []),
      specialDiets: input.specialDiets,
      avoidedIngredients: input.avoidedIngredients,
      allergies,
      hardLimits: profile.mode === 'patient' ? profile.hard_limits : {},
    });
  } catch (error) {
    if (error?.code === 'INVALID_MEAL_PLAN_REQUEST') return unavailable(error.code, error.message, currentCatalogVersion);
    throw error;
  }

  const mealEnergyDistribution = snapshotPlanner?.foods?.some(food => isEstimatedBasis(food.nutrition?.basis)) === true;

  if (snapshotPlanner) {
    const availableIds = new Set(snapshotPlanner.foods.map(food => food.id));
    request.recentMealSignatures = request.recentMealSignatures.filter(signature => signature.foodIds.every(id => availableIds.has(id)));
    request.recentDaySignatures = request.recentDaySignatures.filter(day => day.meals.every(signature => signature.foodIds.every(id => availableIds.has(id))));
    request.excludedMealSignatures = request.excludedMealSignatures.filter(signature => signature.foodIds.every(id => availableIds.has(id)));
    const requestedFixedMeals = request.fixedMeals;
    const retainedMealsAvailable = requestedFixedMeals.every(meal => meal.portions.every(portion => availableIds.has(portion.foodId)));
    if (!retainedMealsAvailable) request.fixedMeals = [];
    const result = await generatePlanWithRetainedMeals({
      foods: snapshotPlanner.foods,
      catalog: snapshotPlanner.catalog,
      request,
    }, { mealEnergyDistribution });
    if (!retainedMealsAvailable && requestedFixedMeals.length && result.status === 'feasible') result.metadata.replacementMode = 'full-day-fallback';
    if (result.status === 'feasible' && typeof snapshotPlanner.enrichMeal === 'function') {
      result.plan = result.plan.map(meal => snapshotPlanner.enrichMeal(meal));
    }
    result.constraintsApplied.profileUpdatedAt = profile.updated_at || null;
    result.metadata.catalogVersion = currentCatalogVersion;
    result.metadata.profileUpdatedAt = profile.updated_at || null;
    result.metadata.environmentScope = 'development-and-test-only';
    result.metadata.allergenEvidenceMode = 'synthetic-demo';
    if (scheduledDate) result.metadata.scheduledDate = scheduledDate;
    const usesEstimatedMass = snapshotPlanner.foods.some(food => isEstimatedBasis(food.nutrition?.basis));
    if (usesEstimatedMass) {
      result.metadata.nutritionMassBasis = 'low-confidence-demo-estimate';
      result.warnings = [
        ...(result.warnings || []),
        { code: 'MASS_BASIS_DEMO_ESTIMATE', message: 'Khẩu phần được tính từ khối lượng thành phẩm ước tính trong công thức demo; lượng nước và quy đổi thể tích chưa được đo hoặc xác minh chuyên môn.' },
      ];
    }
    if (Array.isArray(input.excludedMealSignatures) && input.excludedMealSignatures.length) {
      result.metadata.excludedMealSignatures = input.excludedMealSignatures;
    }
    if (allergies.length) {
      result.warnings = [
        ...(result.warnings || []),
        { code: 'ALLERGEN_EVIDENCE_SYNTHETIC', message: 'Đã lọc theo fixture dị ứng tổng hợp cho đồ án; kết quả không xác nhận an toàn khi ăn.' },
      ];
    }
    result.limitations = [
      ...(result.limitations || []),
      'Thực đơn prototype được tối ưu trực tiếp từ các bản ghi đủ 6 dưỡng chất cốt lõi trong snapshot cục bộ (chỉ bật trong môi trường phát triển/kiểm thử).',
      'Khối lượng thành phẩm dùng làm mẫu số là ước tính demo từ bản nháp công thức, nước nấu và quy đổi thể tích; sai khác với khối lượng món thực tế có thể xảy ra.',
      'Lọc dị ứng dùng fixture tổng hợp để minh họa luồng phần mềm; không dựa trên nhãn, hồ sơ nhà sản xuất, xét nghiệm hoặc thẩm định y tế, và không xác nhận an toàn khi ăn.',
      'Hướng dẫn nấu là bản nháp; giá nhóm chỉ dùng cho ngân sách minh họa trong môi trường phát triển/kiểm thử, không phải báo giá cửa hàng.',
    ];
    return result;
  }

  const candidateFoods = [...(foods || [])].filter(food => typeof food?.id === 'string').sort((left, right) => left.id.localeCompare(right.id));
  if (!candidateFoods.length) return unavailable('NUTRIENT_DATA_UNAVAILABLE', 'Catalog chưa có thực phẩm để tạo kế hoạch.', currentCatalogVersion);

  const sourcedFoods = [];
  for (const candidateFood of candidateFoods) {
    const query = foodSearchTerm(candidateFood);
    const recordId = candidateFood.source?.recordId || candidateFood.provenance?.groups?.nutrition?.sourceRecordId;
    let search;
    let verifiedRecordId = recordId;
    if (!verifiedRecordId) {
      if (!query) return unavailable('FOOD_MATCH_UNVERIFIED', 'Thực phẩm chưa được ánh xạ tới một bản ghi nguồn duy nhất.', currentCatalogVersion);
      try { search = await foodSource.search(query, { page: 1 }); }
      catch { return unavailable('FOOD_SOURCE_UNAVAILABLE', PENDING_DATASET_MESSAGE, currentCatalogVersion); }
      const searchItems = Array.isArray(search?.items) ? search.items : [];
      const exact = searchItems.filter(item => item && typeof item === 'object' && normalizeMatch(item.name) === normalizeMatch(query));
      if (exact.length !== 1) return unavailable('FOOD_MATCH_UNVERIFIED', 'Không tìm thấy một bản ghi duy nhất khớp với thực phẩm trong catalog.', currentCatalogVersion);
      verifiedRecordId = exact[0].recordId || exact[0].source?.recordId || parseFoodId(exact[0].id)?.recordId;
    }
    if (typeof verifiedRecordId !== 'string' || !verifiedRecordId.trim()) return unavailable('FOOD_MATCH_UNVERIFIED', 'Bản ghi nguồn không có mã tra cứu hợp lệ.', currentCatalogVersion);
    let detail;
    try { detail = await foodSource.getFood(verifiedRecordId); }
    catch { return unavailable('FOOD_SOURCE_UNAVAILABLE', PENDING_DATASET_MESSAGE, currentCatalogVersion); }
    if (!detail || detail.catalogVersion !== currentCatalogVersion || detail.source?.recordId !== verifiedRecordId) return unavailable('FOOD_SOURCE_UNAVAILABLE', 'Chi tiết thực phẩm không khớp với mã nguồn đã kiểm tra.', currentCatalogVersion);
    const food = toPlannerFood(candidateFood, detail);
    if (!food) return unavailable('NUTRIENT_DATA_UNAVAILABLE', 'Bản ghi nguồn chưa có bảng dưỡng chất hợp lệ.', currentCatalogVersion);
    sourcedFoods.push(food);
  }

  const sourceIds = new Set(sourcedFoods.map(food => food.source.id));
  if (sourceIds.size !== 1) return unavailable('FOOD_SOURCE_UNAVAILABLE', 'Các thành phần không thuộc cùng một nguồn dữ liệu.', currentCatalogVersion);
  const sourceId = [...sourceIds][0];
  const registeredSource = (catalog?.sources || []).find(source => source.id === sourceId);
  if (!registeredSource || registeredSource.kind === 'external' && registeredSource.rights?.redistributionStatus !== 'permitted') {
    return unavailable('FOOD_SOURCE_UNAVAILABLE', PENDING_DATASET_MESSAGE, currentCatalogVersion);
  }

  const liveCatalog = { ...catalog, status: 'licensed' };
  const availableIds = new Set(sourcedFoods.map(food => food.id));
  request.recentMealSignatures = request.recentMealSignatures.filter(signature => signature.foodIds.every(id => availableIds.has(id)));
  request.recentDaySignatures = request.recentDaySignatures.filter(day => day.meals.every(signature => signature.foodIds.every(id => availableIds.has(id))));
  request.excludedMealSignatures = request.excludedMealSignatures.filter(signature => signature.foodIds.every(id => availableIds.has(id)));
  const requestedFixedMeals = request.fixedMeals;
  const retainedMealsAvailable = requestedFixedMeals.every(meal => meal.portions.every(portion => availableIds.has(portion.foodId)));
  if (!retainedMealsAvailable) request.fixedMeals = [];
  const result = await generatePlanWithRetainedMeals({ foods: sourcedFoods, catalog: liveCatalog, request });
  if (!retainedMealsAvailable && requestedFixedMeals.length && result.status === 'feasible') result.metadata.replacementMode = 'full-day-fallback';
  result.constraintsApplied.profileUpdatedAt = profile.updated_at || null;
  result.metadata.catalogVersion = currentCatalogVersion;
  result.metadata.profileUpdatedAt = profile.updated_at || null;
  if (scheduledDate) result.metadata.scheduledDate = scheduledDate;
  if (Array.isArray(input.excludedMealSignatures) && input.excludedMealSignatures.length) {
    result.metadata.excludedMealSignatures = input.excludedMealSignatures;
  }
  result.limitations = [...(result.limitations || []), 'Nguồn dữ liệu không xác nhận nhiễm chéo dị ứng; không dùng kế hoạch này để điều trị bệnh.', 'Tổ hợp thực phẩm và khẩu phần do optimizer chọn chưa được chuyên gia dinh dưỡng thẩm định.'];
  return result;
}

function validDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

module.exports = { createSourcedMealPlan, foodSearchTerm, normalizeMatch, toPlannerFood, unavailable };
