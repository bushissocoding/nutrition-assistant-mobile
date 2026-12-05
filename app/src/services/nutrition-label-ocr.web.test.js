import {
  calculateLabelPortionPreview,
  parseNutritionLabel,
  recognizeNutritionLabelImage,
} from './nutrition-label-ocr.web';

test('web nutrition label OCR explains unavailability and keeps pure parser and preview exports available', async () => {
  await expect(recognizeNutritionLabelImage('blob:synthetic-label')).rejects.toMatchObject({ code: 'OCR_UNAVAILABLE' });
  expect(parseNutritionLabel('Bánh quy\nCalories 120').nutrients.energyKcal).toBe(120);
  expect(calculateLabelPortionPreview({ basisAmountG: '50', nutrients: { energyKcal: '100' } }, '100').values.energyKcal).toBe(200);
});
