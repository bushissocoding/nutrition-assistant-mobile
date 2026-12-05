import {
  MAX_LABEL_SOURCE_BYTES,
  NUTRIENT_KEYS,
  NUTRIENT_MAX_PER_100G,
  calculateLabelPortionPreview,
  parseLabelDecimalInput,
  parseNutritionLabel,
} from './nutrition-label-ocr.cjs';

const LABEL_OCR_CUSTOM_WORDS = [
  'kcal', 'kJ', 'Protein', 'Glucid', 'Lipid', 'Carbohydrate',
  'Sodium', 'Natri', 'Chất đạm', 'Chất béo', 'Chất xơ',
  'Năng lượng', 'Khối lượng tịnh', 'Thành phần',
];

const UNAVAILABLE_VISION_CODES = new Set([
  'VISION_NOT_ENABLED',
  'DEVICE_NOT_SUPPORTED',
  'MODEL_NOT_DOWNLOADED',
  'DOWNLOAD_FAILED',
]);

function createOcrUnavailableError(message, cause) {
  const error = new Error(message);
  error.code = 'OCR_UNAVAILABLE';
  if (cause) error.cause = cause;
  return error;
}

function hasNativeExpoAiKit() {
  try {
    const { requireOptionalNativeModule } = require('expo-modules-core');
    if (typeof requireOptionalNativeModule === 'function') {
      return Boolean(requireOptionalNativeModule('ExpoAiKit'));
    }
  } catch {
    // Allow fallback to direct require in non-Expo test environments.
  }
  return true;
}

function loadDefaultVisionModule() {
  if (!hasNativeExpoAiKit()) {
    throw createOcrUnavailableError(
      'Bản cài đặt này chưa bật nhận diện văn bản. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.',
    );
  }
  return require('expo-ai-kit');
}

export async function recognizeNutritionLabelImage(uri, { loadVision = loadDefaultVisionModule } = {}) {
  if (typeof uri !== 'string' || !uri.trim()) throw new Error('Không đọc được đường dẫn ảnh trên thiết bị.');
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

  let availability;
  try {
    availability = await getVisionAvailability();
  } catch (cause) {
    if (UNAVAILABLE_VISION_CODES.has(cause?.code)) {
      throw createOcrUnavailableError(
        'Thiết bị hiện không hỗ trợ nhận diện văn bản ngoại tuyến. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.',
        cause,
      );
    }
    throw cause;
  }

  const capability = availability?.textRecognition;
  if (capability?.status === 'unavailable') {
    throw createOcrUnavailableError(
      capability.reason === 'not-enabled'
        ? 'Bản cài đặt này chưa bật nhận diện văn bản. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.'
        : 'Thiết bị hiện không hỗ trợ nhận diện văn bản ngoại tuyến. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.',
    );
  }

  let recognized;
  try {
    await prepareVision({ features: ['text-recognition'] });
    recognized = await recognizeText(
      { uri },
      { recognitionLevel: 'accurate', minTextHeight: 0.008, customWords: LABEL_OCR_CUSTOM_WORDS },
    );
  } catch (cause) {
    if (cause?.code === 'OCR_UNAVAILABLE') throw cause;
    if (UNAVAILABLE_VISION_CODES.has(cause?.code)) {
      throw createOcrUnavailableError(
        cause.code === 'VISION_NOT_ENABLED'
          ? 'Bản cài đặt này chưa bật nhận diện văn bản. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.'
          : 'Thiết bị hiện chưa sẵn sàng nhận diện văn bản ngoại tuyến. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.',
        cause,
      );
    }
    throw cause;
  }

  if (typeof recognized?.text !== 'string') throw new Error('Thiết bị không trích xuất được nội dung ảnh.');
  return {
    ...parseNutritionLabel(recognized.text, { blocks: recognized.blocks }),
    extractedAt: new Date().toISOString(),
  };
}

export {
  MAX_LABEL_SOURCE_BYTES,
  NUTRIENT_KEYS,
  NUTRIENT_MAX_PER_100G,
  calculateLabelPortionPreview,
  parseLabelDecimalInput,
  parseNutritionLabel,
};
