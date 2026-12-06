const { calculateFood } = require('./nutrition');

const CORE_NUTRIENT_SPECS = Object.freeze([
  { key: 'energyKcal', sourceKey: 'nang-luong', label: 'Năng lượng', unit: 'kcal' },
  { key: 'proteinG', sourceKey: 'chat-dam', label: 'Chất đạm', unit: 'g' },
  { key: 'fatG', sourceKey: 'chat-beo', label: 'Chất béo', unit: 'g' },
  { key: 'carbohydrateG', sourceKey: 'chat-bot-duong', label: 'Chất bột đường', unit: 'g' },
  { key: 'fiberG', sourceKey: 'xo', label: 'Chất xơ', unit: 'g' },
  { key: 'sodiumMg', sourceKey: 'natri', label: 'Natri', unit: 'mg' },
]);

const CORE_SOURCE_KEYS = new Set(CORE_NUTRIENT_SPECS.map(spec => spec.sourceKey));

const QUERY_STOPWORDS = new Set([
  'a', 'ai', 'an', 'app', 'ba', 'ban', 'bang', 'bao', 'beo', 'bi', 'biet', 'bot', 'bua',
  'ca', 'cac', 'cach', 'calo', 'can', 'canxi', 'chat', 'chi', 'cho', 'chua', 'co', 'con',
  'cong', 'cua', 'dam', 'danh', 'data', 'day', 'de', 'di', 'dinh', 'do', 'du', 'dung',
  'duoc', 'duong', 'em', 'energy', 'g', 'gam', 'gi', 'gia', 'giau', 'giup', 'goi', 'gom',
  'gram', 'hay', 'het', 'hien', 'ho', 'hoi', 'hon', 'huong', 'ich', 'it', 'kali', 'kcal',
  'kem', 'ke', 'kg', 'khac', 'khao', 'khi', 'kho', 'khoang', 'khong', 'kiem', 'ky', 'la',
  'lam', 'lieu', 'loai', 'luong', 'ma', 'may', 'mg', 'minh', 'moi', 'mon', 'mot', 'muoi',
  'muon', 'nao', 'natri', 'nau', 'nay', 'nen', 'nang', 'neu', 'ngay', 'nguyen', 'nha',
  'nhanh', 'nhat', 'nhieu', 'nhom', 'nhu', 'nhung', 'oi', 'phan', 'pho', 'protein', 'qua',
  'ra', 'rat', 'ro', 'sao', 'sat', 'so', 'su', 'tai', 'thap', 'tham', 'thanh', 'the',
  'them', 'theo', 'thi', 'thong', 'thuc', 'tien', 'tim', 'tin', 'tinh', 'toi', 'tot',
  'tra', 'tren', 'trong', 'tu', 'ung', 'uoc', 'uong', 'va', 'vai', 've', 'vi', 'vici',
  'vitamin', 'vnd', 'voi', 'xem', 'xin', 'xo', 'y',
]);

const NON_FOOD_SINGLE_WORD_PHRASES = Object.freeze({
  nhãn: ['nhãn dinh dưỡng', 'quét nhãn', 'đọc nhãn', 'nhãn thực phẩm', 'nhãn bao bì', 'nhãn hiệu', 'ghi nhãn'],
  cam: ['cam kết', 'cam đoan', 'cam chịu', 'cam thảo'],
  đào: ['đào tạo', 'đào thải'],
  lê: ['lê thê', 'pha lê'],
  na: ['na ná'],
});

const FOLLOW_UP_HINT = /\b(món đó|món này|thực phẩm đó|loại đó|như trên|vừa hỏi|còn giá|còn cách|cách nấu|công thức|nếu ăn|ăn khoảng|\d+\s*(?:g|gam|gram|kg))\b/i;
const OFF_TOPIC_QUERY_HINT = /\b(viết\s+code|lập\s*trình|thuật\s*toán|bubble\s*sort|quick\s*sort|merge\s*sort|c\+\+|python|javascript|java\b|golang|rust\b|sql\b|html\b|css\b|biết\s+bơi|có\s+mấy\s+chân|biết\s+bay\s+không)\b/i;

function normalizeExactVi(value) {
  return String(value || '')
    .normalize('NFC')
    .toLocaleLowerCase('vi')
    .replace(/[^\p{L}\p{N}\s-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeFoldedVi(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLocaleLowerCase('vi')
    .replace(/[^a-z0-9\s-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasVietnameseDiacritics(value) {
  const nfc = String(value || '').normalize('NFC');
  return normalizeFoldedVi(nfc) !== nfc.toLocaleLowerCase('vi').replace(/[^a-z0-9\s-]+/gi, ' ').replace(/\s+/g, ' ').trim();
}

function formatNumberVi(value) {
  if (!Number.isFinite(value)) return 'chưa có dữ liệu';
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

function extractRequestedGrams(message) {
  if (typeof message !== 'string') return null;
  const match = message.match(/(?:^|[^\p{L}\d])(\d{1,4}(?:[.,]\d{1,2})?)\s*(kg|g|gam|gram)\b/iu);
  if (!match) return null;
  const raw = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(raw) || raw <= 0) return null;
  const unit = match[2].toLowerCase();
  const grams = unit === 'kg' ? raw * 1000 : raw;
  if (grams <= 0 || grams > 5000 || grams === 100) return null;
  return Math.round(grams * 100) / 100;
}

function detectNutrientRankingIntent(message) {
  const folded = normalizeFoldedVi(message);
  if (!folded) return null;
  if (/\b(giau|nhieu|cao)\s+(chat\s+)?dam\b|\b(giau|nhieu)\s+protein\b/.test(folded)) {
    return { key: 'proteinG', direction: 'desc', label: 'giàu chất đạm' };
  }
  if (/\b(giau|nhieu|cao)\s+(chat\s+)?xo\b/.test(folded)) {
    return { key: 'fiberG', direction: 'desc', label: 'giàu chất xơ' };
  }
  if (/\b(it|thap|giam)\s+(calo|kcal|nang\s+luong)\b/.test(folded)) {
    return { key: 'energyKcal', direction: 'asc', label: 'năng lượng thấp' };
  }
  if (/\b(it|thap|giam)\s+(muoi|natri)\b/.test(folded)) {
    return { key: 'sodiumMg', direction: 'asc', label: 'ít natri' };
  }
  if (/\b(giau|nhieu|cao)\s+(calo|kcal|nang\s+luong)\b/.test(folded)) {
    return { key: 'energyKcal', direction: 'desc', label: 'năng lượng cao' };
  }
  return null;
}

function detectMealTemplateIntent(message) {
  const folded = normalizeFoldedVi(message);
  return /\b(thuc don mau|mau thuc don|cac bua mau|goi y thuc don trong app|thuc don trong ung dung)\b/.test(folded);
}

function stripParenthetical(text) {
  return String(text || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

function scoreFoodCandidate(candidate, queryInfo) {
  const { exactText, foldedText, exactPadded, foldedPadded, queryHasAccents, meaningfulFoldedTokens, rawUpper } = queryInfo;

  if (candidate.code && rawUpper.includes(candidate.code.toUpperCase())) {
    return 2000;
  }

  for (const variant of candidate.variants) {
    const tokenCount = variant.foldedTokens.length;
    if (tokenCount === 0) continue;

    if (tokenCount === 1) {
      const exactWord = variant.exactTokens[0];
      const blockedPhrases = NON_FOOD_SINGLE_WORD_PHRASES[exactWord] || [];
      if (blockedPhrases.some(phrase => exactText.includes(phrase))) continue;

      if (exactPadded.includes(` ${exactWord} `)) {
        return 900 + exactWord.length;
      }
      if (!queryHasAccents) {
        const foldedWord = variant.foldedTokens[0];
        if (foldedWord.length >= 4 && foldedPadded.includes(` ${foldedWord} `)) {
          return 760 + foldedWord.length;
        }
        if (new RegExp(`\\b(qua|trai|mon|an)\\s+${foldedWord}\\b`).test(foldedText)) {
          return 780;
        }
      }
      continue;
    }

    if (exactPadded.includes(` ${variant.exactPhrase} `)) {
      return 1200 + tokenCount * 80 + variant.exactPhrase.length;
    }
    if (foldedPadded.includes(` ${variant.foldedPhrase} `)) {
      return 1050 + tokenCount * 75 + variant.foldedPhrase.length;
    }
  }

  if (meaningfulFoldedTokens.length < 2) return 0;

  let bestPartial = 0;
  for (const variant of candidate.variants) {
    const foodTokens = variant.distinctiveFoldedTokens;
    if (foodTokens.length < 2) continue;
    const matched = meaningfulFoldedTokens.filter(token => foodTokens.includes(token));
    const uniqueMatched = [...new Set(matched)];
    if (uniqueMatched.length < 2) continue;
    const queryCoverage = uniqueMatched.length / meaningfulFoldedTokens.length;
    const foodCoverage = uniqueMatched.length / foodTokens.length;
    if (queryCoverage >= 0.75 && foodCoverage >= 0.5) {
      const score = Math.round(queryCoverage * 400 + foodCoverage * 260 + uniqueMatched.length * 40 - Math.abs(foodTokens.length - uniqueMatched.length) * 15);
      if (score > bestPartial) bestPartial = score;
    }
  }
  return bestPartial;
}

function buildQueryInfo(message) {
  const exactText = normalizeExactVi(message);
  const foldedText = normalizeFoldedVi(message);
  const foldedTokens = foldedText ? foldedText.split(' ').filter(Boolean) : [];
  const meaningfulFoldedTokens = foldedTokens.filter(token => token.length >= 2 && !QUERY_STOPWORDS.has(token) && !/^\d+$/.test(token));
  return {
    rawUpper: String(message || '').toUpperCase(),
    exactText,
    foldedText,
    exactPadded: ` ${exactText} `,
    foldedPadded: ` ${foldedText} `,
    queryHasAccents: hasVietnameseDiacritics(message),
    meaningfulFoldedTokens,
  };
}

function extractSafeExtraComponents(browseRecord) {
  const components = Array.isArray(browseRecord?.components) ? browseRecord.components : [];
  const counts = new Map();
  for (const item of components) {
    const key = String(item?.key || '').trim();
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  const extras = [];
  for (const item of components) {
    const key = String(item?.key || '').trim();
    if (!key || CORE_SOURCE_KEYS.has(key) || counts.get(key) !== 1) continue;
    if (typeof item.amount !== 'number' || !Number.isFinite(item.amount) || item.amount < 0) continue;
    const label = String(item.name || key).trim();
    const unit = String(item.unit || '').trim();
    extras.push(`${label}: ${formatNumberVi(item.amount)}${unit ? ` ${unit}` : ''}`);
  }
  return extras;
}

function formatPriceLine(priceRef) {
  if (!priceRef) return null;
  const baseUnit = priceRef.packageBaseUnit || 'g';
  const range = priceRef.priceEstimateRangeVnd;
  if (range && Number.isFinite(range.lowVnd) && Number.isFinite(range.highVnd)) {
    return `Khoảng giá ước tính tham khảo (không phải giá bán lẻ chính thức, không tính ngân sách): ${Math.round(range.lowVnd).toLocaleString('vi-VN')}–${Math.round(range.highVnd).toLocaleString('vi-VN')} VND / 100 ${baseUnit}.`;
  }
  if (Number.isFinite(priceRef.effectivePriceVnd)) {
    const pack = Number.isFinite(priceRef.packageAmount) ? ` (${formatNumberVi(priceRef.packageAmount)} ${baseUnit})` : '';
    return `Giá quan sát tham khảo chưa rõ ngày chụp (không tính ngân sách): ${Math.round(priceRef.effectivePriceVnd).toLocaleString('vi-VN')} VND${pack}.`;
  }
  return null;
}

function formatRecipeLine(recipeDraft) {
  if (!recipeDraft) return null;
  const parts = [];
  if (Number.isFinite(recipeDraft.cookingTimeMinutes)) {
    parts.push(`thời gian dự kiến ${recipeDraft.cookingTimeMinutes} phút`);
  }
  if (Array.isArray(recipeDraft.ingredients) && recipeDraft.ingredients.length > 0) {
    const ingredientList = recipeDraft.ingredients
      .slice(0, 5)
      .map(item => (item && typeof item === 'object'
        ? `${item.name}${Number.isFinite(item.amount) ? ` (${formatNumberVi(item.amount)} ${item.unit || ''})`.trimEnd() : ''}`
        : String(item)))
      .join(', ');
    if (ingredientList) parts.push(`nguyên liệu gợi ý: ${ingredientList}`);
  }
  if (typeof recipeDraft.cookingMethod === 'string' && recipeDraft.cookingMethod.trim()) {
    parts.push(`cách làm tóm tắt: ${recipeDraft.cookingMethod.trim()}`);
  }
  if (!parts.length) return null;
  return `Công thức nháp minh họa (chưa qua thẩm định dinh dưỡng): ${parts.join('; ').replace(/\.+$/, '')}.`;
}

function createAssistantFoodContextResolver({ databaseBrowser, foodSource, catalogFoods = [] } = {}) {
  if (!databaseBrowser && (!Array.isArray(catalogFoods) || catalogFoods.length === 0)) {
    return {
      async resolveContext() {
        return '';
      },
    };
  }

  const browseNutrition = typeof databaseBrowser?.searchNutrition === 'function'
    ? databaseBrowser.searchNutrition('')
    : [];

  const indexedCandidates = browseNutrition.map(browse => {
    const recordId = String(browse.id || '').replace(/^nin-/, '');
    const rawVariants = [browse.name, stripParenthetical(browse.name), browse.nameEnglish]
      .filter(value => typeof value === 'string' && value.trim());
    const uniqueRawVariants = [...new Set(rawVariants)];
    const variants = uniqueRawVariants.map(text => {
      const exactPhrase = normalizeExactVi(text);
      const foldedPhrase = normalizeFoldedVi(text);
      const exactTokens = exactPhrase ? exactPhrase.split(' ').filter(Boolean) : [];
      const foldedTokens = foldedPhrase ? foldedPhrase.split(' ').filter(Boolean) : [];
      return {
        exactPhrase,
        foldedPhrase,
        exactTokens,
        foldedTokens,
        distinctiveFoldedTokens: foldedTokens.filter(token => !QUERY_STOPWORDS.has(token)),
      };
    }).filter(item => item.foldedTokens.length > 0);

    return {
      kind: 'snapshot',
      recordId,
      code: String(browse.code || '').trim(),
      name: browse.name,
      foldedName: normalizeFoldedVi(browse.name),
      browse,
      variants,
    };
  });

  for (const food of Array.isArray(catalogFoods) ? catalogFoods : []) {
    const names = [food.name, ...(Array.isArray(food.aliases) ? food.aliases : [])].filter(Boolean);
    const variants = [...new Set(names)].map(text => {
      const exactPhrase = normalizeExactVi(text);
      const foldedPhrase = normalizeFoldedVi(text);
      const exactTokens = exactPhrase ? exactPhrase.split(' ').filter(Boolean) : [];
      const foldedTokens = foldedPhrase ? foldedPhrase.split(' ').filter(Boolean) : [];
      return {
        exactPhrase,
        foldedPhrase,
        exactTokens,
        foldedTokens,
        distinctiveFoldedTokens: foldedTokens.filter(token => !QUERY_STOPWORDS.has(token)),
      };
    }).filter(item => item.foldedTokens.length > 0);
    indexedCandidates.push({
      kind: 'catalog',
      recordId: food.id,
      code: String(food.id || ''),
      name: food.name,
      foldedName: normalizeFoldedVi(food.name),
      food,
      variants,
    });
  }

  async function loadDetailedCandidate(candidate) {
    if (candidate.kind === 'catalog') {
      return {
        name: candidate.food.name,
        code: candidate.food.id,
        category: candidate.food.category || null,
        sourceLabel: candidate.food.source?.name || 'Danh mục thực phẩm ứng dụng',
        foodRecord: candidate.food,
        extraComponents: [],
        recipeDraft: null,
        priceReference: null,
      };
    }
    let foodRecord = null;
    if (foodSource && typeof foodSource.getFood === 'function') {
      try {
        foodRecord = await foodSource.getFood(candidate.recordId);
      } catch {
        foodRecord = null;
      }
    }
    const reference = typeof databaseBrowser?.getFoodReference === 'function'
      ? databaseBrowser.getFoodReference(`vietnam-nin:${candidate.recordId}`)
      : null;
    return {
      name: candidate.browse.name,
      code: candidate.browse.code || candidate.recordId,
      sourceRow: candidate.browse.sourceRow,
      category: foodRecord?.category || candidate.browse.category || null,
      sourceLabel: 'Viện Dinh dưỡng Quốc gia — bản chụp tra cứu cục bộ (môi trường thử nghiệm, cơ sở 100 g phần ăn được)',
      foodRecord,
      extraComponents: extractSafeExtraComponents(candidate.browse),
      recipeDraft: foodRecord?.recipeDraft || reference?.recipeDraft || null,
      priceReference: foodRecord?.priceReference || reference?.priceReference || null,
    };
  }

  function findTopCandidatesForMessage(message, maxItems = 4) {
    const queryInfo = buildQueryInfo(message);
    if (!queryInfo.foldedText) return [];
    const scored = [];
    for (const candidate of indexedCandidates) {
      const score = scoreFoodCandidate(candidate, queryInfo);
      if (score > 0) scored.push({ candidate, score });
    }
    scored.sort((left, right) => right.score - left.score);
    if (!scored.length) return [];

    const topScore = scored[0].score;
    const minAcceptedScore = topScore >= 1000 ? Math.max(750, topScore - 320) : Math.max(450, topScore - 140);
    const selected = [];
    const seenNames = new Set();
    for (const entry of scored) {
      if (entry.score < minAcceptedScore) break;
      const dedupeKey = entry.candidate.foldedName;
      if (seenNames.has(dedupeKey)) continue;
      seenNames.add(dedupeKey);
      selected.push(entry.candidate);
      if (selected.length >= maxItems) break;
    }
    return selected;
  }

  async function buildNutrientRankingContext(ranking) {
    const picked = [];
    for (const candidate of indexedCandidates) {
      if (candidate.kind !== 'snapshot') continue;
      const detail = await loadDetailedCandidate(candidate);
      const values = detail.foodRecord?.nutrition?.values;
      if (!values) continue;
      const allCoreReported = CORE_NUTRIENT_SPECS.every(spec =>
        values[spec.key]?.status === 'reported' && Number.isFinite(values[spec.key].value));
      if (!allCoreReported) continue;
      picked.push({
        detail,
        metric: values[ranking.key].value,
      });
    }
    if (!picked.length) return '';
    picked.sort((left, right) => ranking.direction === 'asc' ? left.metric - right.metric : right.metric - left.metric);
    const seen = new Set();
    const lines = [
      `DỮ LIỆU TRA CỨU TỪ KHO DỮ LIỆU ỨNG DỤNG (một số thực phẩm tiêu biểu theo tiêu chí ${ranking.label}, tính trên 100 g phần ăn được):`,
    ];
    for (const item of picked) {
      const key = normalizeFoldedVi(item.detail.name);
      if (seen.has(key)) continue;
      seen.add(key);
      const values = item.detail.foodRecord.nutrition.values;
      const summary = CORE_NUTRIENT_SPECS
        .map(spec => `${spec.label}: ${formatNumberVi(values[spec.key]?.value)} ${spec.unit}`)
        .join(', ');
      lines.push(`- ${item.detail.name} (mã ${item.detail.code}): ${summary}.`);
      if (seen.size >= 5) break;
    }
    lines.push('Lưu ý nguồn: Snapshot tra cứu Viện Dinh dưỡng trong môi trường phát triển; chỉ dùng tham khảo, không phải chỉ định điều trị.');
    return lines.join('\n');
  }

  function buildMealTemplateContext() {
    if (typeof databaseBrowser?.createMealPlanningContext !== 'function') return '';
    const planning = databaseBrowser.createMealPlanningContext();
    const templates = Array.isArray(planning?.mealTemplates) ? planning.mealTemplates : [];
    if (!templates.length) return '';
    const lines = [
      'DỮ LIỆU MẪU THỰC ĐƠN MINH HỌA TRONG ỨNG DỤNG (dùng trong mục Thực đơn ở môi trường phát triển):',
      ...templates.slice(0, 9).map(item => `- ${item.slot}: ${item.name}`),
    ];
    return lines.join('\n');
  }

  function formatCandidateBlock(detail, requestedGrams) {
    const lines = [`- Món/thực phẩm: ${detail.name} (mã ${detail.code}${detail.category ? `, nhóm: ${detail.category}` : ''})`];
    lines.push(`  Nguồn: ${detail.sourceLabel}${detail.sourceRow ? `, dòng ${detail.sourceRow}` : ''}.`);
    const values = detail.foodRecord?.nutrition?.values;
    if (values) {
      const coreParts = CORE_NUTRIENT_SPECS.map(spec => {
        const entry = values[spec.key];
        const text = entry?.status === 'reported' && Number.isFinite(entry.value)
          ? `${formatNumberVi(entry.value)} ${spec.unit}`
          : 'chưa có dữ liệu';
        return `${spec.label}: ${text}`;
      });
      lines.push(`  Dinh dưỡng trên 100 g phần ăn được: ${coreParts.join('; ')}.`);

      if (requestedGrams && detail.foodRecord) {
        const scaled = calculateFood(detail.foodRecord, requestedGrams);
        const scaledParts = CORE_NUTRIENT_SPECS.map(spec => {
          const val = scaled[spec.key];
          return `${spec.label}: ${Number.isFinite(val) ? `${formatNumberVi(val)} ${spec.unit}` : 'chưa có dữ liệu'}`;
        });
        lines.push(`  Tính sẵn cho khẩu phần ${formatNumberVi(requestedGrams)} g: ${scaledParts.join('; ')}.`);
      }
    }
    if (detail.extraComponents.length > 0) {
      lines.push(`  Vi chất khác trên 100 g: ${detail.extraComponents.join('; ')}.`);
    }
    const recipeLine = formatRecipeLine(detail.recipeDraft);
    if (recipeLine) lines.push(`  ${recipeLine}`);
    const priceLine = formatPriceLine(detail.priceReference);
    if (priceLine) lines.push(`  ${priceLine}`);
    return lines.join('\n');
  }

  return {
    async resolveContext(history) {
      if (!Array.isArray(history) || history.length === 0) return '';
      const latestMessage = history[history.length - 1]?.content || '';
      if (OFF_TOPIC_QUERY_HINT.test(latestMessage)) return '';
      const requestedGrams = extractRequestedGrams(latestMessage);

      let matchedCandidates = findTopCandidatesForMessage(latestMessage, 4);

      if (matchedCandidates.length === 0 && history.length > 1 && (FOLLOW_UP_HINT.test(latestMessage) || requestedGrams !== null)) {
        for (let index = history.length - 2; index >= Math.max(0, history.length - 5); index -= 1) {
          if (history[index]?.role !== 'user') continue;
          matchedCandidates = findTopCandidatesForMessage(history[index].content, 2);
          if (matchedCandidates.length > 0) break;
        }
      }

      if (matchedCandidates.length > 0) {
        const details = await Promise.all(matchedCandidates.map(loadDetailedCandidate));
        const blocks = details.map(detail => formatCandidateBlock(detail, requestedGrams));
        return [
          'DỮ LIỆU TRA CỨU TỪ KHO DỮ LIỆU ỨNG DỤNG CHO CÂU HỎI NÀY (hãy dùng đúng các số liệu và nguồn dưới đây để trả lời; mục nào ghi "chưa có dữ liệu" thì giữ nguyên là chưa có dữ liệu, tuyệt đối không đổi thành 0):',
          ...blocks,
        ].join('\n');
      }

      const ranking = detectNutrientRankingIntent(latestMessage);
      if (ranking) {
        return buildNutrientRankingContext(ranking);
      }

      if (detectMealTemplateIntent(latestMessage)) {
        return buildMealTemplateContext();
      }

      return '';
    },
  };
}

module.exports = {
  CORE_NUTRIENT_SPECS,
  createAssistantFoodContextResolver,
  detectNutrientRankingIntent,
  extractRequestedGrams,
  normalizeExactVi,
  normalizeFoldedVi,
};
