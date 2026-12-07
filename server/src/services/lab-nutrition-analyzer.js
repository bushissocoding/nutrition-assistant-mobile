const { HealthRecordError } = require('../repositories/health-record-repository');
const { OPENAI_RESPONSES_URL, buildGeminiGenerateUrl } = require('./assistant-provider');

const MAX_LAB_RESULTS = 50;
const MAX_RAW_RESPONSE_LENGTH = 32_000;

const SUPPORTED_NUTRIENTS = Object.freeze({
  energyKcal: Object.freeze({ label: 'Năng lượng', unit: 'kcal', minBound: 500, maxBound: 5000 }),
  proteinG: Object.freeze({ label: 'Đạm (Protein)', unit: 'g', minBound: 10, maxBound: 300 }),
  carbohydrateG: Object.freeze({ label: 'Tinh bột (Glucid)', unit: 'g', minBound: 20, maxBound: 700 }),
  fatG: Object.freeze({ label: 'Chất béo (Lipid)', unit: 'g', minBound: 10, maxBound: 250 }),
  fiberG: Object.freeze({ label: 'Chất xơ', unit: 'g', minBound: 5, maxBound: 100 }),
  sodiumMg: Object.freeze({ label: 'Natri', unit: 'mg', minBound: 200, maxBound: 5000 }),
});

const SUPPORTED_NUTRIENT_KEYS = Object.freeze(Object.keys(SUPPORTED_NUTRIENTS));

const NON_CLINICAL_DISCLAIMER = 'Gợi ý điều chỉnh chỉ số dinh dưỡng từ AI chỉ mang tính tham khảo dựa trên kết quả xét nghiệm và hồ sơ bạn cung cấp, không phải chẩn đoán hay chỉ định y tế. Mọi thay đổi chỉ được áp dụng sau khi bạn xem lại và xác nhận.';

const LAB_NUTRITION_ANALYSIS_INSTRUCTIONS = [
  'Bạn là trợ lý phân tích dinh dưỡng tham khảo cho ứng dụng lập thực đơn.',
  'NHIỆM VỤ: Dựa trên các chỉ số xét nghiệm máu (tên chỉ số, giá trị, đơn vị, khoảng tham chiếu) và thông tin hồ sơ dinh dưỡng hiện tại (tuổi, giới tính, chiều cao, cân nặng, mức vận động, bệnh lý tự khai báo, giới hạn dinh dưỡng hiện có), hãy đề xuất điều chỉnh hợp lý cho các ràng buộc dinh dưỡng hằng ngày.',
  'QUY TẮC BẮT BUỘC:',
  '1. KHÔNG chẩn đoán bệnh, KHÔNG kê đơn thuốc, KHÔNG khẳng định kết luận lâm sàng. Luôn diễn đạt theo hướng gợi ý tham khảo cho chế độ ăn.',
  '2. CHỈ được đề xuất điều chỉnh trong đúng 6 khóa dưỡng chất mà bộ lập thực đơn hỗ trợ:',
  '   - "energyKcal" (kcal/ngày, hợp lệ 500–5000)',
  '   - "proteinG" (g/ngày, hợp lệ 10–300)',
  '   - "carbohydrateG" (g/ngày, hợp lệ 20–700)',
  '   - "fatG" (g/ngày, hợp lệ 10–250)',
  '   - "fiberG" (g/ngày, hợp lệ 5–100)',
  '   - "sodiumMg" (mg/ngày, hợp lệ 200–5000)',
  '3. Chỉ đưa vào danh sách "changes" những dưỡng chất thực sự cần điều chỉnh dựa trên kết quả xét nghiệm máu (ví dụ: Glucose/HbA1c cao -> điều chỉnh carbohydrateG và fiberG; Lipid/Cholesterol/Triglyceride/LDL cao -> điều chỉnh fatG và fiberG; Creatinine/Ure cao -> cân nhắc proteinG/sodiumMg; Natri/Huyết áp -> sodiumMg; thiếu máu/HGB thấp -> cân nhắc energyKcal/proteinG). Nếu các chỉ số máu đều trong khoảng tham chiếu và không cần thay đổi, trả "changes": [].',
  '4. Mỗi mục trong "changes" phải có "after" chứa "min" và/hoặc "max" là số nguyên không âm hợp lệ (min <= max), kèm "reason" ngắn gọn, rõ ràng bằng tiếng Việt nêu cụ thể chỉ số xét nghiệm liên quan, và "relatedMarkers" là mảng tên chỉ số xét nghiệm liên quan.',
  '5. Trả về đúng một đối tượng JSON theo cấu trúc:',
  '{"summary": string, "changes": [{"nutrient": "energyKcal"|"proteinG"|"carbohydrateG"|"fatG"|"fiberG"|"sodiumMg", "after": {"min"?: number, "max"?: number}, "reason": string, "relatedMarkers": [string]}]}',
].join('\n');

function stripCodeFences(rawText) {
  const trimmed = String(rawText || '').trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

function extractRawGeminiJson(body) {
  const parts = body?.candidates?.[0]?.content?.parts;
  const chunks = [];
  for (const part of Array.isArray(parts) ? parts : []) {
    if (part?.thought === true) continue;
    if (typeof part?.text === 'string') chunks.push(part.text);
  }
  const text = chunks.join('\n').trim();
  if (!text || text.length > MAX_RAW_RESPONSE_LENGTH) {
    throw new HealthRecordError('AI chưa trả về kết quả phân tích hợp lệ. Hãy thử lại sau.', 503, 'LAB_NUTRITION_ANALYSIS_INVALID_RESPONSE');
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
    throw new HealthRecordError('AI chưa trả về kết quả phân tích hợp lệ. Hãy thử lại sau.', 503, 'LAB_NUTRITION_ANALYSIS_INVALID_RESPONSE');
  }
  return text;
}

function normalizeLimitRange(rawRange, spec) {
  if (!rawRange || typeof rawRange !== 'object' || Array.isArray(rawRange)) return null;
  const result = {};
  if (rawRange.min !== undefined && rawRange.min !== null && rawRange.min !== '') {
    const minVal = Math.round(Number(rawRange.min));
    if (!Number.isFinite(minVal) || minVal < spec.minBound || minVal > spec.maxBound) return null;
    result.min = minVal;
  }
  if (rawRange.max !== undefined && rawRange.max !== null && rawRange.max !== '') {
    const maxVal = Math.round(Number(rawRange.max));
    if (!Number.isFinite(maxVal) || maxVal < spec.minBound || maxVal > spec.maxBound) return null;
    result.max = maxVal;
  }
  if (result.min === undefined && result.max === undefined) return null;
  if (result.min !== undefined && result.max !== undefined && result.min > result.max) return null;
  return result;
}

function normalizeExistingRange(rawRange) {
  if (!rawRange || typeof rawRange !== 'object' || Array.isArray(rawRange)) return null;
  const result = {};
  if (Number.isFinite(Number(rawRange.min)) && Number(rawRange.min) >= 0) result.min = Number(rawRange.min);
  if (Number.isFinite(Number(rawRange.max)) && Number(rawRange.max) >= 0) result.max = Number(rawRange.max);
  if (result.min === undefined && result.max === undefined) return null;
  return result;
}

function sameRange(left, right) {
  if (!left && !right) return true;
  if (!left || !right) return false;
  return left.min === right.min && left.max === right.max;
}

function normalizeLabResultsInput(results) {
  if (!Array.isArray(results) || results.length < 1 || results.length > MAX_LAB_RESULTS) {
    throw new HealthRecordError('Cần ít nhất 1 chỉ số xét nghiệm máu hợp lệ để AI phân tích.', 400, 'INVALID_LAB_ANALYSIS_INPUT');
  }
  return results.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new HealthRecordError('Danh sách chỉ số xét nghiệm không hợp lệ.', 400, 'INVALID_LAB_ANALYSIS_INPUT');
    }
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 100) : '';
    const value = typeof item.value === 'string' || typeof item.value === 'number'
      ? String(item.value).trim().slice(0, 100)
      : '';
    const unit = typeof item.unit === 'string' ? item.unit.trim().slice(0, 40) : '';
    const referenceRange = typeof item.referenceRange === 'string' ? item.referenceRange.trim().slice(0, 80) : '';
    if (!name || !value) {
      throw new HealthRecordError('Mỗi chỉ số xét nghiệm cần có tên và giá trị.', 400, 'INVALID_LAB_ANALYSIS_INPUT');
    }
    return { name, value, unit, referenceRange };
  });
}

function extractCurrentHardLimits(profile) {
  const source = profile?.hardLimits || profile?.hard_limits || {};
  const normalized = {};
  for (const key of SUPPORTED_NUTRIENT_KEYS) {
    const range = normalizeExistingRange(source[key]);
    if (range) normalized[key] = range;
  }
  return normalized;
}

function buildAnalysisUserPrompt({ results, profile }) {
  const currentHardLimits = extractCurrentHardLimits(profile);
  const profileContext = profile ? {
    mode: profile.mode || 'healthy',
    gender: profile.gender || 'unspecified',
    age: Number.isFinite(Number(profile.age)) ? Number(profile.age) : null,
    heightCm: Number.isFinite(Number(profile.heightCm ?? profile.height_cm)) ? Number(profile.heightCm ?? profile.height_cm) : null,
    weightKg: Number.isFinite(Number(profile.weightKg ?? profile.weight_kg)) ? Number(profile.weightKg ?? profile.weight_kg) : null,
    activityLevel: profile.activityLevel || profile.activity_level || 'moderate',
    conditionType: profile.conditionType || profile.condition_type || 'unspecified',
    hospitalDietCode: profile.hospitalDietCode || profile.hospital_diet_code || null,
    diagnosisNotes: typeof (profile.diagnosisNotes ?? profile.diagnosis_notes) === 'string'
      ? String(profile.diagnosisNotes ?? profile.diagnosis_notes).slice(0, 300)
      : '',
    currentHardLimits,
  } : { currentHardLimits };

  return JSON.stringify({
    bloodTestResults: results,
    nutritionProfile: profileContext,
  });
}

function normalizeAnalysisResponse(rawJsonText, profile) {
  let parsed;
  try {
    parsed = JSON.parse(stripCodeFences(rawJsonText));
  } catch {
    throw new HealthRecordError('AI trả về định dạng phân tích không hợp lệ. Hãy thử lại.', 503, 'LAB_NUTRITION_ANALYSIS_INVALID_RESPONSE');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HealthRecordError('AI trả về định dạng phân tích không hợp lệ. Hãy thử lại.', 503, 'LAB_NUTRITION_ANALYSIS_INVALID_RESPONSE');
  }

  const currentHardLimits = extractCurrentHardLimits(profile);
  const rawChanges = Array.isArray(parsed.changes) ? parsed.changes : [];
  const seen = new Set();
  const changes = [];
  const proposedHardLimits = { ...currentHardLimits };

  for (const item of rawChanges) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const nutrient = typeof item.nutrient === 'string' ? item.nutrient.trim() : '';
    if (!SUPPORTED_NUTRIENTS[nutrient] || seen.has(nutrient)) continue;
    const spec = SUPPORTED_NUTRIENTS[nutrient];
    const after = normalizeLimitRange(item.after, spec);
    if (!after) continue;
    const before = currentHardLimits[nutrient] || null;
    if (sameRange(before, after)) continue;
    seen.add(nutrient);
    const reason = typeof item.reason === 'string' && item.reason.trim()
      ? item.reason.replace(/\s+/g, ' ').trim().slice(0, 400)
      : 'Đề xuất điều chỉnh tham khảo dựa trên kết quả xét nghiệm máu.';
    const relatedMarkers = Array.isArray(item.relatedMarkers)
      ? item.relatedMarkers
        .filter(marker => typeof marker === 'string' && marker.trim())
        .map(marker => marker.trim().slice(0, 80))
        .slice(0, 5)
      : [];
    changes.push({
      nutrient,
      label: spec.label,
      unit: spec.unit,
      before,
      after,
      reason,
      relatedMarkers,
    });
    proposedHardLimits[nutrient] = after;
  }

  const summary = typeof parsed.summary === 'string' && parsed.summary.trim()
    ? parsed.summary.replace(/\s+/g, ' ').trim().slice(0, 1000)
    : (changes.length > 0
      ? 'AI đã phân tích kết quả xét nghiệm máu và đề xuất điều chỉnh một số ràng buộc dinh dưỡng tham khảo bên dưới.'
      : 'Các chỉ số xét nghiệm máu hiện tại chưa cho thấy nhu cầu điều chỉnh ràng buộc dinh dưỡng.');

  return {
    summary,
    changes,
    currentHardLimits,
    proposedHardLimits,
    applied: false,
    disclaimer: NON_CLINICAL_DISCLAIMER,
    analyzedAt: new Date().toISOString(),
  };
}

function createLabNutritionAnalyzer({
  config,
  fetchImpl = globalThis.fetch,
  timeoutMs = 25_000,
} = {}) {
  const providerName = config?.provider || 'openai';
  const configured = Boolean(config?.apiKey && config?.model && ['gemini', 'openai'].includes(providerName));

  return {
    configured,
    provider: configured ? providerName : null,
    async analyze({ results, profile = null } = {}) {
      const normalizedResults = normalizeLabResultsInput(results);
      if (!configured || typeof fetchImpl !== 'function') {
        throw new HealthRecordError(
          'Tính năng AI phân tích xét nghiệm máu chưa được cấu hình API key trên máy chủ (GEMINI_API_KEY/GEMINI_MODEL hoặc OPENAI_API_KEY/OPENAI_MODEL trong server/.env).',
          503,
          'LAB_NUTRITION_ANALYSIS_UNAVAILABLE',
        );
      }

      const isGemini = providerName === 'gemini';
      let url;
      try {
        url = isGemini ? buildGeminiGenerateUrl(config.model) : OPENAI_RESPONSES_URL;
      } catch {
        throw new HealthRecordError('Cấu hình mô hình AI phân tích dinh dưỡng không hợp lệ.', 503, 'LAB_NUTRITION_ANALYSIS_UNAVAILABLE');
      }

      const userPrompt = buildAnalysisUserPrompt({ results: normalizedResults, profile });
      const headers = isGemini
        ? { 'x-goog-api-key': config.apiKey, 'content-type': 'application/json' }
        : { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' };
      const payload = isGemini
        ? {
            system_instruction: { parts: [{ text: LAB_NUTRITION_ANALYSIS_INSTRUCTIONS }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.2,
              maxOutputTokens: 2048,
            },
          }
        : {
            model: config.model,
            instructions: LAB_NUTRITION_ANALYSIS_INSTRUCTIONS,
            store: false,
            max_output_tokens: 1800,
            text: { format: { type: 'json_object' } },
            input: [{ role: 'user', content: [{ type: 'input_text', text: userPrompt }] }],
          };

      let response;
      try {
        response = await fetchImpl(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new HealthRecordError('Không thể kết nối dịch vụ AI phân tích xét nghiệm lúc này. Hãy thử lại sau.', 503, 'LAB_NUTRITION_ANALYSIS_UNAVAILABLE');
      }
      if (!response?.ok) {
        throw new HealthRecordError('Dịch vụ AI phân tích xét nghiệm tạm thời không phản hồi. Hãy thử lại sau.', 503, 'LAB_NUTRITION_ANALYSIS_UNAVAILABLE');
      }

      let body;
      try {
        body = await response.json();
      } catch {
        throw new HealthRecordError('AI trả về dữ liệu không đọc được.', 503, 'LAB_NUTRITION_ANALYSIS_INVALID_RESPONSE');
      }

      const rawJsonText = isGemini ? extractRawGeminiJson(body) : extractRawOpenAiJson(body);
      return normalizeAnalysisResponse(rawJsonText, profile);
    },
  };
}

module.exports = {
  LAB_NUTRITION_ANALYSIS_INSTRUCTIONS,
  NON_CLINICAL_DISCLAIMER,
  SUPPORTED_NUTRIENTS,
  SUPPORTED_NUTRIENT_KEYS,
  buildAnalysisUserPrompt,
  createLabNutritionAnalyzer,
  normalizeAnalysisResponse,
  normalizeLabResultsInput,
};
