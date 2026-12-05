'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  calculateIdealBodyWeightKg,
  calculateEstimatedTdee,
  classifyNormalHospitalDietCode,
  resolveWeightBasis,
  calculateHospitalDietReference,
  formatNutrientRange,
} = require('../../shared/domain/hospital-diet-scaling.cjs');

const BT02_RECORD = {
  code: 'BT02-X',
  name: 'Chế độ ăn thông thường (Năng lượng: 2200- 2400 (Kcal))',
  ageGroup: 'adult',
  guidelines: {
    energyKcal: { min: 2200, max: 2400, unit: 'kcal' },
    macros: {
      protein: { min: 66, max: 84, unit: 'g/day' },
      carbohydrate: { min: 350, max: 440, unit: 'g/day' },
      fat: { min: 40, max: 65, unit: 'g/day' },
    },
    fiberG: { min: 15, max: 25, unit: 'g' },
    sodiumMg: { min: null, max: 2400, unit: 'mg', comparator: '<=' },
    fluidMl: { min: 2000, max: 2500, unit: 'ml' },
    weightBasisNote: null,
  },
};

const DD01_RECORD = {
  code: 'DD01-X',
  name: 'Đái đường đơn thuần',
  ageGroup: 'adult',
  guidelines: {
    energyKcal: { min: 1500, max: 1700, unit: 'kcal' },
    macros: {
      protein: { min: 56, max: 85, unit: 'g/day' },
      carbohydrate: { min: 206, max: 276, unit: 'g/day' },
      fat: { min: 33, max: 47, unit: 'g/day' },
    },
    sodiumMg: { min: null, max: 2000, unit: 'mg', comparator: '<=' },
    kaliMg: { min: null, max: 2000, unit: 'mg', comparator: '<' },
    weightBasisNote: 'cân nặng lý tưởng',
  },
};

const DRY_WEIGHT_RECORD = {
  code: 'TN10-X',
  name: 'Suy thận mạn có lọc máu',
  ageGroup: 'adult',
  guidelines: {
    energyKcal: { min: 1800, max: 2000, unit: 'kcal' },
    macros: {
      protein: { min: 60, max: 72, unit: 'g/day' },
      carbohydrate: { min: 250, max: 280, unit: 'g/day' },
      fat: { min: 40, max: 55, unit: 'g/day' },
    },
    sodiumMg: { min: null, max: 2000, unit: 'mg', comparator: '<=' },
    weightBasisNote: 'cân nặng khô',
  },
};

const PEDIATRIC_RECORD = {
  code: 'BT-X',
  name: 'Chế độ ăn thông thường',
  ageGroup: 'pediatric',
  guidelines: {
    energyKcal: { min: 620, max: 620, unit: 'kcal' },
    macros: {
      protein: { min: 21, max: 21, unit: 'g/day' },
      carbohydrate: { min: 44, max: 53, unit: 'g/day' },
      fat: { min: 36, max: 40, unit: 'g/day' },
    },
    weightBasisNote: null,
  },
};

test('calculates ideal body weight with Broca-modified formula and rejects invalid heights', () => {
  assert.equal(calculateIdealBodyWeightKg(170), 63);
  assert.equal(calculateIdealBodyWeightKg(165), 58.5);
  assert.equal(calculateIdealBodyWeightKg(90), null);
  assert.equal(calculateIdealBodyWeightKg(''), null);
});

test('calculates Mifflin-St Jeor TDEE and classifies BT01-X vs BT02-X at 2050 kcal threshold', () => {
  const highProfile = { gender: 'male', age: 30, heightCm: 170, weightKg: 65, activityLevel: 'moderate' };
  const highTdee = calculateEstimatedTdee(highProfile);
  assert.equal(highTdee.bmrKcal, 1568);
  assert.equal(highTdee.tdeeKcal, 2273);
  assert.equal(classifyNormalHospitalDietCode(highProfile).code, 'BT02-X');

  const lowProfile = { gender: 'female', age: 28, heightCm: 158, weightKg: 50, activityLevel: 'low' };
  const lowTdee = calculateEstimatedTdee(lowProfile);
  assert.equal(lowTdee.tdeeKcal, 1424);
  assert.equal(classifyNormalHospitalDietCode(lowProfile).code, 'BT01-X');

  const incomplete = classifyNormalHospitalDietCode({ gender: 'unspecified' });
  assert.equal(incomplete.code, 'BT01-X');
  assert.equal(incomplete.tdeeKcal, null);
});

test('scales dynamic macros by actual weight for normal-BMI BT02-X while keeping fixed caps unchanged', () => {
  const result = calculateHospitalDietReference(BT02_RECORD, {
    gender: 'male',
    age: 30,
    heightCm: 170,
    weightKg: 65,
    activityLevel: 'moderate',
  });

  assert.equal(result.weightBasis.canScale, true);
  assert.equal(result.weightBasis.basisType, 'actual-weight');
  assert.equal(result.weightBasis.weightKg, 65);
  assert.equal(result.tdeeClassification.code, 'BT02-X');

  const energy = result.dynamicNutrients.find(item => item.key === 'energyKcal');
  const protein = result.dynamicNutrients.find(item => item.key === 'protein');
  const sodium = result.fixedNutrients.find(item => item.key === 'sodiumMg');
  const fiber = result.fixedNutrients.find(item => item.key === 'fiberG');

  assert.equal(energy.min, 2720);
  assert.equal(energy.max, 2970);
  assert.equal(protein.min, 82);
  assert.equal(protein.max, 104);
  assert.equal(sodium.max, 2400);
  assert.equal(sodium.scaled, false);
  assert.equal(fiber.min, 15);
  assert.equal(fiber.max, 25);
  assert.equal(formatNutrientRange(sodium), '≤ 2400 mg');
});

test('uses ideal body weight for CNLT diets and overweight normal diets so obesity does not inflate calories', () => {
  const obeseProfile = { gender: 'male', age: 45, heightCm: 165, weightKg: 95, activityLevel: 'moderate' };
  const ddBasis = resolveWeightBasis(DD01_RECORD, obeseProfile);
  assert.equal(ddBasis.canScale, true);
  assert.equal(ddBasis.basisType, 'ideal-weight');
  assert.equal(ddBasis.weightKg, 58.5);

  const btBasis = resolveWeightBasis(BT02_RECORD, obeseProfile);
  assert.equal(btBasis.canScale, true);
  assert.equal(btBasis.basisType, 'ideal-weight-overweight');
  assert.equal(btBasis.weightKg, 58.5);
});

test('does not auto-scale dry-weight dialysis diets or pediatric diets', () => {
  const dryResult = calculateHospitalDietReference(DRY_WEIGHT_RECORD, { heightCm: 170, weightKg: 75 });
  assert.equal(dryResult.weightBasis.canScale, false);
  assert.equal(dryResult.weightBasis.basisType, 'dry-weight');
  assert.equal(dryResult.dynamicNutrients[0].min, 1800);
  assert.equal(dryResult.dynamicNutrients[0].max, 2000);

  const pedResult = calculateHospitalDietReference(PEDIATRIC_RECORD, { heightCm: 120, weightKg: 25 });
  assert.equal(pedResult.weightBasis.canScale, false);
  assert.equal(pedResult.weightBasis.basisType, 'pediatric');
  assert.equal(pedResult.dynamicNutrients[0].min, 620);
});

test('scales and validates all 104 real records in database/data/hospital-diets/hospital_diets.json without anomalies', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const catalogPath = path.join(__dirname, '..', '..', 'database', 'data', 'hospital-diets', 'hospital_diets.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));

  assert.equal(catalog.records.length, 104);

  const normalProfile = { gender: 'male', age: 30, heightCm: 170, weightKg: 65, activityLevel: 'moderate' };
  const obeseProfile = { gender: 'male', age: 45, heightCm: 165, weightKg: 95, activityLevel: 'moderate' };

  let scaledAdultCount = 0;
  let dryWeightCount = 0;
  let pediatricCount = 0;

  for (const record of catalog.records) {
    const result = calculateHospitalDietReference(record, normalProfile);
    assert.ok(result, `Expected reference result for ${record.code}`);
    assert.ok(result.dynamicNutrients.length > 0, `Expected dynamic nutrients for ${record.code}`);

    if (record.ageGroup === 'pediatric') {
      pediatricCount += 1;
      assert.equal(result.weightBasis.canScale, false);
    } else if (record.guidelines?.weightBasisNote === 'cân nặng khô') {
      dryWeightCount += 1;
      assert.equal(result.weightBasis.canScale, false);
    } else {
      scaledAdultCount += 1;
      assert.equal(result.weightBasis.canScale, true);
    }

    for (const nutrient of [...result.dynamicNutrients, ...result.fixedNutrients]) {
      if (nutrient.min !== null) assert.ok(Number.isFinite(nutrient.min), `Invalid min for ${record.code}.${nutrient.key}`);
      if (nutrient.max !== null) assert.ok(Number.isFinite(nutrient.max), `Invalid max for ${record.code}.${nutrient.key}`);
      if (nutrient.min !== null && nutrient.max !== null) {
        assert.ok(nutrient.min <= nutrient.max, `min > max for ${record.code}.${nutrient.key}`);
      }
      assert.ok(formatNutrientRange(nutrient).length > 0);
    }

    for (const fixed of result.fixedNutrients) {
      assert.equal(fixed.scaled, false, `Fixed nutrient ${fixed.key} must never scale for ${record.code}`);
    }

    // Verify obese profile does not use 95 kg on CNLT or general adult diets
    if (record.ageGroup !== 'pediatric' && record.guidelines?.weightBasisNote !== 'cân nặng khô' && record.guidelines?.weightBasisNote !== 'cân nặng hiện tại') {
      const obeseResult = calculateHospitalDietReference(record, obeseProfile);
      assert.equal(obeseResult.weightBasis.weightKg, 58.5, `Expected IBW 58.5 kg for obese profile on ${record.code}`);
    }
  }

  assert.equal(scaledAdultCount, 63);
  assert.equal(dryWeightCount, 4);
  assert.equal(pediatricCount, 37);
});
