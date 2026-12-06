const originalFetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch');

beforeAll(() => {
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: jest.fn(async () => { throw new Error('Fetch is disabled in native OCR unit tests.'); }),
  });
});

afterAll(() => {
  if (originalFetchDescriptor) Object.defineProperty(globalThis, 'fetch', originalFetchDescriptor);
  else delete globalThis.fetch;
});

test('importing nutrition-label-ocr does not eagerly load expo-ai-kit and reports OCR_UNAVAILABLE when absent', async () => {
  jest.resetModules();
  const loadExpoAiKit = jest.fn(() => {
    throw new Error("Cannot find native module 'ExpoAiKit'");
  });
  const requireOptionalNativeModule = jest.fn(() => null);
  jest.doMock('expo-modules-core', () => ({ requireOptionalNativeModule }));
  jest.doMock('expo-ai-kit', loadExpoAiKit);
  const { recognizeNutritionLabelImage } = require('./nutrition-label-ocr');
  await expect(recognizeNutritionLabelImage('file:///label.jpg', { fetchImpl: null })).rejects.toMatchObject({ code: 'OCR_UNAVAILABLE' });
  expect(requireOptionalNativeModule).toHaveBeenCalledWith('ExpoAiKit');
  expect(loadExpoAiKit).not.toHaveBeenCalled();
  await expect(
    recognizeNutritionLabelImage('file:///label.jpg', {
      fetchImpl: null,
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

test('falls back to server OCR in Expo Go when ExpoAiKit is absent and parses returned blocks', async () => {
  jest.resetModules();
  jest.doMock('expo-modules-core', () => ({ requireOptionalNativeModule: jest.fn(() => null) }));
  const requestLabelOcr = jest.fn(async () => ({
    text: 'SỮA TƯƠI\nNăng lượng\nChất đạm\n62 kcal\n3,1 g',
    blocks: [
      {
        text: 'SỮA TƯƠI',
        lines: [{ text: 'SỮA TƯƠI', bounds: { x: 0.1, y: 0.05, width: 0.4, height: 0.03 } }],
      },
      {
        text: 'Năng lượng',
        lines: [{ text: 'Năng lượng', bounds: { x: 0.1, y: 0.2, width: 0.3, height: 0.025 } }],
      },
      {
        text: '62 kcal',
        lines: [{ text: '62 kcal', bounds: { x: 0.65, y: 0.201, width: 0.2, height: 0.025 } }],
      },
      {
        text: 'Chất đạm',
        lines: [{ text: 'Chất đạm', bounds: { x: 0.1, y: 0.26, width: 0.3, height: 0.025 } }],
      },
      {
        text: '3,1 g',
        lines: [{ text: '3,1 g', bounds: { x: 0.65, y: 0.261, width: 0.15, height: 0.025 } }],
      },
    ],
    extractedAt: '2026-12-06T00:45:00.000Z',
  }));
  const fetchImpl = jest.fn(async () => ({
    ok: true,
    blob: async () => ({ size: 1024, type: 'image/jpeg' }),
  }));

  const { recognizeNutritionLabelImage } = require('./nutrition-label-ocr');
  const result = await recognizeNutritionLabelImage('file:///label.jpg', { fetchImpl, requestLabelOcr });

  expect(fetchImpl).toHaveBeenCalledWith('file:///label.jpg');
  expect(requestLabelOcr).toHaveBeenCalledWith({ size: 1024, type: 'image/jpeg' }, 'image/jpeg');
  expect(result.name).toBe('SỮA TƯƠI');
  expect(result.nutrients.energyKcal).toBe(62);
  expect(result.nutrients.proteinG).toBe(3.1);
});

test('uploads decoded Uint8Array from ImagePicker base64 directly without calling fetch on Expo Go file URIs', async () => {
  jest.resetModules();
  jest.doMock('expo-modules-core', () => ({ requireOptionalNativeModule: jest.fn(() => null) }));
  const fetchImpl = jest.fn(async () => ({ ok: false, status: 404 }));
  const requestLabelOcr = jest.fn(async () => ({
    text: 'BÁNH GẠO LỨT\nNăng lượng 420 kcal\nChất đạm 7,5 g',
    blocks: [],
    extractedAt: '2026-12-06T01:15:00.000Z',
  }));

  const { recognizeNutritionLabelImage } = require('./nutrition-label-ocr');
  const result = await recognizeNutritionLabelImage(
    'file:///data/user/0/host.exp.exponent/cache/ExperienceData/%2540anonymous%252Fapp/ImagePicker/label.jpeg',
    { base64: '/9j/4AAQSkZJRgABAQ==', mimeType: 'image/jpeg', fetchImpl, requestLabelOcr },
  );

  expect(fetchImpl).not.toHaveBeenCalled();
  expect(requestLabelOcr).toHaveBeenCalledTimes(1);
  const [sentBytes, sentMime] = requestLabelOcr.mock.calls[0];
  expect(sentBytes).toBeInstanceOf(Uint8Array);
  expect(Array.from(sentBytes.slice(0, 3))).toEqual([0xff, 0xd8, 0xff]);
  expect(sentMime).toBe('image/jpeg');
  expect(result.name).toBe('BÁNH GẠO LỨT');
  expect(result.nutrients.energyKcal).toBe(420);
  expect(result.nutrients.proteinG).toBe(7.5);
});

test('consumes structured VLM label payload directly and preserves Vietnamese ingredients without regex re-parsing', async () => {
  jest.resetModules();
  jest.doMock('expo-modules-core', () => ({ requireOptionalNativeModule: jest.fn(() => null) }));
  const requestLabelOcr = jest.fn(async () => ({
    extractor: 'vlm',
    text: '',
    blocks: [],
    label: {
      name: 'Bánh gạo lứt rong biển',
      ingredients: 'Gạo lứt (75%), dầu cám gạo, rong biển khô, đường mía, muối biển.',
      netWeightG: 200,
      basisAmountG: 100,
      nutrients: {
        energyKcal: 420,
        proteinG: 7.5,
        carbohydrateG: 68.2,
        fatG: 12.4,
        fiberG: 3.8,
        sodiumMg: 280,
      },
    },
    extractedAt: '2026-12-06T01:38:00.000Z',
  }));

  const { recognizeNutritionLabelImage } = require('./nutrition-label-ocr');
  const result = await recognizeNutritionLabelImage('file:///label.jpg', {
    base64: '/9j/4AAQSkZJRgABAQ==',
    mimeType: 'image/jpeg',
    requestLabelOcr,
  });

  expect(result).toEqual({
    name: 'Bánh gạo lứt rong biển',
    ingredients: 'Gạo lứt (75%), dầu cám gạo, rong biển khô, đường mía, muối biển.',
    netWeightG: 200,
    basisAmountG: 100,
    nutrients: {
      energyKcal: 420,
      proteinG: 7.5,
      carbohydrateG: 68.2,
      fatG: 12.4,
      fiberG: 3.8,
      sodiumMg: 280,
    },
    extractedAt: '2026-12-06T01:38:00.000Z',
  });
});

test('falls back to server VLM when on-device OCR misreads energyKcal out of plausible range', async () => {
  jest.resetModules();
  const requestLabelOcr = jest.fn(async () => ({
    extractor: 'vlm',
    text: '',
    blocks: [],
    label: {
      name: 'Bánh gạo lứt',
      ingredients: 'Gạo lứt, muối.',
      netWeightG: 150,
      basisAmountG: 100,
      nutrients: { energyKcal: 420.5, proteinG: 7.2, carbohydrateG: 72, fatG: 10, fiberG: 3.5, sodiumMg: 210 },
    },
    extractedAt: '2026-12-06T02:20:00.000Z',
  }));
  const { recognizeNutritionLabelImage } = require('./nutrition-label-ocr');
  const result = await recognizeNutritionLabelImage('file:///label.jpg', {
    base64: '/9j/4AAQSkZJRgABAQ==',
    mimeType: 'image/jpeg',
    loadVision: () => ({
      getVisionAvailability: async () => ({ textRecognition: { status: 'available' } }),
      prepareVision: async () => {},
      recognizeText: async () => ({ text: 'Bánh gạo lứt\nCalories 4205 kcal', blocks: [] }),
    }),
    requestLabelOcr,
  });

  expect(requestLabelOcr).toHaveBeenCalledTimes(1);
  expect(result.nutrients.energyKcal).toBe(420.5);
  expect(result.ingredients).toBe('Gạo lứt, muối.');
});

test('prioritizes online VLM over native ExpoAiKit when online succeeds, and falls back to offline ExpoAiKit when offline', async () => {
  jest.resetModules();
  const recognizeText = jest.fn(async () => ({ text: 'BÁNH GẠO OFFLINE\nCalories 180\nProtein 4 g', blocks: [] }));
  jest.doMock('expo-modules-core', () => ({ requireOptionalNativeModule: jest.fn(() => ({})) }));
  jest.doMock('expo-ai-kit', () => ({
    getVisionAvailability: async () => ({ textRecognition: { status: 'available' } }),
    prepareVision: async () => {},
    recognizeText,
  }));

  const requestLabelOcr = jest.fn(async () => ({
    extractor: 'vlm',
    text: '',
    blocks: [],
    label: {
      name: 'Bánh gạo lứt online',
      ingredients: 'Gạo lứt (75%), muối biển.',
      netWeightG: 200,
      basisAmountG: 100,
      nutrients: { energyKcal: 420, proteinG: 7.5, carbohydrateG: 68.2, fatG: 12.4, fiberG: 3.8, sodiumMg: 280 },
    },
    extractedAt: '2026-12-06T02:20:00.000Z',
  }));

  const { recognizeNutritionLabelImage } = require('./nutrition-label-ocr');
  const onlineResult = await recognizeNutritionLabelImage('file:///label.jpg', {
    base64: '/9j/4AAQSkZJRgABAQ==',
    mimeType: 'image/jpeg',
    requestLabelOcr,
  });

  expect(requestLabelOcr).toHaveBeenCalledTimes(1);
  expect(recognizeText).not.toHaveBeenCalled();
  expect(onlineResult.name).toBe('Bánh gạo lứt online');
  expect(onlineResult.ingredients).toBe('Gạo lứt (75%), muối biển.');
  expect(onlineResult.nutrients.energyKcal).toBe(420);

  const networkError = new Error('Không kết nối được API.');
  networkError.code = 'API_NETWORK_ERROR';
  const offlineFallbackRequest = jest.fn(async () => { throw networkError; });

  const offlineResult = await recognizeNutritionLabelImage('file:///label.jpg', {
    base64: '/9j/4AAQSkZJRgABAQ==',
    mimeType: 'image/jpeg',
    requestLabelOcr: offlineFallbackRequest,
  });

  expect(offlineFallbackRequest).toHaveBeenCalledTimes(1);
  expect(recognizeText).toHaveBeenCalledTimes(1);
  expect(offlineResult.name).toBe('BÁNH GẠO OFFLINE');
  expect(offlineResult.nutrients.energyKcal).toBe(180);
  expect(offlineResult.nutrients.proteinG).toBe(4);
});
