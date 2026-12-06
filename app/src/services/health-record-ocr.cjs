const MAX_RECORD_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_OCR_TEXT_LENGTH = 100_000;

const COMMON_BLOOD_TEST_PRESETS = Object.freeze([
  { key: 'glucose', name: 'Glucose máu', unit: 'mmol/L', referenceRange: '3.9–6.4' },
  { key: 'hba1c', name: 'HbA1c', unit: '%', referenceRange: '4.0–5.6' },
  { key: 'hgb', name: 'Hemoglobin (HGB)', unit: 'g/L', referenceRange: '120–160' },
  { key: 'wbc', name: 'Bạch cầu (WBC)', unit: '10^9/L', referenceRange: '4.0–10.0' },
  { key: 'rbc', name: 'Hồng cầu (RBC)', unit: '10^12/L', referenceRange: '4.0–5.5' },
  { key: 'plt', name: 'Tiểu cầu (PLT)', unit: '10^9/L', referenceRange: '150–400' },
  { key: 'cholesterol', name: 'Cholesterol toàn phần', unit: 'mmol/L', referenceRange: '< 5.2' },
  { key: 'triglyceride', name: 'Triglycerid', unit: 'mmol/L', referenceRange: '< 1.7' },
  { key: 'hdl', name: 'HDL-C', unit: 'mmol/L', referenceRange: '> 1.0' },
  { key: 'ldl', name: 'LDL-C', unit: 'mmol/L', referenceRange: '< 3.4' },
  { key: 'creatinine', name: 'Creatinin máu', unit: 'µmol/L', referenceRange: '62–106' },
  { key: 'urea', name: 'Ure máu', unit: 'mmol/L', referenceRange: '2.5–7.5' },
  { key: 'uric', name: 'Acid Uric', unit: 'µmol/L', referenceRange: '208–428' },
  { key: 'ast', name: 'AST (GOT)', unit: 'U/L', referenceRange: '<= 37' },
  { key: 'alt', name: 'ALT (GPT)', unit: 'U/L', referenceRange: '<= 40' },
]);

const METADATA_NAME_PREFIX = /^(?:date|ngày|time|giờ|patient|bệnh\s*nhân|họ\s*(?:và\s*)?tên|full\s*name|năm\s*sinh|ngày\s*sinh|dob|tuổi|age|giới(?:\s*tính)?|sex|gender|địa\s*chỉ|address|điện\s*thoại|sđt|phone|tel|mã\s*(?:bn|bệnh\s*nhân|hồ\s*sơ|phiếu|y\s*tế|xét\s*nghiệm)|số\s*(?:phiếu|hồ\s*sơ|thứ\s*tự)|sid|pid|id|barcode|stt|khoa|phòng|giường|bác\s*sĩ|chẩn\s*đoán|result|kết\s*quả|tên\s*xét\s*nghiệm|chỉ\s*số|khoảng\s*tham\s*chiếu|trị\s*số\s*bình\s*thường|đơn\s*vị|trang|page)(?:\s*[:=.\-/]|\s|$)/i;

const KNOWN_LAB_ANALYTE_HINT = /\b(?:glucose|đường\s*huyết|hba1c|wbc|bạch\s*cầu|rbc|hồng\s*cầu|hgb|hb|hemoglobin|huyết\s*sắc\s*tố|hct|hematocrit|mcv|mch|mchc|rdw|plt|tiểu\s*cầu|mpv|neut|lymph|mono|eos|baso|ure|urea|bun|creatinin|creatinine|egfr|acid\s*uric|uric|cholesterol|triglycerid|triglyceride|hdl|ldl|ast|sgot|got|alt|sgpt|gpt|ggt|bilirubin|albumin|protein|ferritin|sắt|iron|canxi|calcium|natri|sodium|kali|potassium|clo|chloride|magie|magnesium|tsh|ft3|ft4|crp|hs-crp|inr|pt|aptt|fibrinogen|d-dimer|insulin|vitamin)\b/i;

const UNIT_SOURCE = '(?:x?10(?:\\^|\\*)?\\d+\\/[A-Za-zµμ]+|10[⁰¹²³⁴⁵⁶⁷⁸⁹]+\\/[A-Za-zµμ]+|[A-Za-zµμ%][A-Za-z0-9µμ/%^.*-]{0,24})';
const NUMBER_SOURCE = '[-+]?\\d+(?:[.,]\\d+)?';
const OCR_RANGE_NUMBER_SOURCE = '[-+]?(?:\\d|[Oo])+(?:[.,](?:\\d|[SsOo]))?';
const FLAG_SOURCE = '(?:\\s*(?:\\*+|↑|↓|\\b(?:H|L|HIGH|LOW|CAO|THẤP|THAP)\\b))?';
const INTERVAL_RANGE_SOURCE = `(${OCR_RANGE_NUMBER_SOURCE})\\s*(?:-|–|—|~|to|đến)\\s*(${OCR_RANGE_NUMBER_SOURCE})`;
const COMPARATOR_RANGE_SOURCE = `(<=|>=|<|>|≤|≥)\\s*(${OCR_RANGE_NUMBER_SOURCE})`;
const ANY_RANGE_SOURCE = `(?:${INTERVAL_RANGE_SOURCE}|${COMPARATOR_RANGE_SOURCE})`;
const WRAPPED_OR_PLAIN_RANGE_SOURCE = `(?:\\(\\s*${ANY_RANGE_SOURCE}\\s*\\)|\\[\\s*${ANY_RANGE_SOURCE}\\s*\\]|${ANY_RANGE_SOURCE})`;

const PATTERN_VALUE_UNIT_RANGE = new RegExp(
  `^(.{2,80}?)(?:\\s*[:=]\\s*|\\s+)(${NUMBER_SOURCE})${FLAG_SOURCE}(?:\\s+(${UNIT_SOURCE}))?(?:\\s+${WRAPPED_OR_PLAIN_RANGE_SOURCE})?$`,
  'i',
);

const PATTERN_VALUE_UNIT_WITH_TRAILING_GARBAGE = new RegExp(
  `^(.{2,80}?)(?:\\s*[:=]\\s*|\\s+)(${NUMBER_SOURCE})${FLAG_SOURCE}\\s+(${UNIT_SOURCE})\\s+\\S{1,24}$`,
  'i',
);

const PATTERN_VALUE_RANGE_UNIT = new RegExp(
  `^(.{2,80}?)(?:\\s*[:=]\\s*|\\s+)(${NUMBER_SOURCE})${FLAG_SOURCE}\\s+${WRAPPED_OR_PLAIN_RANGE_SOURCE}\\s+(${UNIT_SOURCE})$`,
  'i',
);

const VALUE_ONLY_CONTINUATION = new RegExp(
  `^(${NUMBER_SOURCE})${FLAG_SOURCE}(?:\\s+(${UNIT_SOURCE}))?(?:\\s+${WRAPPED_OR_PLAIN_RANGE_SOURCE})?$`,
  'i',
);

const VALUE_RANGE_UNIT_CONTINUATION = new RegExp(
  `^(${NUMBER_SOURCE})${FLAG_SOURCE}\\s+${WRAPPED_OR_PLAIN_RANGE_SOURCE}\\s+(${UNIT_SOURCE})$`,
  'i',
);

function normalizeNumericToken(token) {
  return String(token || '').trim().replace(',', '.');
}

function normalizeOcrRangeNumber(token) {
  const repaired = String(token || '')
    .trim()
    .replace(/,/g, '.')
    .replace(/[Oo]/g, '0')
    .replace(/[Ss]/g, '5');
  return /^[-+]?\d+(?:\.\d+)?$/.test(repaired) ? repaired : null;
}

function formatMatchedRange(groups) {
  for (let offset = 0; offset < groups.length; offset += 4) {
    const low = groups[offset];
    const high = groups[offset + 1];
    const comparator = groups[offset + 2];
    const threshold = groups[offset + 3];
    if (low !== undefined && high !== undefined) {
      const normalizedLow = normalizeOcrRangeNumber(low);
      const normalizedHigh = normalizeOcrRangeNumber(high);
      if (normalizedLow && normalizedHigh) {
        return `${normalizedLow}–${normalizedHigh}`;
      }
    }
    if (comparator !== undefined && threshold !== undefined) {
      const normalizedThreshold = normalizeOcrRangeNumber(threshold);
      if (normalizedThreshold) {
        const normalizedComp = comparator === '≤' ? '<=' : comparator === '≥' ? '>=' : comparator;
        return `${normalizedComp} ${normalizedThreshold}`;
      }
    }
  }
  return '';
}

function cleanCandidateName(rawName) {
  const withoutRowIndex = String(rawName || '')
    .trim()
    .replace(/^\d{1,2}\s*[.)\-]\s*/, '')
    .replace(/^[-•*]\s*/, '')
    .replace(/[|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[:=\s]+$/, '')
    .trim();
  return withoutRowIndex;
}

function isLikelyNoiseCandidate(name, value, unit, referenceRange) {
  if (!name || name.length < 2 || !/\p{L}/u.test(name)) return true;
  if (METADATA_NAME_PREFIX.test(name)) return true;
  if (/^\d+$/.test(name)) return true;
  if (!unit && !referenceRange && !KNOWN_LAB_ANALYTE_HINT.test(name)) {
    const numeric = Number(value);
    if (Number.isInteger(numeric) && (String(value).replace(/\D/g, '').length >= 6 || (numeric >= 1900 && numeric <= 2100))) {
      return true;
    }
  }
  if (unit && /^(?:tuổi|nam|nữ|ngày|tháng|năm|trang|lần)$/i.test(unit)) return true;
  return false;
}

function parseSingleLabLine(rawLine) {
  const line = String(rawLine || '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (!line) return null;

  const rangeBeforeUnit = PATTERN_VALUE_RANGE_UNIT.exec(line);
  if (rangeBeforeUnit) {
    const name = cleanCandidateName(rangeBeforeUnit[1]);
    const value = normalizeNumericToken(rangeBeforeUnit[2]);
    const rangeGroups = rangeBeforeUnit.slice(3, 15);
    const unit = (rangeBeforeUnit[15] || '').trim();
    const referenceRange = formatMatchedRange(rangeGroups);
    if (!isLikelyNoiseCandidate(name, value, unit, referenceRange)) {
      return { name, value, unit, referenceRange };
    }
  }

  const unitBeforeRange = PATTERN_VALUE_UNIT_RANGE.exec(line);
  if (unitBeforeRange) {
    const name = cleanCandidateName(unitBeforeRange[1]);
    const value = normalizeNumericToken(unitBeforeRange[2]);
    const unit = (unitBeforeRange[3] || '').trim();
    const rangeGroups = unitBeforeRange.slice(4, 16);
    const referenceRange = formatMatchedRange(rangeGroups);
    if (!isLikelyNoiseCandidate(name, value, unit, referenceRange)) {
      return { name, value, unit, referenceRange };
    }
  }

  const trailingGarbage = PATTERN_VALUE_UNIT_WITH_TRAILING_GARBAGE.exec(line);
  if (trailingGarbage) {
    const name = cleanCandidateName(trailingGarbage[1]);
    const value = normalizeNumericToken(trailingGarbage[2]);
    const unit = (trailingGarbage[3] || '').trim();
    if (KNOWN_LAB_ANALYTE_HINT.test(name) && unit.includes('/') && !isLikelyNoiseCandidate(name, value, unit, '')) {
      return { name, value, unit, referenceRange: '' };
    }
  }

  return null;
}

function parseSplitContinuation(nameLine, valueLine) {
  const candidateName = cleanCandidateName(nameLine);
  if (!candidateName || candidateName.length > 70 || /\d+\s*[.,]\d+/.test(candidateName)) return null;
  if (METADATA_NAME_PREFIX.test(candidateName) || !KNOWN_LAB_ANALYTE_HINT.test(candidateName)) return null;

  const cleanValueLine = String(valueLine || '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const rangeFirst = VALUE_RANGE_UNIT_CONTINUATION.exec(cleanValueLine);
  if (rangeFirst) {
    const value = normalizeNumericToken(rangeFirst[1]);
    const referenceRange = formatMatchedRange(rangeFirst.slice(2, 14));
    const unit = (rangeFirst[14] || '').trim();
    if (unit || referenceRange) return { name: candidateName, value, unit, referenceRange };
  }

  const unitFirst = VALUE_ONLY_CONTINUATION.exec(cleanValueLine);
  if (unitFirst) {
    const value = normalizeNumericToken(unitFirst[1]);
    const unit = (unitFirst[2] || '').trim();
    const referenceRange = formatMatchedRange(unitFirst.slice(3, 15));
    if (unit || referenceRange) return { name: candidateName, value, unit, referenceRange };
  }

  return null;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function reconstructLinesFromBlocks(blocks) {
  if (!Array.isArray(blocks) || blocks.length === 0) return [];
  const positionedLines = [];
  const slopes = [];

  for (const block of blocks) {
    const blockLines = Array.isArray(block?.lines) && block.lines.length > 0 ? block.lines : [block];
    for (const entry of blockLines) {
      const text = typeof entry?.text === 'string' ? entry.text.replace(/\s+/g, ' ').trim() : '';
      const bounds = entry?.bounds;
      if (!text || !bounds || !Number.isFinite(bounds.x) || !Number.isFinite(bounds.y)) continue;
      const width = Number.isFinite(bounds.width) && bounds.width > 0 ? bounds.width : 1;
      const height = Number.isFinite(bounds.height) && bounds.height > 0 ? bounds.height : 12;
      if (Array.isArray(entry.cornerPoints) && entry.cornerPoints.length >= 2) {
        const p0 = entry.cornerPoints[0];
        const p1 = entry.cornerPoints[1];
        const dx = Number(p1?.x) - Number(p0?.x);
        const dy = Number(p1?.y) - Number(p0?.y);
        if (Number.isFinite(dx) && Number.isFinite(dy) && dx > 8) {
          const slope = dy / dx;
          if (Math.abs(slope) <= 0.35) slopes.push(slope);
        }
      }
      positionedLines.push({
        text,
        x: bounds.x,
        centerX: bounds.x + width / 2,
        centerY: bounds.y + height / 2,
        height,
      });
    }
  }

  if (positionedLines.length === 0) return [];
  const baselineSlope = slopes.length >= 2 ? median(slopes) : 0;
  const medianHeight = Math.max(6, median(positionedLines.map(item => item.height)));
  const rowTolerance = medianHeight * 0.62;

  const projected = positionedLines
    .map(item => ({ ...item, rowY: item.centerY - baselineSlope * item.centerX }))
    .sort((a, b) => a.rowY - b.rowY);

  const rowClusters = [];
  for (const item of projected) {
    const current = rowClusters[rowClusters.length - 1];
    if (current && Math.abs(item.rowY - current.meanRowY) <= rowTolerance) {
      current.items.push(item);
      current.meanRowY = current.items.reduce((sum, cell) => sum + cell.rowY, 0) / current.items.length;
    } else {
      rowClusters.push({ meanRowY: item.rowY, items: [item] });
    }
  }

  return rowClusters
    .map(cluster => cluster.items
      .sort((a, b) => a.x - b.x)
      .map(cell => cell.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim())
    .filter(Boolean);
}

function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const parsed = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(iso);
}

function extractReportDate(lines) {
  for (const line of lines) {
    const isoMatch = /\b(20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/.exec(line);
    if (isoMatch) {
      const year = Number(isoMatch[1]);
      const month = Number(isoMatch[2]);
      const day = Number(isoMatch[3]);
      if (isValidCalendarDate(year, month, day)) {
        return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
    const dmyMatch = /\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20\d{2})\b/.exec(line);
    if (dmyMatch && !/\b(?:ngày\s*sinh|năm\s*sinh|dob)\b/i.test(line)) {
      const day = Number(dmyMatch[1]);
      const month = Number(dmyMatch[2]);
      const year = Number(dmyMatch[3]);
      if (isValidCalendarDate(year, month, day)) {
        return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
  }
  return null;
}

function extractReportTitle(lines) {
  for (const line of lines.slice(0, 25)) {
    if (/tổng\s*phân\s*tích\s*tế\s*bào\s*máu/i.test(line)) return 'Tổng phân tích tế bào máu';
    if (/sinh\s*hóa\s*máu|hóa\s*sinh\s*máu/i.test(line)) return 'Phiếu xét nghiệm sinh hóa máu';
    if (/xét\s*nghiệm\s*huyết\s*học/i.test(line)) return 'Phiếu xét nghiệm huyết học';
    if (/phiếu\s*kết\s*quả\s*xét\s*nghiệm\s*máu/i.test(line)) return 'Phiếu kết quả xét nghiệm máu';
    if (/xét\s*nghiệm\s*máu|blood\s*test|complete\s*blood\s*count/i.test(line)) return 'Hồ sơ xét nghiệm máu';
  }
  return null;
}

function cleanRecordTitleFromFileName(fileName, fallback = 'Hồ sơ xét nghiệm máu') {
  if (typeof fileName !== 'string' || !fileName.trim()) return fallback;
  const stem = fileName.trim().replace(/\.[^.]+$/, '').trim();
  if (!stem) return fallback;
  if (/^(?:img|dsc|pxl|screenshot|image|photo|pic|cam|temp|rn_image_picker|document|media)[_\-\s\d]/i.test(stem)
    || /^[0-9a-f-]{16,}$/i.test(stem)
    || /^\d{6,}$/.test(stem)) {
    return fallback;
  }
  return stem.slice(0, 120);
}

function extractCandidatesFromLineSequence(lines, targetCandidates, seen) {
  for (let index = 0; index < lines.length && targetCandidates.length < 50; index += 1) {
    const direct = parseSingleLabLine(lines[index]);
    if (direct) {
      const key = direct.name.toLocaleLowerCase('vi');
      if (!seen.has(key)) {
        seen.add(key);
        targetCandidates.push({
          id: `ocr-${targetCandidates.length + 1}`,
          name: direct.name.slice(0, 100),
          value: direct.value.slice(0, 100),
          unit: direct.unit.slice(0, 40),
          referenceRange: direct.referenceRange.slice(0, 80),
          confirmed: false,
        });
      }
      continue;
    }
    if (index + 1 < lines.length) {
      const split = parseSplitContinuation(lines[index], lines[index + 1]);
      if (split) {
        const key = split.name.toLocaleLowerCase('vi');
        if (!seen.has(key)) {
          seen.add(key);
          targetCandidates.push({
            id: `ocr-${targetCandidates.length + 1}`,
            name: split.name.slice(0, 100),
            value: split.value.slice(0, 100),
            unit: split.unit.slice(0, 40),
            referenceRange: split.referenceRange.slice(0, 80),
            confirmed: false,
          });
        }
        index += 1;
      }
    }
  }
}

function parseLabReport(text, options = {}) {
  if (typeof text !== 'string' || text.length > MAX_OCR_TEXT_LENGTH) {
    return { candidates: [], suggestedTitle: null, suggestedDate: null };
  }
  const rawLines = text
    .split(/\r?\n/)
    .slice(0, 500)
    .map(rawLine => rawLine.trim().replace(/\s+/g, ' '))
    .filter(Boolean);

  const spatialLines = reconstructLinesFromBlocks(options?.blocks).slice(0, 500);
  const candidates = [];
  const seen = new Set();

  if (spatialLines.length > 0) {
    extractCandidatesFromLineSequence(spatialLines, candidates, seen);
  }
  extractCandidatesFromLineSequence(rawLines, candidates, seen);

  const metadataLines = spatialLines.length > 0 ? [...spatialLines, ...rawLines] : rawLines;

  return {
    candidates,
    suggestedTitle: extractReportTitle(metadataLines),
    suggestedDate: extractReportDate(metadataLines),
  };
}

function parseLabCandidates(text, options) {
  return parseLabReport(text, options).candidates;
}

function validateHealthRecordCandidates(candidates) {
  if (!Array.isArray(candidates) || candidates.length < 1 || candidates.length > 50) return false;
  return candidates.every(item => item && typeof item.name === 'string' && item.name.trim().length > 0 && item.name.trim().length <= 100
    && typeof item.value === 'string' && item.value.trim().length > 0 && item.value.trim().length <= 100
    && typeof item.unit === 'string' && item.unit.length <= 40
    && typeof item.referenceRange === 'string' && item.referenceRange.length <= 80
    && item.confirmed === true);
}

module.exports = {
  COMMON_BLOOD_TEST_PRESETS,
  MAX_RECORD_SOURCE_BYTES,
  cleanRecordTitleFromFileName,
  parseLabCandidates,
  parseLabReport,
  reconstructLinesFromBlocks,
  validateHealthRecordCandidates,
};
