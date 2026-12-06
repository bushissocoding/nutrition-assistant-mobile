const assert = require('node:assert/strict');
const test = require('node:test');
const {
  createLabImageOcrService,
  normalizeExtractedReport,
  normalizeReferenceRange,
  normalizeSuggestedDate,
} = require('../src/services/lab-image-ocr');

const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

test('rejects invalid image magic bytes before calling any external OCR provider', async () => {
  let called = 0;
  const service = createLabImageOcrService({
    config: { provider: 'gemini', apiKey: 'secret-gemini-key', model: 'gemini-2.5-flash-lite' },
    fetchImpl: async () => { called += 1; throw new Error('unexpected'); },
  });

  await assert.rejects(
    () => service.extractFromImage({ bytes: Buffer.from('not-a-jpeg'), mimeType: 'image/jpeg' }),
    error => error.status === 400 && error.code === 'INVALID_HEALTH_RECORD_SOURCE',
  );
  assert.equal(called, 0);
});

test('transcribes blood test sheet images via Gemini inline_data, strips PII metadata rows, and forces confirmed=false', async () => {
  let capturedUrl = '';
  let capturedOptions = null;
  const service = createLabImageOcrService({
    config: { provider: 'gemini', apiKey: 'secret-gemini-key', model: 'gemini-2.5-flash-lite' },
    fetchImpl: async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return {
        ok: true,
        async json() {
          return {
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    suggestedTitle: 'PHIẾU KẾT QUẢ XÉT NGHIỆM MÁU',
                    suggestedDate: '20/10/2023',
                    candidates: [
                      { name: 'Họ và tên', value: 'Mẫu Thử Nghiệm', unit: '', referenceRange: '' },
                      { name: 'WBC', value: '6.8', unit: 'K/µL', referenceRange: '[4.0-10.0]', confirmed: true },
                      { name: 'Cholesterol', value: '180', unit: 'mg/dL', referenceRange: '[<200]' },
                      { name: 'Creatinine', value: '1.9', unit: 'U/L', referenceRange: '@#' },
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

  const result = await service.extractFromImage({ bytes: VALID_JPEG, mimeType: 'image/jpeg' });
  assert.equal(capturedUrl, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent');
  assert.equal(capturedOptions.headers['x-goog-api-key'], 'secret-gemini-key');
  const sentBody = JSON.parse(capturedOptions.body);
  assert.equal(sentBody.generationConfig.responseMimeType, 'application/json');
  assert.equal(sentBody.contents[0].parts[0].inline_data.mime_type, 'image/jpeg');
  assert.equal(sentBody.contents[0].parts[0].inline_data.data, VALID_JPEG.toString('base64'));

  assert.equal(result.suggestedTitle, 'PHIẾU KẾT QUẢ XÉT NGHIỆM MÁU');
  assert.equal(result.suggestedDate, '2023-10-20');
  assert.deepEqual(result.candidates, [
    { id: 'ocr-1', name: 'WBC', value: '6.8', unit: 'K/µL', referenceRange: '4.0–10.0', confirmed: false },
    { id: 'ocr-2', name: 'Cholesterol', value: '180', unit: 'mg/dL', referenceRange: '< 200', confirmed: false },
    { id: 'ocr-3', name: 'Creatinine', value: '1.9', unit: 'U/L', referenceRange: '', confirmed: false },
  ]);
});

test('supports OpenAI stateless vision responses with store=false and never leaks secrets on provider failure', async () => {
  let capturedBody = null;
  const okService = createLabImageOcrService({
    config: { provider: 'openai', apiKey: 'secret-openai-key', model: 'gpt-4.1-mini' },
    fetchImpl: async (_url, options) => {
      capturedBody = JSON.parse(options.body);
      return {
        ok: true,
        async json() {
          return {
            output_text: '```json\n{"suggestedTitle":"Xét nghiệm huyết học","suggestedDate":"2026-11-24","candidates":[{"name":"HGB","value":"14.5","unit":"g/dL","referenceRange":"(13.0 - 17.0)"}]}\n```',
          };
        },
      };
    },
  });

  const okResult = await okService.extractFromImage({ bytes: VALID_JPEG, mimeType: 'image/jpeg' });
  assert.equal(capturedBody.store, false);
  assert.equal(capturedBody.input[0].content[0].type, 'input_image');
  assert.equal(okResult.suggestedDate, '2026-11-24');
  assert.deepEqual(okResult.candidates, [
    { id: 'ocr-1', name: 'HGB', value: '14.5', unit: 'g/dL', referenceRange: '13.0–17.0', confirmed: false },
  ]);

  const failingService = createLabImageOcrService({
    config: { provider: 'gemini', apiKey: 'super-secret-token', model: 'gemini-2.5-flash-lite' },
    fetchImpl: async () => { throw new Error('network failed with super-secret-token'); },
  });
  await assert.rejects(
    () => failingService.extractFromImage({ bytes: VALID_JPEG, mimeType: 'image/jpeg' }),
    error => error.status === 503
      && error.code === 'HEALTH_RECORD_OCR_UNAVAILABLE'
      && !error.message.includes('super-secret-token'),
  );
});

test('normalizes dates and reference ranges deterministically', () => {
  assert.equal(normalizeSuggestedDate('20/10/2023'), '2023-10-20');
  assert.equal(normalizeSuggestedDate('2023-02-30'), null);
  assert.equal(normalizeReferenceRange('[<= 40]'), '<= 40');
  assert.equal(normalizeReferenceRange('@4'), '');
  assert.throws(
    () => normalizeExtractedReport('not-json'),
    error => error.code === 'HEALTH_RECORD_OCR_INVALID_RESPONSE',
  );
});
