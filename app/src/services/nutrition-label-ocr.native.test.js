test('importing nutrition-label-ocr does not eagerly load expo-ai-kit and reports OCR_UNAVAILABLE when absent', async () => {
  jest.resetModules();
  const loadExpoAiKit = jest.fn(() => {
    throw new Error("Cannot find native module 'ExpoAiKit'");
  });
  const requireOptionalNativeModule = jest.fn(() => null);
  jest.doMock('expo-modules-core', () => ({ requireOptionalNativeModule }));
  jest.doMock('expo-ai-kit', loadExpoAiKit);

  const { recognizeNutritionLabelImage } = require('./nutrition-label-ocr');
  await expect(recognizeNutritionLabelImage('file:///label.jpg')).rejects.toMatchObject({ code: 'OCR_UNAVAILABLE' });
  expect(requireOptionalNativeModule).toHaveBeenCalledWith('ExpoAiKit');
  expect(loadExpoAiKit).not.toHaveBeenCalled();
  await expect(
    recognizeNutritionLabelImage('file:///label.jpg', {
      loadVision: () => {
        throw new Error("Cannot find native module 'ExpoAiKit'");
      },
    }),
  ).rejects.toMatchObject({ code: 'OCR_UNAVAILABLE' });
});

test('loads expo-ai-kit when ExpoAiKit native module is registered', async () => {
  jest.resetModules();
  const recognizeText = jest.fn(async () => ({ text: 'BÁNH GẠO\nCalories 110', blocks: [] }));
  jest.doMock('expo-modules-core', () => ({ requireOptionalNativeModule: jest.fn(() => ({})) }));
  jest.doMock('expo-ai-kit', () => ({
    getVisionAvailability: async () => ({ textRecognition: { status: 'available' } }),
    prepareVision: async () => {},
    recognizeText,
  }));

  const { recognizeNutritionLabelImage } = require('./nutrition-label-ocr');
  const result = await recognizeNutritionLabelImage('file:///label.jpg');
  expect(recognizeText).toHaveBeenCalledTimes(1);
  expect(result.name).toBe('BÁNH GẠO');
  expect(result.nutrients.energyKcal).toBe(110);
});

test('recognizeNutritionLabelImage reconstructs tabular OCR blocks when native vision is available', async () => {
  jest.resetModules();
  const { recognizeNutritionLabelImage } = require('./nutrition-label-ocr');
  const result = await recognizeNutritionLabelImage('file:///label.jpg', {
    loadVision: () => ({
      getVisionAvailability: async () => ({ textRecognition: { status: 'available' } }),
      prepareVision: async () => {},
      recognizeText: async () => ({
        text: 'BÁNH YẾN MẠCH\nNăng lượng\nChất đạm\n150 kcal\n4 g',
        blocks: [
          {
            text: 'BÁNH YẾN MẠCH\nNăng lượng\nChất đạm',
            lines: [
              { text: 'BÁNH YẾN MẠCH', bounds: { x: 0.1, y: 0.05, width: 0.5, height: 0.03 } },
              { text: 'Năng lượng', bounds: { x: 0.1, y: 0.20, width: 0.3, height: 0.025 } },
              { text: 'Chất đạm', bounds: { x: 0.1, y: 0.26, width: 0.3, height: 0.025 } },
            ],
          },
          {
            text: '150 kcal\n4 g',
            lines: [
              { text: '150 kcal', bounds: { x: 0.65, y: 0.201, width: 0.2, height: 0.025 } },
              { text: '4 g', bounds: { x: 0.65, y: 0.261, width: 0.15, height: 0.025 } },
            ],
          },
        ],
      }),
    }),
  });

  expect(result.name).toBe('BÁNH YẾN MẠCH');
  expect(result.nutrients.energyKcal).toBe(150);
  expect(result.nutrients.proteinG).toBe(4);
  expect(typeof result.extractedAt).toBe('string');
});

test('recognizeNutritionLabelImage maps native VISION_NOT_ENABLED errors to OCR_UNAVAILABLE', async () => {
  jest.resetModules();
  const { recognizeNutritionLabelImage } = require('./nutrition-label-ocr');
  const nativeError = new Error('vision not compiled');
  nativeError.code = 'VISION_NOT_ENABLED';
  await expect(
    recognizeNutritionLabelImage('file:///label.jpg', {
      loadVision: () => ({
        getVisionAvailability: async () => ({ textRecognition: { status: 'available' } }),
        prepareVision: async () => { throw nativeError; },
        recognizeText: async () => ({ text: '' }),
      }),
    }),
  ).rejects.toMatchObject({ code: 'OCR_UNAVAILABLE' });
});
