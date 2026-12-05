test('importing health-record-ocr does not eagerly load expo-ai-kit and reports OCR_UNAVAILABLE when absent', async () => {
  jest.resetModules();
  jest.doMock('expo-ai-kit', () => {
    throw new Error("Cannot find native module 'ExpoAiKit'");
  });

  const { recognizeLabImage } = require('./health-record-ocr');
  await expect(recognizeLabImage('file:///lab.jpg')).rejects.toMatchObject({ code: 'OCR_UNAVAILABLE' });
  await expect(
    recognizeLabImage('file:///lab.jpg', {
      loadVision: () => {
        throw new Error("Cannot find native module 'ExpoAiKit'");
      },
    }),
  ).rejects.toMatchObject({ code: 'OCR_UNAVAILABLE' });
});

test('recognizeLabImage parses candidates when native vision module is available', async () => {
  jest.resetModules();
  const { recognizeLabImage } = require('./health-record-ocr');
  const result = await recognizeLabImage('file:///lab.jpg', {
    loadVision: () => ({
      getVisionAvailability: async () => ({ textRecognition: { status: 'available' } }),
      prepareVision: async () => {},
      recognizeText: async () => ({ text: 'Glucose: 5.4 mmol/L' }),
    }),
  });

  expect(result.candidates).toEqual([
    expect.objectContaining({ name: 'Glucose', value: '5.4', unit: 'mmol/L', confirmed: false }),
  ]);
  expect(typeof result.extractedAt).toBe('string');
});
