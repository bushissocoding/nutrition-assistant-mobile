const { createHash } = require('node:crypto');
const { HealthRecordError } = require('../repositories/health-record-repository');
const { OPENAI_RESPONSES_URL, buildGeminiGenerateUrl } = require('./assistant-provider');
const {
  buildGeminiThinkingConfig,
  fetchAiWithRetry,
  parseJsonObjectFromText,
  stripCodeFences,
} = require('./ai-upstream-fetch');

const MAX_LAB_RESULTS = 50;
const MAX_RAW_RESPONSE_LENGTH = 32_000;
const REDUCE_REASON_PATTERN = /(?:giảm|hạn chế|cắt giảm|kiểm soát thấp|tránh dư|hạ thấp)/i;
const RAISE_REASON_PATTERN = /(?:tăng lên|tăng thêm|quá thấp|thiếu hụt|nới lỏng|nới rộng|nâng mức|bổ sung thêm|cải thiện|bình thường|ổn định|khôi phục|điều chỉnh tăng)/i;
const INCREASE_REASON_PATTERN = /(?:tăng cường|tăng lượng|bổ sung thêm|nâng mức)/i;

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
  '3. PHÂN TÍCH MỚI HOÀN TOÀN TỪ ĐẦU CHO PHIẾU XÉT NGHIỆM NÀY:',
  '   - Hãy đánh giá độc lập dựa trên kết quả phiếu xét nghiệm máu này kết hợp với thông tin hồ sơ (tuổi, giới tính, chiều cao, cân nặng, mức vận động, bệnh lý) và định mức QĐ 2879 (hospitalDietReference nếu có).',
  '   - CHỈ đưa vào "changes" những dưỡng chất thực sự cần đặt ràng buộc dựa trên phiếu xét nghiệm máu này (ví dụ: Glucose/HbA1c cao -> carbohydrateG, energyKcal, fiberG; Cholesterol/Triglyceride/LDL cao -> fatG, energyKcal, fiberG; Creatinine/Ure cao -> proteinG, sodiumMg; Natri/Huyết áp cao -> sodiumMg).',
  '   - Dưỡng chất nào phiếu xét nghiệm này KHÔNG có căn cứ cần giới hạn thì KHÔNG đưa vào "changes".',
  '   - Nếu tất cả các chỉ số máu đều bình thường và không cần đặt ràng buộc riêng nào, trả "changes": [].',
  '4. TUÂN THỦ KHOẢNG THAM KHẢO QĐ 2879 (hospitalDietReference.ranges) VÀ TRÁNH ĐỀ XUẤT TRÙNG LẶP:',
  '   - Nếu hospitalDietReference.ranges có định mức cho một dưỡng chất (ví dụ energyKcal: 3090–3260 kcal), mọi đề xuất "after" cho dưỡng chất đó BẮT BUỘC phải nằm BÊN TRONG khoảng tham khảo đó (ví dụ thu hẹp thành 3090–3100 kcal hoặc 3090–3150 kcal), KHÔNG được đề xuất giá trị vượt ra ngoài khoảng tham khảo.',
  '   - KHÔNG đề xuất thay đổi nếu mức đề xuất gần như giống hệt hoặc không chênh lệch đáng kể so với chỉ số tham khảo QĐ 2879 (ví dụ chỉ số cố định Natri đã là < 2000 mg thì KHÔNG đề xuất ≤ 2000 mg hay ≤ 1999 mg; chỉ đề xuất khi thực sự cần siết chặt hơn rõ rệt như ≤ 1500 mg).',
  '5. Mỗi mục trong "changes" phải có "after" chứa "min" và/hoặc "max" là số nguyên không âm hợp lệ (min <= max), kèm "reason" ngắn gọn, rõ ràng bằng tiếng Việt nêu cụ thể chỉ số xét nghiệm liên quan, và "relatedMarkers" là mảng tên chỉ số xét nghiệm liên quan.',
  '6. Trả về đúng một đối tượng JSON theo cấu trúc:',
  '{"summary": string, "changes": [{"nutrient": "energyKcal"|"proteinG"|"carbohydrateG"|"fatG"|"fiberG"|"sodiumMg", "after": {"min"?: number, "max"?: number}, "reason": string, "relatedMarkers": [string]}]}',
].join('\n');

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

function extractDietReferenceRanges(dietBaseline) {
  const source = dietBaseline?.ranges;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return {};
  const normalized = {};
  for (const key of SUPPORTED_NUTRIENT_KEYS) {
    const range = normalizeExistingRange(source[key]);
    if (range && (range.min === undefined || range.max === undefined || range.min <= range.max)) {
      normalized[key] = range;
    }
  }
  return normalized;
}

function constrainRangeToReference(after, ref) {
  if (!after || !ref) return after;
  const hasRefMin = ref.min !== undefined;
  const hasRefMax = ref.max !== undefined;
  let min = after.min;
  let max = after.max;

  if (hasRefMin && hasRefMax) {
    const clampedMin = min !== undefined ? Math.min(ref.max, Math.max(ref.min, min)) : ref.min;
    const clampedMax = max !== undefined ? Math.min(ref.max, Math.max(ref.min, max)) : ref.max;
    if (clampedMin > clampedMax) return null;
    return { min: clampedMin, max: clampedMax };
  }

  if (hasRefMax) {
    const clampedMax = max !== undefined ? Math.min(ref.max, max) : ref.max;
    if (min !== undefined && min > clampedMax) return null;
    return { ...(min !== undefined ? { min } : {}), max: clampedMax };
  }

  if (hasRefMin) {
    const clampedMin = min !== undefined ? Math.max(ref.min, min) : ref.min;
    if (max !== undefined && max < clampedMin) return null;
    return { min: clampedMin, ...(max !== undefined ? { max } : {}) };
  }

  return after;
}

function isEquivalentToReference(after, ref) {
  if (!after || !ref) return false;
  if (sameRange(after, ref)) return true;

  const hasRefMin = ref.min !== undefined;
  const hasRefMax = ref.max !== undefined;
  const hasAfterMin = after.min !== undefined;
  const hasAfterMax = after.max !== undefined;

  if (hasRefMin && hasRefMax && hasAfterMin && hasAfterMax) {
    return Math.abs(after.min - ref.min) <= 1 && Math.abs(after.max - ref.max) <= 1;
  }
  if (!hasRefMin && hasRefMax && !hasAfterMin && hasAfterMax) {
    const tolerance = Math.max(1, Math.round(ref.max * 0.01));
    return Math.abs(ref.max - after.max) <= tolerance;
  }
  if (hasRefMin && !hasRefMax && hasAfterMin && !hasAfterMax) {
    const tolerance = Math.max(1, Math.round(ref.min * 0.01));
    return Math.abs(ref.min - after.min) <= tolerance;
  }
  return false;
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

function computeEvidenceFingerprint({ results = [], profile = null } = {}) {
  const canonicalResults = (Array.isArray(results) ? results : [])
    .map(item => ({
      name: String(item?.name || '').trim().toLocaleLowerCase('vi'),
      value: String(item?.value || '').trim().replace(',', '.'),
      unit: String(item?.unit || '').trim().toLocaleLowerCase('vi'),
      referenceRange: String(item?.referenceRange || '').trim().replace(',', '.'),
    }))
    .sort((a, b) => (a.name.localeCompare(b.name) || a.value.localeCompare(b.value)));

  const canonicalProfile = {
    gender: profile?.gender || 'unspecified',
    age: Number.isFinite(Number(profile?.age)) ? Number(profile.age) : null,
    heightCm: Number.isFinite(Number(profile?.heightCm ?? profile?.height_cm)) ? Number(profile.heightCm ?? profile.height_cm) : null,
    weightKg: Number.isFinite(Number(profile?.weightKg ?? profile?.weight_kg)) ? Number(profile.weightKg ?? profile.weight_kg) : null,
    activityLevel: profile?.activityLevel || profile?.activity_level || 'moderate',
    conditionType: profile?.conditionType || profile?.condition_type || 'unspecified',
    hospitalDietCode: profile?.hospitalDietCode || profile?.hospital_diet_code || null,
  };

  return createHash('sha256')
    .update(JSON.stringify({ results: canonicalResults, profile: canonicalProfile }))
    .digest('hex');
}

function isDirectionallyContradictory(before, after, reason) {
  if (!before || !after || typeof reason !== 'string') return false;
  if (before.max !== undefined && after.max !== undefined && after.max > before.max) {
    if (REDUCE_REASON_PATTERN.test(reason) && !RAISE_REASON_PATTERN.test(reason)) {
      return true;
    }
  }
  if (before.min !== undefined && after.min !== undefined && after.min < before.min) {
    if (INCREASE_REASON_PATTERN.test(reason) && !REDUCE_REASON_PATTERN.test(reason)) {
      return true;
    }
  }
  return false;
}

function buildAnalysisUserPrompt({ results, profile, dietBaseline = null }) {
  const profileContext = profile ? {
    mode: profile.mode || 'healthy',
    gender: profile.gender || 'unspecified',
    age: Number.isFinite(Number(profile.age)) ? Number(profile.age) : null,
    heightCm: Number.isFinite(Number(profile.heightCm ?? profile.height_cm)) ? Number(profile.heightCm ?? profile.height_cm) : null,
    weightKg: Number.isFinite(Number(profile.weightKg ?? profile.weight_kg)) ? Number(profile.weightKg ?? profile.weight_kg) : null,
    activityLevel: profile.activityLevel || profile.activity_level || 'moderate',
    conditionType: profile.conditionType || profile.condition_type || 'unspecified',
    hospitalDietCode: profile.hospitalDietCode || profile.hospital_diet_code || null,
  } : {};

  return JSON.stringify({
    bloodTestResults: results,
    nutritionProfile: profileContext,
    ...(dietBaseline ? { hospitalDietReference: dietBaseline } : {}),
  });
}

function normalizeAnalysisResponse(rawJsonText, profile, { evidenceFingerprint = null, dietBaseline = null } = {}) {
  let parsed;
  try {
    parsed = parseJsonObjectFromText(rawJsonText);
  } catch {
    throw new HealthRecordError('AI trả về định dạng phân tích không hợp lệ. Hãy thử lại.', 503, 'LAB_NUTRITION_ANALYSIS_INVALID_RESPONSE');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HealthRecordError('AI trả về định dạng phân tích không hợp lệ. Hãy thử lại.', 503, 'LAB_NUTRITION_ANALYSIS_INVALID_RESPONSE');
  }

  const currentHardLimits = extractCurrentHardLimits(profile);
  const referenceRanges = extractDietReferenceRanges(dietBaseline);
  const rawChanges = Array.isArray(parsed.changes) ? parsed.changes : [];
  const seen = new Set();
  const changes = [];
  const proposedHardLimits = {};

  for (const item of rawChanges) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const nutrient = typeof item.nutrient === 'string' ? item.nutrient.trim() : '';
    if (!SUPPORTED_NUTRIENTS[nutrient] || seen.has(nutrient)) continue;
    const spec = SUPPORTED_NUTRIENTS[nutrient];
    const parsedAfter = normalizeLimitRange(item.after, spec);
    if (!parsedAfter) continue;
    const refRange = referenceRanges[nutrient] || null;
    const after = constrainRangeToReference(parsedAfter, refRange);
    if (!after) continue;
    if (isEquivalentToReference(after, refRange)) continue;
    const before = refRange;
    const reason = typeof item.reason === 'string' && item.reason.trim()
      ? item.reason.replace(/\s+/g, ' ').trim().slice(0, 400)
      : 'Đề xuất điều chỉnh tham khảo dựa trên kết quả xét nghiệm máu.';
    if (refRange && isDirectionallyContradictory(refRange, after, reason)) {
      continue;
    }
    seen.add(nutrient);
    proposedHardLimits[nutrient] = after;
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
  }

  const summary = changes.length === 0
    ? 'Kết quả xét nghiệm máu hiện tại không yêu cầu đặt thêm ràng buộc dinh dưỡng riêng ngoài mức mặc định.'
    : (typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.replace(/\s+/g, ' ').trim().slice(0, 1000)
      : 'AI đã phân tích kết quả xét nghiệm máu mới và đề xuất bộ ràng buộc dinh dưỡng tham khảo bên dưới.');

  return {
    summary,
    changes,
    currentHardLimits,
    proposedHardLimits,
    evidenceFingerprint,
    hasNewEvidence: true,
    applied: false,
    disclaimer: NON_CLINICAL_DISCLAIMER,
    analyzedAt: new Date().toISOString(),
  };
}

function createLabNutritionAnalyzer({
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
    async analyze({ results, profile = null, lastConfirmedFingerprint = null, dietBaseline = null } = {}) {
      const normalizedResults = normalizeLabResultsInput(results);
      const currentHardLimits = extractCurrentHardLimits(profile);
      const evidenceFingerprint = computeEvidenceFingerprint({ results: normalizedResults, profile });

      if (
        typeof lastConfirmedFingerprint === 'string'
        && lastConfirmedFingerprint.trim() === evidenceFingerprint
        && Object.keys(currentHardLimits).length > 0
      ) {
        return {
          summary: 'Kết quả xét nghiệm máu và thông tin hồ sơ hiện tại đã được phân tích và áp dụng trước đó. Chưa có căn cứ mới nên giữ nguyên các ràng buộc dinh dưỡng hiện tại.',
          changes: [],
          currentHardLimits,
          proposedHardLimits: currentHardLimits,
          evidenceFingerprint,
          hasNewEvidence: false,
          applied: false,
          disclaimer: NON_CLINICAL_DISCLAIMER,
          analyzedAt: new Date().toISOString(),
        };
      }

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

      const userPrompt = buildAnalysisUserPrompt({ results: normalizedResults, profile, dietBaseline });
      const headers = isGemini
        ? { 'x-goog-api-key': config.apiKey, 'content-type': 'application/json' }
        : { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' };
      const payload = isGemini
        ? {
            system_instruction: { parts: [{ text: LAB_NUTRITION_ANALYSIS_INSTRUCTIONS }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0,
              maxOutputTokens: 2048,
              ...buildGeminiThinkingConfig(config.model),
            },
          }
        : {
            model: config.model,
            instructions: LAB_NUTRITION_ANALYSIS_INSTRUCTIONS,
            store: false,
            temperature: 0,
            max_output_tokens: 1800,
            text: { format: { type: 'json_object' } },
            input: [{ role: 'user', content: [{ type: 'input_text', text: userPrompt }] }],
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
        serviceLabel: 'lab_nutrition_analyzer',
      });
      if (!upstream.ok) {
        if (upstream.kind === 'rate_limit') {
          throw new HealthRecordError('Hệ thống AI đang quá tải hoặc tạm chạm giới hạn lượt gọi. Hãy đợi vài giây rồi nhấn Thử phân tích lại.', 503, 'LAB_NUTRITION_ANALYSIS_RATE_LIMITED');
        }
        if (upstream.kind === 'auth') {
          throw new HealthRecordError('Khóa API AI trên máy chủ không hợp lệ hoặc đã hết hạn. Hãy kiểm tra lại server/.env.', 503, 'LAB_NUTRITION_ANALYSIS_UNAVAILABLE');
        }
        if (upstream.kind === 'timeout') {
          throw new HealthRecordError('Phân tích AI quá thời gian chờ. Hãy nhấn Thử phân tích lại.', 503, 'LAB_NUTRITION_ANALYSIS_TIMEOUT');
        }
        throw new HealthRecordError('Dịch vụ AI phân tích xét nghiệm tạm thời không phản hồi. Hãy thử lại sau.', 503, 'LAB_NUTRITION_ANALYSIS_UNAVAILABLE');
      }
      const response = upstream.response;

      let body;
      try {
        body = await response.json();
      } catch {
        throw new HealthRecordError('AI trả về dữ liệu không đọc được.', 503, 'LAB_NUTRITION_ANALYSIS_INVALID_RESPONSE');
      }

      const rawJsonText = isGemini ? extractRawGeminiJson(body) : extractRawOpenAiJson(body);
      return normalizeAnalysisResponse(rawJsonText, profile, { evidenceFingerprint, dietBaseline });
    },
  };
}

module.exports = {
  LAB_NUTRITION_ANALYSIS_INSTRUCTIONS,
  NON_CLINICAL_DISCLAIMER,
  SUPPORTED_NUTRIENTS,
  SUPPORTED_NUTRIENT_KEYS,
  buildAnalysisUserPrompt,
  computeEvidenceFingerprint,
  constrainRangeToReference,
  createLabNutritionAnalyzer,
  isDirectionallyContradictory,
  isEquivalentToReference,
  normalizeAnalysisResponse,
  normalizeLabResultsInput,
};
