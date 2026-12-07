import { MAX_LABEL_SOURCE_BYTES, parseNutritionLabel } from './nutrition-label-ocr.cjs';

function createOcrUnavailableError(message, cause) {
  const error = new Error(message);
  error.code = 'OCR_UNAVAILABLE';
  if (cause) error.cause = cause;
  return error;
}

function loadDefaultVisionModule() {
  return require('expo-ai-kit');
}

export async function recognizeNutritionLabelImage(uri, { loadVision = loadDefaultVisionModule } = {}) {
  if (typeof uri !== 'string' || !uri) throw new Error('Không đọc được đường dẫn ảnh trên thiết bị.');
  let vision;
  try {
    vision = loadVision();
  } catch (cause) {
    if (cause?.code === 'OCR_UNAVAILABLE') throw cause;
    throw createOcrUnavailableError(
      'Bản cài đặt này chưa bật nhận diện văn bản. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.',
      cause,
    );
  }
  const { getVisionAvailability, prepareVision, recognizeText } = vision || {};
  if (typeof getVisionAvailability !== 'function' || typeof prepareVision !== 'function' || typeof recognizeText !== 'function') {
    throw createOcrUnavailableError('Bản cài đặt này chưa bật nhận diện văn bản. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.');
  }
  const availability = await getVisionAvailability();
  const capability = availability?.textRecognition;
  if (capability?.status === 'unavailable') {
    throw createOcrUnavailableError(
      capability.reason === 'not-enabled'
        ? 'Bản cài đặt này chưa bật nhận diện văn bản. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.'
        : 'Thiết bị hiện không hỗ trợ nhận diện văn bản ngoại tuyến. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.',
    );
  }
  await prepareVision({ features: ['text-recognition'] });
  const recognized = await recognizeText({ uri }, { recognitionLevel: 'accurate', minTextHeight: 0.008 });
  if (typeof recognized?.text !== 'string') throw new Error('Thiết bị không trích xuất được nội dung ảnh.');
  return { ...parseNutritionLabel(recognized.text), extractedAt: new Date().toISOString() };
}

export { MAX_LABEL_SOURCE_BYTES, parseNutritionLabel };
