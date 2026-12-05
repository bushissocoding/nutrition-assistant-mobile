import {
  calculateLabelPortionPreview,
  parseNutritionLabel,
  recognizeNutritionLabelImage,
} from './nutrition-label-ocr.web';

test('web nutrition label OCR explains unavailability when server fallback is unavailable and keeps pure exports', async () => {
  await expect(recognizeNutritionLabelImage('blob:synthetic-label')).rejects.toMatchObject({ code: 'OCR_UNAVAILABLE' });
  expect(parseNutritionLabel('Bánh quy\nCalories 120').nutrients.energyKcal).toBe(120);
  expect(calculateLabelPortionPreview({ basisAmountG: '50', nutrients: { energyKcal: '100' } }, '100').values.energyKcal).toBe(200);
});

test('web nutrition label OCR delegates to server OCR fallback when configured', async () => {
  const fetchImpl = jest.fn(async () => ({
    ok: true,
    blob: async () => ({ size: 2048, type: 'image/png' }),
  }));
  const requestLabelOcr = jest.fn(async () => ({
    text: 'BÁNH GẠO\nNăng lượng kcal 380\nChất đạm g 7,5',
    blocks: [],
    extractedAt: '2026-12-06T00:45:00.000Z',
  }));

  const result = await recognizeNutritionLabelImage('blob:synthetic-label', { fetchImpl, requestLabelOcr });
  expect(requestLabelOcr).toHaveBeenCalledWith({ size: 2048, type: 'image/png' }, 'image/png');
  expect(result.name).toBe('BÁNH GẠO');
  expect(result.nutrients.energyKcal).toBe(380);
  expect(result.nutrients.proteinG).toBe(7.5);
});

test('web nutrition label OCR decodes base64 directly into Uint8Array without fetching the URI', async () => {
  const fetchImpl = jest.fn();
  const requestLabelOcr = jest.fn(async () => ({
    text: 'SỮA HẠT\nNăng lượng 110 kcal',
    blocks: [],
    extractedAt: '2026-12-06T01:15:00.000Z',
  }));

  const result = await recognizeNutritionLabelImage('blob:synthetic-label', {
    base64: '/9j/4AAQSkZJRgABAQ==',
    mimeType: 'image/jpeg',
    fetchImpl,
    requestLabelOcr,
  });

  expect(fetchImpl).not.toHaveBeenCalled();
  const [sentBytes, sentMime] = requestLabelOcr.mock.calls[0];
  expect(sentBytes).toBeInstanceOf(Uint8Array);
  expect(sentMime).toBe('image/jpeg');
  expect(result.name).toBe('SỮA HẠT');
  expect(result.nutrients.energyKcal).toBe(110);
});

test('web nutrition label OCR consumes structured VLM label payloads with accented Vietnamese ingredients', async () => {
  const requestLabelOcr = jest.fn(async () => ({
    extractor: 'vlm',
    text: '',
    blocks: [],
    label: {
      name: 'Sữa đậu nành ít đường',
      ingredients: 'Nước, dịch trích từ đậu nành hạt (52%), đường tinh luyện, muối ăn.',
      netWeightG: 200,
      basisAmountG: 100,
      nutrients: { energyKcal: 46, proteinG: 2.6, carbohydrateG: 5.2, fatG: 1.6, fiberG: 0.4, sodiumMg: 40 },
    },
    extractedAt: '2026-12-06T01:38:00.000Z',
  }));

  const result = await recognizeNutritionLabelImage('blob:synthetic-label', {
    base64: '/9j/4AAQSkZJRgABAQ==',
    mimeType: 'image/jpeg',
    requestLabelOcr,
  });

  expect(result.name).toBe('Sữa đậu nành ít đường');
  expect(result.ingredients).toBe('Nước, dịch trích từ đậu nành hạt (52%), đường tinh luyện, muối ăn.');
  expect(result.nutrients.energyKcal).toBe(46);
  expect(result.nutrients.proteinG).toBe(2.6);
});
