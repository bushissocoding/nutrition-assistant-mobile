test('importing nutrition-label-ocr does not eagerly load expo-ai-kit and reports OCR_UNAVAILABLE when absent', async () => {
  jest.resetModules();
  jest.doMock('expo-ai-kit', () => {
    throw new Error("Cannot find native module 'ExpoAiKit'");
  });

  const { recognizeNutritionLabelImage } = require('./nutrition-label-ocr');
  await expect(recognizeNutritionLabelImage('file:///label.jpg')).rejects.toMatchObject({ code: 'OCR_UNAVAILABLE' });
  await expect(
    recognizeNutritionLabelImage('file:///label.jpg', {
      loadVision: () => {
        throw new Error("Cannot find native module 'ExpoAiKit'");
      },
    }),
  ).rejects.toMatchObject({ code: 'OCR_UNAVAILABLE' });
});

test('recognizeNutritionLabelImage parses nutrition facts when native vision module is available', async () => {
  jest.resetModules();
  const { recognizeNutritionLabelImage } = require('./nutrition-label-ocr');
  const result = await recognizeNutritionLabelImage('file:///label.jpg', {
    loadVision: () => ({
      getVisionAvailability: async () => ({ textRecognition: { status: 'available' } }),
      prepareVision: async () => {},
      recognizeText: async () => ({ text: 'BÁNH GẠO LỨT\nNăng lượng 840 kJ\nChất đạm 6 g\nChất béo 2 g' }),
    }),
  });

  expect(result.name).toBe('BÁNH GẠO LỨT');
  expect(result.nutrients.energyKcal).toBe(200.8);
  expect(result.nutrients.proteinG).toBe(6);
  expect(typeof result.extractedAt).toBe('string');
});
