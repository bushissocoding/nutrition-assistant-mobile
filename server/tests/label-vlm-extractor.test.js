const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const {
  DEFAULT_GEMINI_LABEL_MODEL,
  FALLBACK_GEMINI_LABEL_MODEL,
  createLabelVlmExtractor,
  sanitizeExtractedLabel,
} = require('../src/services/label-vlm-extractor');
const { createAccountMealEntryRouter } = require('../src/routes/account-meal-entries');

const FAKE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const FAKE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

async function withServer(router, fn) {
  const app = express();
  app.use((req, _res, next) => {
    req.auth = { user: { id: 'synthetic-user-1' } };
    req.userDatabase = {};
    next();
  });
  app.use('/api/v1/me/meal-entries', router);
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('extracts structured Vietnamese nutrition table and verbatim ingredients via Gemini generateContent', async () => {
  const calls = [];
  const extractor = createLabelVlmExtractor({
    config: { provider: 'gemini', apiKey: 'synthetic-gemini-key', model: 'gemini-2.5-flash' },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              role: 'model',
              parts: [
                { thought: true, text: 'Internal table reasoning skipped.' },
                {
                  text: JSON.stringify({
                    name: 'Bánh gạo lứt rong biển',
                    ingredients: 'Gạo lứt (72%), dầu thực vật, đường mía, rong biển (3%), muối i-ốt.',
                    netWeightG: 180,
                    basisAmountG: 100,
                    nutrients: {
                      energyKcal: 435,
                      proteinG: 7.4,
                      carbohydrateG: 71.2,
                      fatG: 13.5,
                      fiberG: 3.6,
                      sodiumMg: 320,
                    },
                  }),
                },
              ],
            },
          }],
        }),
      };
    },
  });

  assert.equal(await extractor.isConfigured(), true);
  const label = await extractor.extractLabel(FAKE_JPEG);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
  assert.equal(calls[0].url.includes('synthetic-gemini-key'), false);
  assert.equal(calls[0].options.headers['x-goog-api-key'], 'synthetic-gemini-key');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.equal(body.generationConfig.responseSchema.type, 'OBJECT');
  assert.equal(body.contents[0].parts[0].inline_data.mime_type, 'image/jpeg');
  assert.equal(body.contents[0].parts[0].inline_data.data, FAKE_JPEG.toString('base64'));
  assert.deepEqual(label, {
    name: 'Bánh gạo lứt rong biển',
    ingredients: 'Gạo lứt (72%), dầu thực vật, đường mía, rong biển (3%), muối i-ốt.',
    netWeightG: 180,
    basisAmountG: 100,
    nutrients: {
      energyKcal: 435,
      proteinG: 7.4,
      carbohydrateG: 71.2,
      fatG: 13.5,
      fiberG: 3.6,
      sodiumMg: 320,
    },
  });
});

test('extracts structured nutrition label via OpenAI Responses API with store=false and strict schema', async () => {
  const calls = [];
  const extractor = createLabelVlmExtractor({
    config: { provider: 'openai', apiKey: 'synthetic-openai-key', model: 'gpt-4.1-mini' },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        json: async () => ({
          output_text: JSON.stringify({
            name: 'Sữa hạt óc chó ít đường',
            ingredients: 'Nước, dịch chiết hạt óc chó (12%), đậu nành, đường tinh luyện, muối ăn.',
            netWeightG: 180,
            basisAmountG: 100,
            nutrients: {
              energyKcal: 54,
              proteinG: 1.9,
              carbohydrateG: 6.4,
              fatG: 2.3,
              fiberG: null,
              sodiumMg: 45,
            },
          }),
        }),
      };
    },
  });

  const label = await extractor.extractLabel(FAKE_PNG);

  assert.equal(calls[0].url, 'https://api.openai.com/v1/responses');
  assert.equal(calls[0].options.headers.authorization, 'Bearer synthetic-openai-key');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.store, false);
  assert.equal(body.text.format.type, 'json_schema');
  assert.equal(body.text.format.strict, true);
  assert.equal(body.input[0].content[0].type, 'input_image');
  assert.equal(body.input[0].content[0].image_url, `data:image/png;base64,${FAKE_PNG.toString('base64')}`);
  assert.equal(label.name, 'Sữa hạt óc chó ít đường');
  assert.equal(label.nutrients.energyKcal, 54);
  assert.equal(label.nutrients.fiberG, null);
});

test('sanitizes implausible nutrient bounds and generic headers and hides upstream secrets on error', async () => {
  const sanitized = sanitizeExtractedLabel({
    name: 'Thông tin dinh dưỡng',
    ingredients: 'Thành phần: Bột mì, đường, muối.',
    netWeightG: 99999,
    basisAmountG: 100,
    nutrients: {
      energyKcal: 350,
      proteinG: 250,
      carbohydrateG: 60,
      fatG: -2,
      fiberG: 4.5,
      sodiumMg: 410,
    },
  });
  assert.deepEqual(sanitized, {
    name: '',
    ingredients: 'Bột mì, đường, muối.',
    netWeightG: null,
    basisAmountG: 100,
    nutrients: {
      energyKcal: 350,
      proteinG: null,
      carbohydrateG: 60,
      fatG: null,
      fiberG: 4.5,
      sodiumMg: 410,
    },
  });

  const failing = createLabelVlmExtractor({
    config: { provider: 'gemini', apiKey: 'synthetic-secret-do-not-leak', model: 'gemini-2.5-flash' },
    fetchImpl: async () => ({
      ok: false,
      status: 429,
      json: async () => ({ error: { message: 'synthetic-secret-do-not-leak' } }),
    }),
  });
  await assert.rejects(
    () => failing.extractLabel(FAKE_JPEG),
    error => error.status === 502
      && error.code === 'LABEL_VLM_UNAVAILABLE'
      && !error.message.includes('synthetic-secret-do-not-leak'),
  );
});

test('hot-reloads server/.env credentials in development mode without server restart', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'label-vlm-env-'));
  const envFilePath = path.join(tempDir, '.env');
  try {
    await fs.writeFile(envFilePath, 'PORT=4000\n', 'utf8');
    let calledUrl = '';
    const extractor = createLabelVlmExtractor({
      config: null,
      environment: 'development',
      envFilePath,
      fetchImpl: async url => {
        calledUrl = url;
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    name: 'Yến mạch cán dẹt',
                    ingredients: '100% yến mạch nguyên chất',
                    netWeightG: 500,
                    basisAmountG: 100,
                    nutrients: { energyKcal: 389, proteinG: 16.9, carbohydrateG: 66.3, fatG: 6.9, fiberG: 10.6, sodiumMg: 2 },
                  }),
                }],
              },
            }],
          }),
        };
      },
    });

    assert.equal(await extractor.isConfigured(), false);
    await new Promise(resolve => setTimeout(resolve, 20));
    await fs.writeFile(
      envFilePath,
      'PORT=4000\nGEMINI_API_KEY=synthetic-hot-key\nGEMINI_MODEL=gemini-2.5-flash\n',
      'utf8',
    );
    assert.equal(await extractor.isConfigured(), true);
    const label = await extractor.extractLabel(FAKE_JPEG);
    assert.equal(calledUrl, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    assert.equal(label.name, 'Yến mạch cán dẹt');
    assert.equal(label.nutrients.energyKcal, 389);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('POST /api/v1/me/meal-entries/recognize-label prefers configured labelVlm and returns structured label payload', async () => {
  let localOcrCalled = false;
  const labelOcr = {
    configured: true,
    async recognizeImage() {
      localOcrCalled = true;
      return { text: '', blocks: [] };
    },
  };
  const labelVlm = createLabelVlmExtractor({
    config: { provider: 'gemini', apiKey: 'synthetic-gemini-key', model: 'gemini-2.5-flash' },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                name: 'Sữa chua uống ít đường',
                ingredients: 'Nước, sữa bò tươi (40%), đường tinh luyện, men Streptococcus thermophilus.',
                netWeightG: 180,
                basisAmountG: 100,
                nutrients: { energyKcal: 72, proteinG: 1.5, carbohydrateG: 13.5, fatG: 1.3, fiberG: 0, sodiumMg: 38 },
              }),
            }],
          },
        }],
      }),
    }),
  });
  const router = createAccountMealEntryRouter({
    requireCurrentConsent: (_req, _res, next) => next(),
    labelOcr,
    labelVlm,
  });

  await withServer(router, async baseUrl => {
    const res = await fetch(`${baseUrl}/api/v1/me/meal-entries/recognize-label`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: FAKE_JPEG,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(localOcrCalled, false);
    assert.equal(body.extractor, 'vlm');
    assert.equal(body.label.name, 'Sữa chua uống ít đường');
    assert.equal(body.label.ingredients, 'Nước, sữa bò tươi (40%), đường tinh luyện, men Streptococcus thermophilus.');
    assert.equal(body.label.nutrients.energyKcal, 72);
    assert.equal(typeof body.extractedAt, 'string');
    assert.equal(typeof body.disclaimer, 'string');
  });
});

test('uses bounded thinkingConfig on gemini-4-hydrogen and falls back to gemini-3.5-flash-lite on 404/429/503', async () => {
  assert.equal(DEFAULT_GEMINI_LABEL_MODEL, 'gemini-4-hydrogen');
  assert.equal(FALLBACK_GEMINI_LABEL_MODEL, 'gemini-3.5-flash-lite');
  const calls = [];
  const failures = [];
  const extractor = createLabelVlmExtractor({
    config: { provider: 'gemini', apiKey: 'synthetic-gemini-key', model: 'gemini-4-hydrogen' },
    onFailure: info => failures.push(info),
    fetchImpl: async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      if (calls.length === 1) {
        return { ok: false, status: 429, json: async () => ({ error: { code: 429, status: 'RESOURCE_EXHAUSTED' } }) };
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  name: 'Bánh quy bơ',
                  ingredients: 'Bột mì, bơ, đường, trứng, muối.',
                  netWeightG: 150,
                  basisAmountG: 100,
                  nutrients: { energyKcal: 480, proteinG: 6.5, carbohydrateG: 64, fatG: 22, fiberG: 2.1, sodiumMg: 290 },
                }),
              }],
            },
          }],
        }),
      };
    },
  });

  const label = await extractor.extractLabel(FAKE_JPEG);
  assert.deepEqual(calls.map(c => c.url), [
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent',
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
  ]);
  assert.deepEqual(calls[0].body.generationConfig.thinkingConfig, { thinkingBudget: 512 });
  assert.equal(calls[0].body.generationConfig.maxOutputTokens, 4096);
  assert.equal(calls[1].body.generationConfig.thinkingConfig, undefined);
  assert.equal(failures.length, 0);
  assert.equal(label.name, 'Bánh quy bơ');
  assert.equal(label.nutrients.energyKcal, 480);
});

test('falls back to gemini-3.5-flash-lite on HTTP 500/502/504 and on HTTP 200 truncated/non-JSON responses and reports model via onSuccess', async () => {
  const successes = [];
  let attempt = 0;
  const extractor = createLabelVlmExtractor({
    config: { provider: 'gemini', apiKey: 'synthetic-gemini-key', model: 'gemini-4-hydrogen' },
    onSuccess: info => successes.push(info),
    fetchImpl: async () => {
      attempt += 1;
      if (attempt === 1) {
        return {
          ok: true,
          json: async () => ({
            candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ thought: true, text: 'cut off' }] } }],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  name: 'Bảng thông tin dinh dưỡng',
                  ingredients: 'Thành phần: Yến mạch, mật ong.',
                  netWeightG: 250,
                  basisAmountG: 100,
                  nutrients: { energyKcal: 390, proteinG: 11, carbohydrateG: 68, fatG: 7, fiberG: 8, sodiumMg: 45 },
                }),
              }],
            },
          }],
        }),
      };
    },
  });

  const label = await extractor.extractLabel(FAKE_JPEG);
  assert.equal(attempt, 2);
  assert.equal(label.name, '');
  assert.equal(label.ingredients, 'Yến mạch, mật ong.');
  assert.equal(label.nutrients.energyKcal, 390);
  assert.deepEqual(successes, [{ provider: 'gemini', model: 'gemini-3.5-flash-lite', fallbackUsed: true }]);

  let gatewayAttempt = 0;
  const gatewayFallback = createLabelVlmExtractor({
    config: { provider: 'gemini', apiKey: 'synthetic-gemini-key', model: 'gemini-4-hydrogen' },
    fetchImpl: async () => {
      gatewayAttempt += 1;
      if (gatewayAttempt === 1) return { ok: false, status: 502, json: async () => ({}) };
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify({ name: 'Trà xanh', ingredients: 'Nước, trà xanh', netWeightG: 500, basisAmountG: 100, nutrients: { energyKcal: 0, proteinG: 0, carbohydrateG: 0, fatG: 0, fiberG: 0, sodiumMg: 12 } }) }] } }],
        }),
      };
    },
  });
  const zeroCal = await gatewayFallback.extractLabel(FAKE_JPEG);
  assert.equal(gatewayAttempt, 2);
  assert.equal(zeroCal.nutrients.energyKcal, 0);
});

test('POST /api/v1/me/meal-entries/recognize-label falls back to local Vision OCR when VLM fails in dev/test and returns 502 when Vision OCR is disabled', async () => {
  const failingVlm = createLabelVlmExtractor({
    config: { provider: 'gemini', apiKey: 'synthetic-gemini-key', model: 'gemini-3.5-flash-lite' },
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
  });
  let visionCalls = 0;
  const enabledVision = {
    configured: true,
    async recognizeImage() {
      visionCalls += 1;
      return { text: 'BÁNH GẠO\nNăng lượng 380 kcal', blocks: [] };
    },
  };
  const routerWithVision = createAccountMealEntryRouter({
    requireCurrentConsent: (_req, _res, next) => next(),
    labelOcr: enabledVision,
    labelVlm: failingVlm,
  });
  await withServer(routerWithVision, async baseUrl => {
    const res = await fetch(`${baseUrl}/api/v1/me/meal-entries/recognize-label`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: FAKE_JPEG,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.extractor, 'vision-ocr');
    assert.equal(visionCalls, 1);
    assert.match(body.text, /380 kcal/);
  });

  const disabledVision = { configured: false, async recognizeImage() { throw new Error('must not be called'); } };
  const routerProdLike = createAccountMealEntryRouter({
    requireCurrentConsent: (_req, _res, next) => next(),
    labelOcr: disabledVision,
    labelVlm: failingVlm,
  });
  await withServer(routerProdLike, async baseUrl => {
    const res = await fetch(`${baseUrl}/api/v1/me/meal-entries/recognize-label`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: FAKE_JPEG,
    });
    assert.equal(res.status, 502);
    assert.equal((await res.json()).code, 'LABEL_VLM_UNAVAILABLE');
  });
});
