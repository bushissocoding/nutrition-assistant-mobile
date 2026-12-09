'use strict';

const REFERENCE_WEIGHT_KG = 52.5;
const NORMAL_DIET_CODES = Object.freeze(['BT01-X', 'BT02-X']);
const NORMAL_DIET_TDEE_THRESHOLD_KCAL = 2050;
const ACTIVITY_MULTIPLIERS = Object.freeze({
  low: 1.2,
  moderate: 1.45,
  high: 1.7,
});
const SCALE_FACTOR_BOUNDS = Object.freeze({
  min: 0.65,
  max: 1.8,
});

function toPositiveNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

function isAdultNormalHospitalDietCode(code) {
  return typeof code === 'string' && NORMAL_DIET_CODES.includes(code);
}

function calculateIdealBodyWeightKg(heightCm) {
  const height = toPositiveNumber(heightCm);
  if (height === null || height < 100 || height > 260) return null;
  const ibw = (height - 100) * 0.9;
  if (!Number.isFinite(ibw) || ibw <= 0) return null;
  return Math.round(ibw * 10) / 10;
}

function calculateEstimatedTdee(profile = {}) {
  const weightKg = toPositiveNumber(profile?.weightKg);
  const heightCm = toPositiveNumber(profile?.heightCm);
  const age = toPositiveNumber(profile?.age);
  if (weightKg === null || heightCm === null || age === null || age > 120) return null;

  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  let genderOffset = -78;
  if (profile?.gender === 'male') genderOffset = 5;
  else if (profile?.gender === 'female') genderOffset = -161;

  const bmr = base + genderOffset;
  if (!Number.isFinite(bmr) || bmr <= 0) return null;

  const multiplier = ACTIVITY_MULTIPLIERS[profile?.activityLevel] || ACTIVITY_MULTIPLIERS.moderate;
  return {
    bmrKcal: Math.round(bmr),
    tdeeKcal: Math.round(bmr * multiplier),
    multiplier,
  };
}

function classifyNormalHospitalDietCode(profile = {}) {
  const tdee = calculateEstimatedTdee(profile);
  if (!tdee) {
    return {
      code: 'BT01-X',
      tdeeKcal: null,
      bmrKcal: null,
      thresholdKcal: NORMAL_DIET_TDEE_THRESHOLD_KCAL,
      tierLabel: 'Mức năng lượng chuẩn (mặc định khi chưa đủ chỉ số nhân trắc)',
    };
  }
  const isHighTier = tdee.tdeeKcal >= NORMAL_DIET_TDEE_THRESHOLD_KCAL;
  return {
    code: isHighTier ? 'BT02-X' : 'BT01-X',
    tdeeKcal: tdee.tdeeKcal,
    bmrKcal: tdee.bmrKcal,
    thresholdKcal: NORMAL_DIET_TDEE_THRESHOLD_KCAL,
    tierLabel: isHighTier
      ? 'Mức năng lượng cao (TDEE ước tính ≥ 2.050 kcal/ngày)'
      : 'Mức năng lượng chuẩn (TDEE ước tính < 2.050 kcal/ngày)',
  };
}

function buildScalableBasis(basisType, basisLabel, weightKg) {
  const rawFactor = weightKg / REFERENCE_WEIGHT_KG;
  const scaleFactor = Math.min(SCALE_FACTOR_BOUNDS.max, Math.max(SCALE_FACTOR_BOUNDS.min, rawFactor));
  return {
    canScale: true,
    basisType,
    basisLabel,
    weightKg: Math.round(weightKg * 10) / 10,
    referenceWeightKg: REFERENCE_WEIGHT_KG,
    scaleFactor: Math.round(scaleFactor * 1000) / 1000,
    clamped: scaleFactor !== rawFactor,
    reason: null,
  };
}

function resolveWeightBasis(dietRecord, profile = {}) {
  if (!dietRecord || typeof dietRecord !== 'object') {
    return {
      canScale: false,
      basisType: 'reference',
      basisLabel: 'mức tham khảo gốc (50–55 kg)',
      weightKg: null,
      referenceWeightKg: REFERENCE_WEIGHT_KG,
      scaleFactor: 1,
      clamped: false,
      reason: 'Chưa có dữ liệu chế độ ăn tham khảo.',
    };
  }

  if (dietRecord.ageGroup === 'pediatric') {
    return {
      canScale: false,
      basisType: 'pediatric',
      basisLabel: 'mức tham khảo trẻ em',
      weightKg: null,
      referenceWeightKg: REFERENCE_WEIGHT_KG,
      scaleFactor: 1,
      clamped: false,
      reason: 'Chế độ ăn trẻ em theo nhóm tuổi trong QĐ 2879; không tự quy đổi theo công thức người lớn.',
    };
  }

  const weightBasisNote = dietRecord?.guidelines?.weightBasisNote || null;
  if (weightBasisNote === 'cân nặng khô') {
    return {
      canScale: false,
      basisType: 'dry-weight',
      basisLabel: 'cân nặng khô (cần bác sĩ xác định)',
      weightKg: null,
      referenceWeightKg: REFERENCE_WEIGHT_KG,
      scaleFactor: 1,
      clamped: false,
      reason: 'Chế độ lọc máu cần tính theo cân nặng khô do cơ sở y tế xác định; giữ nguyên mức tham khảo 50–55 kg.',
    };
  }

  const actualWeight = toPositiveNumber(profile?.weightKg);
  const heightCm = toPositiveNumber(profile?.heightCm);
  const ibw = calculateIdealBodyWeightKg(heightCm);
  const bmi = actualWeight !== null && heightCm !== null
    ? actualWeight / ((heightCm / 100) ** 2)
    : null;

  if (weightBasisNote === 'cân nặng lý tưởng') {
    if (ibw !== null) return buildScalableBasis('ideal-weight', 'cân nặng lý tưởng', ibw);
    if (actualWeight !== null) return buildScalableBasis('actual-weight', 'cân nặng thực tế (chưa có chiều cao để tính CNLT)', actualWeight);
  } else if (weightBasisNote === 'cân nặng hiện tại') {
    if (actualWeight !== null) return buildScalableBasis('actual-weight', 'cân nặng hiện tại', actualWeight);
    if (ibw !== null) return buildScalableBasis('ideal-weight', 'cân nặng lý tưởng', ibw);
  } else {
    if (bmi !== null && bmi >= 25 && ibw !== null) {
      return buildScalableBasis('ideal-weight-overweight', 'cân nặng lý tưởng (BMI ≥ 25)', ibw);
    }
    if (actualWeight !== null) return buildScalableBasis('actual-weight', 'cân nặng thực tế', actualWeight);
    if (ibw !== null) return buildScalableBasis('ideal-weight', 'cân nặng lý tưởng', ibw);
  }

  return {
    canScale: false,
    basisType: 'reference',
    basisLabel: 'mức tham khảo gốc (50–55 kg)',
    weightKg: null,
    referenceWeightKg: REFERENCE_WEIGHT_KG,
    scaleFactor: 1,
    clamped: false,
    reason: 'Chưa đủ cân nặng hoặc chiều cao để quy đổi; hiển thị mức tham khảo gốc 50–55 kg.',
  };
}

function roundScaledValue(value, step) {
  if (!Number.isFinite(value)) return null;
  if (step > 1) return Math.round(value / step) * step;
  return Math.round(value);
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function buildNutrientEntry(key, label, unit, rawRange, scaleFactor, step, isDynamic) {
  if (!rawRange || typeof rawRange !== 'object') return null;
  const refMin = toFiniteNumber(rawRange.min);
  const refMax = toFiniteNumber(rawRange.max);
  if (refMin === null && refMax === null) return null;

  const appliedFactor = isDynamic ? scaleFactor : 1;
  const min = refMin === null ? null : (isDynamic ? roundScaledValue(refMin * appliedFactor, step) : refMin);
  const max = refMax === null ? null : (isDynamic ? roundScaledValue(refMax * appliedFactor, step) : refMax);

  return {
    key,
    label,
    unit: unit || rawRange.unit || '',
    min,
    max,
    comparator: rawRange.comparator || null,
    referenceMin: refMin,
    referenceMax: refMax,
    scaled: isDynamic && appliedFactor !== 1,
  };
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return '—';
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 10) / 10);
}

function formatNutrientRange(item) {
  if (!item) return '';
  const unit = item.unit ? ` ${item.unit}` : '';
  if (item.min !== null && item.max !== null) {
    if (item.min === item.max) return `${formatNumber(item.min)}${unit}`;
    return `${formatNumber(item.min)}–${formatNumber(item.max)}${unit}`;
  }
  if (item.max !== null) {
    const comparator = item.comparator === '<' ? '<' : '≤';
    return `${comparator} ${formatNumber(item.max)}${unit}`;
  }
  if (item.min !== null) {
    const comparator = item.comparator === '>' ? '>' : '≥';
    return `${comparator} ${formatNumber(item.min)}${unit}`;
  }
  return 'Chưa có dữ liệu';
}

function calculateHospitalDietReference(dietRecord, profile = {}) {
  if (!dietRecord || typeof dietRecord !== 'object') return null;
  const guidelines = dietRecord.guidelines && typeof dietRecord.guidelines === 'object' ? dietRecord.guidelines : {};
  const macros = guidelines.macros && typeof guidelines.macros === 'object' ? guidelines.macros : {};
  const weightBasis = resolveWeightBasis(dietRecord, profile);
  const canScale = weightBasis.canScale;
  const factor = canScale ? weightBasis.scaleFactor : 1;

  const dynamicNutrients = [
    buildNutrientEntry('energyKcal', 'Năng lượng', 'kcal', guidelines.energyKcal, factor, 10, canScale),
    buildNutrientEntry('protein', 'Chất đạm (Protein)', 'g/ngày', macros.protein, factor, 1, canScale),
    buildNutrientEntry('carbohydrate', 'Tinh bột (Glucid)', 'g/ngày', macros.carbohydrate, factor, 1, canScale),
    buildNutrientEntry('fat', 'Chất béo (Lipid)', 'g/ngày', macros.fat, factor, 1, canScale),
  ].filter(Boolean);

  const fixedNutrients = [
    buildNutrientEntry('sodiumMg', 'Natri', 'mg', guidelines.sodiumMg, 1, 1, false),
    buildNutrientEntry('fiberG', 'Chất xơ', 'g', guidelines.fiberG, 1, 1, false),
    buildNutrientEntry('kaliMg', 'Kali', 'mg', guidelines.kaliMg, 1, 1, false),
    buildNutrientEntry('phosphatMg', 'Phosphat', 'mg', guidelines.phosphatMg, 1, 1, false),
    buildNutrientEntry('cholesterolMg', 'Cholesterol', 'mg', guidelines.cholesterolMg, 1, 1, false),
    buildNutrientEntry('fluidMl', 'Nước / Dịch', 'ml', guidelines.fluidMl, 1, 1, false),
  ].filter(Boolean);

  return {
    code: dietRecord.code || null,
    name: dietRecord.name || '',
    ageGroup: dietRecord.ageGroup || 'adult',
    weightBasis,
    tdeeClassification: isAdultNormalHospitalDietCode(dietRecord.code)
      ? classifyNormalHospitalDietCode(profile)
      : null,
    dynamicNutrients,
    fixedNutrients,
  };
}

module.exports = {
  REFERENCE_WEIGHT_KG,
  NORMAL_DIET_CODES,
  NORMAL_DIET_TDEE_THRESHOLD_KCAL,
  ACTIVITY_MULTIPLIERS,
  SCALE_FACTOR_BOUNDS,
  isAdultNormalHospitalDietCode,
  calculateIdealBodyWeightKg,
  calculateEstimatedTdee,
  classifyNormalHospitalDietCode,
  resolveWeightBasis,
  calculateHospitalDietReference,
  formatNutrientRange,
};
