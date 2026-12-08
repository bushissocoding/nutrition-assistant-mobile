const assert = require('node:assert/strict');
const test = require('node:test');
const { createLabNutritionAnalyzer, normalizeAnalysisResponse } = require('../src/services/lab-nutrition-analyzer');

test('normalizes AI nutrition proposals from default baseline and drops invalid entries', () => {
  const raw = JSON.stringify({
    summary: 'Glucose máu tăng nhẹ, gợi ý kiểm soát tinh bột và giữ natri ở mức phù hợp.',
    changes: [
      {
        nutrient: 'carbohydrateG',
        after: { min: 140, max: 210 },
        reason: 'Glucose máu 7.5 mmol/L cao hơn ngưỡng tham chiếu.',
        relatedMarkers: ['Glucose'],
      },
      {
        nutrient: 'unknownNutrient',
        after: { max: 50 },
        reason: 'Không hợp lệ',
      },
      {
        nutrient: 'proteinG',
        after: { min: 200, max: 100 },
        reason: 'Khoảng ngược min > max phải bị loại',
      },
    ],
  });

  const result = normalizeAnalysisResponse(raw, {
    hardLimits: { sodiumMg: { max: 2000 } },
  });

  assert.equal(result.applied, false);
  assert.equal(result.changes.length, 1);
  assert.equal(result.changes[0].nutrient, 'carbohydrateG');
  assert.equal(result.changes[0].before, null);
  assert.deepEqual(result.changes[0].after, { min: 140, max: 210 });
  // Stale sodiumMg from previous lab is NOT carried over or shown as a removal card
  assert.deepEqual(result.proposedHardLimits, {
    carbohydrateG: { min: 140, max: 210 },
  });
  assert.match(result.disclaimer, /tham khảo/i);
});

test('calls configured Gemini provider without PII and returns unapplied nutrition change proposals', async () => {
  let capturedUrl = '';
  let capturedBody = null;
  const analyzer = createLabNutritionAnalyzer({
    config: { provider: 'gemini', apiKey: 'test-key', model: 'gemini-2.5-flash' },
    fetchImpl: async (url, options) => {
      capturedUrl = url;
      capturedBody = JSON.parse(options.body);
      return {
        ok: true,
        async json() {
          return {
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    summary: 'Cholesterol toàn phần tăng, gợi ý giảm chất béo và tăng chất xơ.',
                    changes: [
                      { nutrient: 'fatG', after: { max: 45 }, reason: 'Cholesterol 6.4 mmol/L cao.', relatedMarkers: ['Cholesterol'] },
                      { nutrient: 'fiberG', after: { min: 28 }, reason: 'Tăng chất xơ hỗ trợ kiểm soát lipid.', relatedMarkers: ['Cholesterol'] },
                    ],
                  }),
                }],
              },
            }],
          };
        },
      };
    },
  });

  assert.equal(analyzer.configured, true);
  const analysis = await analyzer.analyze({
    results: [{ name: 'Cholesterol', value: '6.4', unit: 'mmol/L', referenceRange: '< 5.2' }],
    profile: { username: 'secret_name', age: 40, heightCm: 170, weightKg: 70, hardLimits: {} },
  });

  assert.match(capturedUrl, /generativelanguage\.googleapis\.com/);
  const userText = capturedBody.contents[0].parts[0].text;
  assert.equal(userText.includes('secret_name'), false);
  assert.equal(analysis.applied, false);
  assert.equal(analysis.changes.length, 2);
  assert.deepEqual(analysis.proposedHardLimits, {
    fatG: { max: 45 },
    fiberG: { min: 28 },
  });
});

test('fails with 503 when AI provider is not configured', async () => {
  const analyzer = createLabNutritionAnalyzer({ config: null });
  assert.equal(analyzer.configured, false);
  await assert.rejects(
    () => analyzer.analyze({ results: [{ name: 'Glucose', value: '6.8', unit: 'mmol/L', referenceRange: '' }] }),
    error => error.status === 503 && error.code === 'LAB_NUTRITION_ANALYSIS_UNAVAILABLE',
  );
});

test('keeps confirmed limits unchanged without calling AI when no new lab or profile evidence exists', async () => {
  let fetchCalls = 0;
  const analyzer = createLabNutritionAnalyzer({
    config: { provider: 'gemini', apiKey: 'test-key', model: 'gemini-2.5-flash' },
    fetchImpl: async () => {
      fetchCalls += 1;
      return {
        ok: true,
        async json() {
          return {
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    summary: 'Glucose cao, giảm tinh bột từ 120g xuống 110g.',
                    changes: [{ nutrient: 'carbohydrateG', after: { max: 110 }, reason: 'Glucose 140 mg/dL cao, cần giảm tinh bột.', relatedMarkers: ['Glucose'] }],
                  }),
                }],
              },
            }],
          };
        },
      };
    },
  });

  const results = [{ name: 'Glucose', value: '140', unit: 'mg/dL', referenceRange: '70–100' }];
  const initialProfile = { age: 35, heightCm: 170, weightKg: 70, hardLimits: { carbohydrateG: { max: 120 } } };

  // Pass 1: 120g -> 110g
  const first = await analyzer.analyze({ results, profile: initialProfile });
  assert.equal(fetchCalls, 1);
  assert.equal(first.changes.length, 1);
  assert.deepEqual(first.changes[0].after, { max: 110 });
  assert.ok(first.evidenceFingerprint);

  // User confirms 110g; Pass 2 with same lab & profile keeps 110g and does not call AI
  const confirmedProfile = { ...initialProfile, hardLimits: { carbohydrateG: { max: 110 } } };
  const second = await analyzer.analyze({
    results,
    profile: confirmedProfile,
    lastConfirmedFingerprint: first.evidenceFingerprint,
  });
  assert.equal(fetchCalls, 1);
  assert.equal(second.hasNewEvidence, false);
  assert.deepEqual(second.changes, []);
  assert.deepEqual(second.proposedHardLimits, { carbohydrateG: { max: 110 } });

  // Pass 3 with NEW lab value calls AI again
  const newResults = [{ name: 'Glucose', value: '190', unit: 'mg/dL', referenceRange: '70–100' }];
  const third = await analyzer.analyze({
    results: newResults,
    profile: confirmedProfile,
    lastConfirmedFingerprint: first.evidenceFingerprint,
  });
  assert.equal(fetchCalls, 2);
  assert.equal(third.hasNewEvidence, true);
});

test('evaluates a new blood test fresh from QĐ 2879 defaults without emitting removal cards for old hardLimits', () => {
  const raw = JSON.stringify({
    summary: 'Chỉ cần điều chỉnh tinh bột và chất xơ theo phiếu xét nghiệm mới.',
    changes: [
      { nutrient: 'carbohydrateG', after: { min: 536, max: 550 }, reason: 'Glucose cao nhẹ.', relatedMarkers: ['Glucose'] },
      { nutrient: 'fiberG', after: { min: 25, max: 35 }, reason: 'Tăng chất xơ hỗ trợ đường huyết.', relatedMarkers: ['Glucose'] },
    ],
  });
  const result = normalizeAnalysisResponse(
    raw,
    { hardLimits: { energyKcal: { min: 3090, max: 3150 }, sodiumMg: { max: 1500 } } },
    { dietBaseline: { ranges: { energyKcal: { min: 3090, max: 3260 }, carbohydrateG: { min: 536, max: 576 } } } },
  );
  assert.deepEqual(result.proposedHardLimits, {
    carbohydrateG: { min: 536, max: 550 },
    fiberG: { min: 25, max: 35 },
  });
  assert.equal(result.changes.length, 2);
  assert.deepEqual(result.changes[0].before, { min: 536, max: 576 });
  assert.deepEqual(result.changes[0].after, { min: 536, max: 550 });
  assert.equal(result.changes[1].before, null);
  assert.deepEqual(result.changes[1].after, { min: 25, max: 35 });
  assert.equal(result.changes.some(item => item.after === null), false);
});

test('clamps AI proposals within QĐ 2879 dietBaseline.ranges and drops no-op proposals matching reference bounds', () => {
  const raw = JSON.stringify({
    summary: 'Thu hẹp năng lượng trong khoảng tham khảo và bỏ qua mức natri trùng ngưỡng cố định.',
    changes: [
      {
        nutrient: 'energyKcal',
        after: { min: 3090, max: 3100 },
        reason: 'Glucose tăng nhẹ, thu hẹp mức năng lượng về cận dưới của định mức tham khảo.',
        relatedMarkers: ['Glucose'],
      },
      {
        nutrient: 'carbohydrateG',
        after: { min: 250, max: 300 },
        reason: 'Giảm tinh bột nhưng AI lỡ vượt ngoài khoảng tham khảo 536-576.',
        relatedMarkers: ['Glucose'],
      },
      {
        nutrient: 'sodiumMg',
        after: { max: 2000 },
        reason: 'Giữ natri <= 2000 mg (trùng với chỉ số cố định < 2000 mg).',
        relatedMarkers: ['Creatinine'],
      },
      {
        nutrient: 'fatG',
        after: { min: 69, max: 91 },
        reason: 'Trùng hoàn toàn với khoảng tham khảo 69-91 g.',
        relatedMarkers: ['Cholesterol'],
      },
    ],
  });

  const dietBaseline = {
    conditionLabel: 'Bệnh thận',
    hospitalDietCode: 'TH01-X',
    ranges: {
      energyKcal: { min: 3090, max: 3260 },
      carbohydrateG: { min: 536, max: 576 },
      fatG: { min: 69, max: 91 },
      sodiumMg: { max: 2000 },
    },
  };

  const result = normalizeAnalysisResponse(raw, { hardLimits: {} }, { dietBaseline });
  assert.equal(result.changes.length, 2);

  const energy = result.changes.find(item => item.nutrient === 'energyKcal');
  assert.deepEqual(energy.after, { min: 3090, max: 3100 });

  const carb = result.changes.find(item => item.nutrient === 'carbohydrateG');
  assert.deepEqual(carb.after, { min: 536, max: 536 });

  // sodiumMg (<= 2000 vs < 2000) and fatG (69-91 vs 69-91) must be dropped as redundant
  assert.equal(result.changes.find(item => item.nutrient === 'sodiumMg'), undefined);
  assert.equal(result.changes.find(item => item.nutrient === 'fatG'), undefined);
});

test('retries transient 503/429 upstream errors, sets thinkingBudget 0 on gemini-2.5, and surfaces rate-limit message when exhausted', async () => {
  let attempts = 0;
  let capturedPayload = null;
  const analyzer = createLabNutritionAnalyzer({
    config: { provider: 'gemini', apiKey: 'test-key', model: 'gemini-2.5-flash' },
    retryDelayMs: 0,
    fetchImpl: async (_url, options) => {
      attempts += 1;
      capturedPayload = JSON.parse(options.body);
      if (attempts < 3) {
        return { ok: false, status: attempts === 1 ? 503 : 429 };
      }
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            candidates: [{
              content: {
                parts: [{
                  text: 'Kết quả phân tích:\n{"summary":"OK","changes":[{"nutrient":"fatG","after":{"max":45},"reason":"Cholesterol cao.","relatedMarkers":["Cholesterol"]}]}',
                }],
              },
            }],
          };
        },
      };
    },
  });

  const analysis = await analyzer.analyze({
    results: [{ name: 'Cholesterol', value: '250', unit: 'mg/dL', referenceRange: '<200' }],
    profile: { hardLimits: {} },
  });
  assert.equal(attempts, 3);
  assert.deepEqual(capturedPayload.generationConfig.thinkingConfig, { thinkingBudget: 0 });
  assert.equal(analysis.changes.length, 1);
  assert.deepEqual(analysis.changes[0].after, { max: 45 });

  // Persistent 429 surfaces clear rate-limit error code
  const rateLimitedAnalyzer = createLabNutritionAnalyzer({
    config: { provider: 'gemini', apiKey: 'test-key', model: 'gemini-2.5-flash' },
    retryDelayMs: 0,
    fetchImpl: async () => ({ ok: false, status: 429 }),
  });
  await assert.rejects(
    () => rateLimitedAnalyzer.analyze({ results: [{ name: 'Glucose', value: '140', unit: 'mg/dL', referenceRange: '70-110' }] }),
    error => error.status === 503 && error.code === 'LAB_NUTRITION_ANALYSIS_RATE_LIMITED',
  );
});
