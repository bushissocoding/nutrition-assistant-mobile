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

function createWebOcrUnavailableError() {
  const error = new Error('Trình duyệt chưa hỗ trợ nhận diện chữ trên ảnh. Bạn có thể nhập thông tin trên nhãn bằng tay.');
  error.code = 'OCR_UNAVAILABLE';
  return error;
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

async function resolveWebImagePayload(uri, { base64, mimeType, fetchImpl, fallbackError }) {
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
  if (typeof fetchImpl !== 'function') throw fallbackError;
  try {
    const response = await fetchImpl(uri);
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

export async function recognizeNutritionLabelImage(uri, { base64, mimeType, fetchImpl = globalThis.fetch, requestLabelOcr } = {}) {
  if (typeof uri !== 'string' || !uri.trim()) throw new Error('Không đọc được đường dẫn ảnh trên thiết bị.');
  const fallbackError = createWebOcrUnavailableError();
  const { payload, size, contentType } = await resolveWebImagePayload(uri, { base64, mimeType, fetchImpl, fallbackError });
  if (!payload || !size) throw fallbackError;
  if (size > MAX_LABEL_SOURCE_BYTES) {
    throw new Error('Ảnh vượt quá giới hạn 8 MB. Hãy chọn ảnh nhỏ hơn.');
  }
  let recognizeFn = requestLabelOcr;
  if (typeof recognizeFn !== 'function') {
    try {
      recognizeFn = require('./api').api?.recognizeMyNutritionLabelImage;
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

export {
  MAX_LABEL_SOURCE_BYTES,
  NUTRIENT_KEYS,
  NUTRIENT_MAX_PER_100G,
  calculateLabelPortionPreview,
  parseLabelDecimalInput,
  parseNutritionLabel,
};
