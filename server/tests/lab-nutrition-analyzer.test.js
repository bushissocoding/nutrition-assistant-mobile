const assert = require('node:assert/strict');
const test = require('node:test');
const { createLabNutritionAnalyzer, normalizeAnalysisResponse } = require('../src/services/lab-nutrition-analyzer');

test('normalizes AI nutrition proposals, computes before/after diff, and drops invalid or unchanged entries', () => {
  const raw = JSON.stringify({
    summary: 'Glucose máu tăng nhẹ, gợi ý kiểm soát tinh bột và tăng chất xơ.',
    changes: [
      {
        nutrient: 'carbohydrateG',
        after: { min: 140, max: 210 },
        reason: 'Glucose máu 7.5 mmol/L cao hơn ngưỡng tham chiếu.',
        relatedMarkers: ['Glucose'],
      },
      {
        nutrient: 'sodiumMg',
        after: { max: 2000 },
        reason: 'Giữ nguyên mức natri hiện tại.',
        relatedMarkers: ['Natri'],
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
  assert.deepEqual(result.proposedHardLimits, {
    sodiumMg: { max: 2000 },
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
