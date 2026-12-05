import { getVisionAvailability, prepareVision, recognizeText } from 'expo-ai-kit';
import { MAX_LABEL_SOURCE_BYTES, parseNutritionLabel } from './nutrition-label-ocr.cjs';

export async function recognizeNutritionLabelImage(uri) {
  if (typeof uri !== 'string' || !uri) throw new Error('Không đọc được đường dẫn ảnh trên thiết bị.');
  const availability = await getVisionAvailability();
  const capability = availability?.textRecognition;
  if (capability?.status === 'unavailable') {
    const error = new Error(capability.reason === 'not-enabled'
      ? 'Bản cài đặt này chưa bật nhận diện văn bản. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.'
      : 'Thiết bị hiện không hỗ trợ nhận diện văn bản ngoại tuyến. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.');
    error.code = 'OCR_UNAVAILABLE';
    throw error;
  }
  await prepareVision({ features: ['text-recognition'] });
  const recognized = await recognizeText({ uri }, { recognitionLevel: 'accurate', minTextHeight: 0.008 });
  if (typeof recognized?.text !== 'string') throw new Error('Thiết bị không trích xuất được nội dung ảnh.');
  return { ...parseNutritionLabel(recognized.text), extractedAt: new Date().toISOString() };
}

export { MAX_LABEL_SOURCE_BYTES, parseNutritionLabel };
