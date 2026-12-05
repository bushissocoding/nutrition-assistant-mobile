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
