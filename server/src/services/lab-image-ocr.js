const { HealthRecordError, isValidImageBytes } = require('../repositories/health-record-repository');
const { OPENAI_RESPONSES_URL, buildGeminiGenerateUrl } = require('./assistant-provider');
const {
  buildGeminiThinkingConfig,
  fetchAiWithRetry,
  parseJsonObjectFromText,
  stripCodeFences,
} = require('./ai-upstream-fetch');

const MAX_EXTRACTED_CANDIDATES = 50;
const MAX_RAW_RESPONSE_LENGTH = 32_000;

const METADATA_FIELD_PATTERN = /^(?:date|ngày|time|giờ|patient|bệnh\s*nhân|họ\s*(?:và\s*)?tên|full\s*name|năm\s*sinh|ngày\s*sinh|dob|tuổi|age|giới(?:\s*tính)?|sex|gender|địa\s*chỉ|address|điện\s*thoại|sđt|phone|tel|mã\s*(?:bn|bệnh\s*nhân|hồ\s*sơ|phiếu|y\s*tế|xét\s*nghiệm)|số\s*(?:phiếu|hồ\s*sơ|thứ\s*tự)|sid|pid|id|barcode|stt|khoa|phòng|giường|bác\s*sĩ|chẩn\s*đoán|phòng\s*khám|bệnh\s*viện)(?:\s*[:=.\-/]|\s|$)/i;

const LAB_IMAGE_OCR_INSTRUCTIONS = [
  'Bạn là bộ số hóa OCR nguyên văn cho phiếu kết quả xét nghiệm máu / xét nghiệm y khoa.',
  'NHIỆM VỤ DUY NHẤT: Đọc ảnh phiếu xét nghiệm và trích xuất nguyên văn các dòng chỉ số trong bảng kết quả thành JSON.',
  'QUY TẮC BẮT BUỘC:',
  '1. KHÔNG chẩn đoán bệnh, KHÔNG nhận xét cao/thấp/bất thường, KHÔNG giải thích lâm sàng và KHÔNG suy đoán giá trị không in rõ trên giấy.',
  '2. TUYỆT ĐỐI KHÔNG trích xuất thông tin định danh cá nhân (họ tên bệnh nhân, tuổi, giới tính, địa chỉ, số điện thoại, mã bệnh nhân, tên bác sĩ, tên phòng khám/bệnh viện).',
  '3. Chỉ trả về đúng một đối tượng JSON theo cấu trúc: {"suggestedTitle": string | null, "suggestedDate": "YYYY-MM-DD" | null, "candidates": [{"name": string, "value": string, "unit": string, "referenceRange": string}]}.',
  '4. suggestedTitle: tiêu đề loại phiếu xét nghiệm in trên giấy (ví dụ "Phiếu kết quả xét nghiệm máu", "Tổng phân tích tế bào máu"), hoặc null nếu không rõ.',
  '5. suggestedDate: ngày lấy mẫu / ngày xét nghiệm đổi sang định dạng YYYY-MM-DD (ví dụ "20/10/2023" -> "2023-10-20"), bỏ qua ngày sinh/năm sinh; trả null nếu không có.',
  '6. Mỗi phần tử trong candidates tương ứng một dòng chỉ số xét nghiệm đọc được rõ ràng: name là tên xét nghiệm (ví dụ "WBC", "Glucose"), value là kết quả in trên giấy không kèm ký hiệu H/L/*, unit là đơn vị (ví dụ "K/µL", "mg/dL", hoặc "" nếu trống), referenceRange là trị số bình thường/khoảng tham chiếu bỏ ngoặc vuông/tròn bao ngoài (ví dụ "4.0-10.0", "<200", hoặc "" nếu ký tự bị lỗi không đọc được).',
  '7. Nếu ảnh không phải phiếu xét nghiệm hoặc không đọc được dòng chỉ số nào, trả {"suggestedTitle": null, "suggestedDate": null, "candidates": []}.',
].join('\n');

const LAB_IMAGE_OCR_USER_PROMPT = 'Trích xuất nguyên văn bảng chỉ số xét nghiệm trong ảnh sang JSON đúng cấu trúc đã quy định.';

function extractRawGeminiJson(body) {
  const parts = body?.candidates?.[0]?.content?.parts;
  const chunks = [];
  for (const part of Array.isArray(parts) ? parts : []) {
    if (part?.thought === true) continue;
    if (typeof part?.text === 'string') chunks.push(part.text);
  }
  const text = chunks.join('\n').trim();
  if (!text || text.length > MAX_RAW_RESPONSE_LENGTH) {
    throw new HealthRecordError('Máy chủ chưa đọc được nội dung chỉ số từ ảnh. Hãy thử chụp rõ hơn.', 503, 'HEALTH_RECORD_OCR_INVALID_RESPONSE');
  }
  return text;
}

function extractRawOpenAiJson(body) {
  if (typeof body?.output_text === 'string' && body.output_text.trim()) {
    const text = body.output_text.trim();
    if (text.length <= MAX_RAW_RESPONSE_LENGTH) return text;
  }
  const chunks = [];
  for (const item of Array.isArray(body?.output) ? body.output : []) {
    if (item?.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part?.type === 'output_text' && typeof part.text === 'string') chunks.push(part.text);
    }
  }
  const text = chunks.join('\n').trim();
  if (!text || text.length > MAX_RAW_RESPONSE_LENGTH) {
    throw new HealthRecordError('Máy chủ chưa đọc được nội dung chỉ số từ ảnh. Hãy thử chụp rõ hơn.', 503, 'HEALTH_RECORD_OCR_INVALID_RESPONSE');
  }
  return text;
}

function isValidIsoDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const parsed = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(iso);
}

function normalizeSuggestedDate(rawDate) {
  if (typeof rawDate !== 'string') return null;
  const value = rawDate.trim();
  if (!value) return null;
  const isoMatch = /^(20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])$/.exec(value);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (isValidIsoDate(year, month, day)) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const dmyMatch = /^(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20\d{2})$/.exec(value);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (isValidIsoDate(year, month, day)) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return null;
}

function normalizeSuggestedTitle(rawTitle) {
  if (typeof rawTitle !== 'string') return null;
  const cleaned = rawTitle.replace(/\s+/g, ' ').trim();
  if (!cleaned || METADATA_FIELD_PATTERN.test(cleaned)) return null;
  return cleaned.slice(0, 120);
}

function normalizeReferenceRange(rawRange) {
  if (typeof rawRange !== 'string') return '';
  let cleaned = rawRange.replace(/\s+/g, ' ').trim();
  if ((cleaned.startsWith('[') && cleaned.endsWith(']')) || (cleaned.startsWith('(') && cleaned.endsWith(')'))) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned || !/\d/.test(cleaned) || /[@#$^*!?\\|`~]/.test(cleaned)) return '';
  const intervalMatch = /^([-+]?\d+(?:[.,]\d+)?)\s*(?:-|–|—|~|to|đến)\s*([-+]?\d+(?:[.,]\d+)?)$/i.exec(cleaned);
  if (intervalMatch) {
    return `${intervalMatch[1].replace(',', '.')}–${intervalMatch[2].replace(',', '.')}`.slice(0, 80);
  }
  const compMatch = /^(<=|>=|<|>|≤|≥)\s*([-+]?\d+(?:[.,]\d+)?)$/.exec(cleaned);
  if (compMatch) {
    const op = compMatch[1] === '≤' ? '<=' : compMatch[1] === '≥' ? '>=' : compMatch[1];
    return `${op} ${compMatch[2].replace(',', '.')}`.slice(0, 80);
  }
  return cleaned.slice(0, 80);
}

function normalizeExtractedReport(rawJsonText) {
  let parsed;
  try {
    parsed = parseJsonObjectFromText(rawJsonText);
  } catch {
    throw new HealthRecordError('Máy chủ chưa đọc được định dạng kết quả từ ảnh. Hãy thử lại.', 503, 'HEALTH_RECORD_OCR_INVALID_RESPONSE');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HealthRecordError('Máy chủ chưa đọc được định dạng kết quả từ ảnh. Hãy thử lại.', 503, 'HEALTH_RECORD_OCR_INVALID_RESPONSE');
  }

  const rawItems = Array.isArray(parsed.candidates)
    ? parsed.candidates
    : Array.isArray(parsed.results)
      ? parsed.results
      : [];

  const candidates = [];
  for (const item of rawItems) {
    if (candidates.length >= MAX_EXTRACTED_CANDIDATES) break;
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const name = typeof item.name === 'string' ? item.name.replace(/\s+/g, ' ').trim() : '';
    const rawValue = typeof item.value === 'string' || typeof item.value === 'number' ? String(item.value).replace(/\s+/g, ' ').trim() : '';
    if (!name || !rawValue || !/\p{L}/u.test(name) || METADATA_FIELD_PATTERN.test(name)) continue;
    const unit = typeof item.unit === 'string' ? item.unit.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    const referenceRange = normalizeReferenceRange(item.referenceRange);
    candidates.push({
      id: `ocr-${candidates.length + 1}`,
      name: name.slice(0, 100),
      value: rawValue.slice(0, 100),
      unit,
      referenceRange,
      confirmed: false,
    });
  }

  return {
    candidates,
    suggestedTitle: normalizeSuggestedTitle(parsed.suggestedTitle ?? parsed.title),
    suggestedDate: normalizeSuggestedDate(parsed.suggestedDate ?? parsed.sourceDate),
  };
}

function createLabImageOcrService({
  config,
  fetchImpl = globalThis.fetch,
  timeoutMs = 30_000,
  maxRetries = 2,
  retryDelayMs = 800,
  sleepImpl,
} = {}) {
  const providerName = config?.provider || 'openai';
  const configured = Boolean(config?.apiKey && config?.model && ['gemini', 'openai'].includes(providerName));

  return {
    configured,
    provider: configured ? providerName : null,
    async extractFromImage({ bytes, mimeType } = {}) {
      if (!isValidImageBytes(bytes, mimeType)) {
        throw new HealthRecordError('Ảnh phải là JPEG hoặc PNG hợp lệ, tối đa 8 MB.', 400, 'INVALID_HEALTH_RECORD_SOURCE');
      }
      if (!configured || typeof fetchImpl !== 'function') {
        throw new HealthRecordError('Tính năng đọc ảnh xét nghiệm trên máy chủ chưa được cấu hình.', 503, 'HEALTH_RECORD_OCR_UNAVAILABLE');
      }

      const base64Image = bytes.toString('base64');
      const isGemini = providerName === 'gemini';
      let url;
      try {
        url = isGemini ? buildGeminiGenerateUrl(config.model) : OPENAI_RESPONSES_URL;
      } catch {
        throw new HealthRecordError('Cấu hình mô hình đọc ảnh xét nghiệm không hợp lệ.', 503, 'HEALTH_RECORD_OCR_UNAVAILABLE');
      }
      const headers = isGemini
        ? { 'x-goog-api-key': config.apiKey, 'content-type': 'application/json' }
        : { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' };
      const payload = isGemini
        ? {
            system_instruction: { parts: [{ text: LAB_IMAGE_OCR_INSTRUCTIONS }] },
            contents: [{
              role: 'user',
              parts: [
                { inline_data: { mime_type: mimeType, data: base64Image } },
                { text: LAB_IMAGE_OCR_USER_PROMPT },
              ],
            }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.1,
              maxOutputTokens: 4096,
              ...buildGeminiThinkingConfig(config.model),
            },
          }
        : {
            model: config.model,
            instructions: LAB_IMAGE_OCR_INSTRUCTIONS,
            store: false,
            max_output_tokens: 3000,
            text: { format: { type: 'json_object' } },
            input: [{
              role: 'user',
              content: [
                { type: 'input_image', image_url: `data:${mimeType};base64,${base64Image}` },
                { type: 'input_text', text: LAB_IMAGE_OCR_USER_PROMPT },
              ],
            }],
          };

      const upstream = await fetchAiWithRetry({
        fetchImpl,
        url,
        headers,
        payload,
        timeoutMs,
        maxRetries,
        retryDelayMs,
        sleepImpl,
        serviceLabel: 'lab_image_ocr',
      });
      if (!upstream.ok) {
        if (upstream.kind === 'rate_limit') {
          throw new HealthRecordError('Hệ thống AI đang quá tải hoặc tạm chạm giới hạn lượt gọi. Hãy đợi vài giây rồi nhấn Thử nhận diện lại.', 503, 'HEALTH_RECORD_OCR_RATE_LIMITED');
        }
        if (upstream.kind === 'auth') {
          throw new HealthRecordError('Khóa API AI trên máy chủ không hợp lệ hoặc đã hết hạn. Hãy kiểm tra lại server/.env.', 503, 'HEALTH_RECORD_OCR_UNAVAILABLE');
        }
        if (upstream.kind === 'timeout') {
          throw new HealthRecordError('Nhận diện ảnh quá thời gian chờ. Hãy thử lại hoặc chọn ảnh rõ, nhẹ hơn.', 503, 'HEALTH_RECORD_OCR_TIMEOUT');
        }
        throw new HealthRecordError('Không thể nhận diện ảnh xét nghiệm lúc này. Hãy thử lại sau.', 503, 'HEALTH_RECORD_OCR_UNAVAILABLE');
      }
      const response = upstream.response;
      let body;
      try {
        body = await response.json();
      } catch {
        throw new HealthRecordError('Máy chủ nhận diện ảnh trả về dữ liệu không hợp lệ.', 503, 'HEALTH_RECORD_OCR_INVALID_RESPONSE');
      }

      const rawJsonText = isGemini ? extractRawGeminiJson(body) : extractRawOpenAiJson(body);
      const report = normalizeExtractedReport(rawJsonText);
      return {
        ...report,
        extractedAt: new Date().toISOString(),
      };
    },
  };
}

module.exports = {
  LAB_IMAGE_OCR_INSTRUCTIONS,
  MAX_EXTRACTED_CANDIDATES,
  createLabImageOcrService,
  normalizeExtractedReport,
  normalizeReferenceRange,
  normalizeSuggestedDate,
};
