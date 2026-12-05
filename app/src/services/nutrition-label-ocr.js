import {
  MAX_LABEL_SOURCE_BYTES,
  NUTRIENT_KEYS,
  NUTRIENT_MAX_PER_100G,
  calculateLabelPortionPreview,
  decodeBase64ToBytes,
  normalizeExtractedLabelPayload,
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

function loadDefaultApiClient() {
  return require('./api').api;
}

function shouldFallbackToUnavailableError(error) {
  if (!error) return true;
  if (error.name === 'ApiConfigurationError') return true;
  if (['API_CONFIG_INVALID', 'API_AUTH_REQUIRED', 'API_AUTH_UNAVAILABLE', 'OCR_UNAVAILABLE'].includes(error.code)) {
    return true;
  }
  return error.status === 503;
}

function inferMimeTypeFromUri(uri) {
  if (typeof uri !== 'string') return '';
  if (/\.png(?:$|\?)/i.test(uri)) return 'image/png';
  if (/\.webp(?:$|\?)/i.test(uri)) return 'image/webp';
  if (/\.jpe?g(?:$|\?)/i.test(uri)) return 'image/jpeg';
  return '';
}

async function readExpoFileBytes(uri) {
  try {
    const { File } = require('expo-file-system');
    if (typeof File !== 'function') return null;
    const candidates = [uri];
    if (uri.includes('%25')) {
      try {
        const decoded = decodeURIComponent(uri);
        if (decoded && decoded !== uri) candidates.push(decoded);
      } catch {
        // Keep original URI only.
      }
    }
    for (const candidate of candidates) {
      try {
        const bytes = await new File(candidate).bytes();
        if (bytes && bytes.byteLength > 0) return bytes;
      } catch {
        // Try next candidate or fall back to fetchImpl.
      }
    }
  } catch {
    // expo-file-system unavailable in test or non-Expo runtime.
  }
  return null;
}

async function resolveServerImagePayload(uri, { base64, mimeType, readFileBytes, fetchImpl, fallbackError }) {
  const inlineSource = typeof base64 === 'string' && base64.trim()
    ? base64
    : (/^data:/i.test(uri) ? uri : '');
  if (inlineSource) {
    const decoded = decodeBase64ToBytes(inlineSource);
    if (decoded?.bytes?.byteLength) {
      return {
        payload: decoded.bytes,
        size: decoded.bytes.byteLength,
        contentType: mimeType || decoded.mimeType || inferMimeTypeFromUri(uri) || 'image/jpeg',
      };
    }
  }

  if (typeof readFileBytes === 'function') {
    try {
      const bytes = await readFileBytes(uri);
      if (bytes && bytes.byteLength > 0) {
        return {
          payload: bytes,
          size: bytes.byteLength,
          contentType: mimeType || inferMimeTypeFromUri(uri),
        };
      }
    } catch (cause) {
      if (cause?.code === 'OCR_UNAVAILABLE') throw cause;
    }
  } else if (fetchImpl === globalThis.fetch && /^(?:file|content):/i.test(uri)) {
    const bytes = await readExpoFileBytes(uri);
    if (bytes && bytes.byteLength > 0) {
      return {
        payload: bytes,
        size: bytes.byteLength,
        contentType: mimeType || inferMimeTypeFromUri(uri),
      };
    }
  }

  if (typeof fetchImpl !== 'function') throw fallbackError;
  let response;
  try {
    response = await fetchImpl(uri);
    if (response?.ok === false) throw fallbackError;
    if (typeof response?.arrayBuffer === 'function') {
      const buffer = await response.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      return {
        payload: bytes,
        size: bytes.byteLength,
        contentType: mimeType || response.headers?.get?.('content-type') || inferMimeTypeFromUri(uri),
      };
    }
    if (typeof response?.blob === 'function') {
      const blob = await response.blob();
      return {
        payload: blob,
        size: blob?.size || 0,
        contentType: mimeType || blob?.type || inferMimeTypeFromUri(uri),
      };
    }
    throw fallbackError;
  } catch (cause) {
    if (cause?.code === 'OCR_UNAVAILABLE') throw cause;
    throw fallbackError;
  }
}

async function recognizeViaServer(uri, { base64, mimeType, readFileBytes, fetchImpl = globalThis.fetch, requestLabelOcr, fallbackError } = {}) {
  const { payload, size, contentType } = await resolveServerImagePayload(uri, {
    base64,
    mimeType,
    readFileBytes,
    fetchImpl,
    fallbackError,
  });
  if (!payload || !size) throw fallbackError;
  if (size > MAX_LABEL_SOURCE_BYTES) {
    const error = new Error('Ảnh vượt quá giới hạn 8 MB. Hãy chụp gần hơn hoặc chọn ảnh nhỏ hơn.');
    error.code = 'LABEL_IMAGE_TOO_LARGE';
    throw error;
  }
  let recognizeFn = requestLabelOcr;
  if (typeof recognizeFn !== 'function') {
    try {
      recognizeFn = loadDefaultApiClient()?.recognizeMyNutritionLabelImage;
    } catch {
      throw fallbackError;
    }
  }
  if (typeof recognizeFn !== 'function') throw fallbackError;
  let remote;
  try {
    remote = await recognizeFn(payload, contentType || '');
  } catch (cause) {
    if (shouldFallbackToUnavailableError(cause)) throw fallbackError;
    throw cause;
  }
  if (remote?.label && typeof remote.label === 'object') {
    return {
      ...normalizeExtractedLabelPayload(remote.label),
      extractedAt: remote.extractedAt || new Date().toISOString(),
    };
  }
  if (typeof remote?.text !== 'string') {
    throw new Error('Máy chủ không trích xuất được nội dung ảnh nhãn.');
  }
  return {
    ...parseNutritionLabel(remote.text, { blocks: Array.isArray(remote.blocks) ? remote.blocks : [] }),
    extractedAt: remote.extractedAt || new Date().toISOString(),
  };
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

async function recognizeOnDevice(uri, loadVision) {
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

export async function recognizeNutritionLabelImage(uri, { base64, mimeType, readFileBytes, loadVision = loadDefaultVisionModule, fetchImpl = globalThis.fetch, requestLabelOcr } = {}) {
  if (typeof uri !== 'string' || !uri.trim()) throw new Error('Không đọc được đường dẫn ảnh trên thiết bị.');
  const serverUnavailable = createOcrUnavailableError(
    'Bản cài đặt này chưa bật nhận diện văn bản. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.',
  );
  let serverError = null;
  try {
    return await recognizeViaServer(uri, {
      base64,
      mimeType,
      readFileBytes,
      fetchImpl,
      requestLabelOcr,
      fallbackError: serverUnavailable,
    });
  } catch (error) {
    if (error?.code === 'LABEL_IMAGE_TOO_LARGE') throw error;
    serverError = error;
  }
  try {
    return await recognizeOnDevice(uri, loadVision);
  } catch (deviceError) {
    if (deviceError?.code === 'OCR_UNAVAILABLE' && serverError && serverError.code !== 'OCR_UNAVAILABLE') {
      throw serverError;
    }
    throw deviceError;
  }
}

export {
  MAX_LABEL_SOURCE_BYTES,
  NUTRIENT_KEYS,
  NUTRIENT_MAX_PER_100G,
  calculateLabelPortionPreview,
  parseLabelDecimalInput,
  parseNutritionLabel,
};
