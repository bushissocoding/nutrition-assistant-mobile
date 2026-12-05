import {
  MAX_LABEL_SOURCE_BYTES,
  NUTRIENT_KEYS,
  NUTRIENT_MAX_PER_100G,
  calculateLabelPortionPreview,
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

export async function recognizeNutritionLabelImage(uri, { fetchImpl = globalThis.fetch, requestLabelOcr } = {}) {
  if (typeof uri !== 'string' || !uri.trim()) throw new Error('Không đọc được đường dẫn ảnh trên thiết bị.');
  const fallbackError = createWebOcrUnavailableError();
  if (typeof fetchImpl !== 'function') throw fallbackError;
  let blob;
  try {
    const response = await fetchImpl(uri);
    if (response?.ok === false) throw fallbackError;
    blob = await response.blob();
  } catch (cause) {
    if (cause?.code === 'OCR_UNAVAILABLE') throw cause;
    throw fallbackError;
  }
  if (!blob || !blob.size) throw fallbackError;
  if (blob.size > MAX_LABEL_SOURCE_BYTES) {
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
    remote = await recognizeFn(blob, blob.type || '');
  } catch (cause) {
    if (shouldFallbackToUnavailableError(cause)) throw fallbackError;
    throw cause;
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
