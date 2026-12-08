import {
  COMMON_BLOOD_TEST_PRESETS,
  MAX_RECORD_SOURCE_BYTES,
  cleanRecordTitleFromFileName,
  parseLabCandidates,
  parseLabReport,
  validateHealthRecordCandidates,
} from './health-record-ocr.cjs';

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
      'Bản cài đặt này chưa bật nhận diện văn bản. Hãy cài bản ứng dụng có hỗ trợ OCR.',
    );
  }
  return require('expo-ai-kit');
}

export async function recognizeLabImage(uri, { loadVision = loadDefaultVisionModule } = {}) {
  if (typeof uri !== 'string' || !uri) throw new Error('Không đọc được đường dẫn ảnh trên thiết bị.');
  let vision;
  try {
    vision = loadVision();
  } catch (cause) {
    if (cause?.code === 'OCR_UNAVAILABLE') throw cause;
    throw createOcrUnavailableError(
      'Bản cài đặt này chưa bật nhận diện văn bản. Hãy cài bản ứng dụng có hỗ trợ OCR.',
      cause,
    );
  }
  const { getVisionAvailability, prepareVision, recognizeText } = vision || {};
  if (typeof getVisionAvailability !== 'function' || typeof prepareVision !== 'function' || typeof recognizeText !== 'function') {
    throw createOcrUnavailableError('Bản cài đặt này chưa bật nhận diện văn bản. Hãy cài bản ứng dụng có hỗ trợ OCR.');
  }
  const availability = await getVisionAvailability();
  const capability = availability?.textRecognition;
  if (capability?.status === 'unavailable') {
    throw createOcrUnavailableError(
      capability.reason === 'not-enabled'
        ? 'Bản cài đặt này chưa bật nhận diện văn bản. Hãy cài bản ứng dụng có hỗ trợ OCR.'
        : 'Thiết bị hiện không hỗ trợ nhận diện văn bản ngoại tuyến.',
    );
  }
  await prepareVision({ features: ['text-recognition'] });
  const recognized = await recognizeText({ uri }, { recognitionLevel: 'accurate', minTextHeight: 0.008 });
  if (typeof recognized?.text !== 'string') throw new Error('Thiết bị không trích xuất được nội dung ảnh.');
  const report = parseLabReport(recognized.text, { blocks: recognized.blocks });
  return {
    ...report,
    extractedAt: new Date().toISOString(),
  };
}

export {
  COMMON_BLOOD_TEST_PRESETS,
  MAX_RECORD_SOURCE_BYTES,
  cleanRecordTitleFromFileName,
  parseLabCandidates,
  parseLabReport,
  validateHealthRecordCandidates,
};
