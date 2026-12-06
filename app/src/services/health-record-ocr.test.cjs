const assert = require('node:assert/strict');
const test = require('node:test');
const {
  COMMON_BLOOD_TEST_PRESETS,
  MAX_RECORD_SOURCE_BYTES,
  cleanRecordTitleFromFileName,
  parseLabCandidates,
  parseLabReport,
  validateHealthRecordCandidates,
} = require('./health-record-ocr.cjs');

test('parses English and Vietnamese lab candidates without interpreting or validating clinical meaning', () => {
  const candidates = parseLabCandidates('Glucose: 5,4 mmol/L (3.9–5.5)\nĐường huyết 95 mg/dL\nNgày xét nghiệm: 2026\nHemoglobin 13.2 g/dL');
  assert.deepEqual(candidates.map(({ name, value, unit, referenceRange, confirmed }) => ({ name, value, unit, referenceRange, confirmed })), [
    { name: 'Glucose', value: '5.4', unit: 'mmol/L', referenceRange: '3.9–5.5', confirmed: false },
    { name: 'Đường huyết', value: '95', unit: 'mg/dL', referenceRange: '', confirmed: false },
    { name: 'Hemoglobin', value: '13.2', unit: 'g/dL', referenceRange: '', confirmed: false },
  ]);
});

test('parses hospital blood test layouts including CBC scientific units, range-before-unit, flags, and split lines', () => {
  const syntheticSheet = [
    'PHIẾU KẾT QUẢ XÉT NGHIỆM SINH HÓA MÁU',
    'Họ và tên: Mẫu Thử Nghiệm',
    'Năm sinh: 1995',
    'Tuổi: 31',
    'Điện thoại: 0900000000',
    'Ngày xét nghiệm: 05/12/2026',
    '1. Glucose máu 6,2 H 3.9 - 6.4 mmol/L',
    '2. HbA1c: 5,5 % 4.0 - 5.6',
    'WBC (Bạch cầu) 7.4 10^9/L 4.0 - 10.0',
    'RBC (Hồng cầu) 4.85 10^12/L [4.2 - 5.4]',
    'Cholesterol toàn phần 4.9 mmol/L < 5.2',
    'Hemoglobin (HGB)',
    '141 g/L 130 - 160',
    'AST (GOT) 26 <= 37 U/L',
  ].join('\n');

  const report = parseLabReport(syntheticSheet);
  assert.equal(report.suggestedTitle, 'Phiếu xét nghiệm sinh hóa máu');
  assert.equal(report.suggestedDate, '2026-12-05');
  assert.deepEqual(
    report.candidates.map(({ name, value, unit, referenceRange, confirmed }) => ({ name, value, unit, referenceRange, confirmed })),
    [
      { name: 'Glucose máu', value: '6.2', unit: 'mmol/L', referenceRange: '3.9–6.4', confirmed: false },
      { name: 'HbA1c', value: '5.5', unit: '%', referenceRange: '4.0–5.6', confirmed: false },
      { name: 'WBC (Bạch cầu)', value: '7.4', unit: '10^9/L', referenceRange: '4.0–10.0', confirmed: false },
      { name: 'RBC (Hồng cầu)', value: '4.85', unit: '10^12/L', referenceRange: '4.2–5.4', confirmed: false },
      { name: 'Cholesterol toàn phần', value: '4.9', unit: 'mmol/L', referenceRange: '< 5.2', confirmed: false },
      { name: 'Hemoglobin (HGB)', value: '141', unit: 'g/L', referenceRange: '130–160', confirmed: false },
      { name: 'AST (GOT)', value: '26', unit: 'U/L', referenceRange: '<= 37', confirmed: false },
    ],
  );
  assert.equal(cleanRecordTitleFromFileName('IMG_20261206_010000.jpg'), 'Hồ sơ xét nghiệm máu');
  assert.equal(cleanRecordTitleFromFileName('phieu-xet-nghiem-mau.png'), 'phieu-xet-nghiem-mau');
  assert.equal(COMMON_BLOOD_TEST_PRESETS.length >= 10, true);
});

test('bounds untrusted OCR input and requires user confirmation for persistence', () => {
  assert.deepEqual(parseLabCandidates('x'.repeat(100_001)), []);
  const [candidate] = parseLabCandidates('Glucose: 5.4 mmol/L');
  assert.equal(validateHealthRecordCandidates([candidate]), false);
  assert.equal(validateHealthRecordCandidates([{ ...candidate, confirmed: true }]), true);
  assert.equal(validateHealthRecordCandidates([{ ...candidate, name: '', confirmed: true }]), false);
  assert.equal(MAX_RECORD_SOURCE_BYTES, 8 * 1024 * 1024);
});

test('reconstructs horizontal rows from 4-column tilted table blocks and repairs common range OCR typos', () => {
  const slope = -0.05;
  const makeCell = (text, x, baseRowY) => ({
    text,
    bounds: { x, y: baseRowY + slope * x, width: 60, height: 18 },
    cornerPoints: [{ x, y: baseRowY + slope * x }, { x: x + 60, y: baseRowY + slope * (x + 60) }],
  });

  const blocks = [
    {
      text: 'PHIẾU KẾT QUẢ XÉT NGHIỆM MÁU\nNgày lấy mẫu: 20/10/2023',
      lines: [
        makeCell('PHIẾU KẾT QUẢ XÉT NGHIỆM MÁU', 120, 40),
        makeCell('Ngày lấy mẫu: 20/10/2023', 80, 90),
      ],
    },
    {
      text: 'WBC\nRBC\nCholesterol\nCreatinine',
      lines: [
        makeCell('WBC', 60, 160),
        makeCell('RBC', 60, 195),
        makeCell('Cholesterol', 60, 230),
        makeCell('Creatinine', 60, 265),
      ],
    },
    {
      text: '6.8\n4.8\n180\n1.9',
      lines: [
        makeCell('6.8', 220, 161),
        makeCell('4.8', 220, 196),
        makeCell('180', 220, 231),
        makeCell('1.9', 220, 266),
      ],
    },
    {
      text: 'K/µL\nM/µL\nmg/dL\nU/L',
      lines: [
        makeCell('K/µL', 340, 160),
        makeCell('M/µL', 340, 195),
        makeCell('mg/dL', 340, 230),
        makeCell('U/L', 340, 265),
      ],
    },
    {
      text: '[4.0-10.0]\n[4.5-5.S]\n[<200]\n@4',
      lines: [
        makeCell('[4.0-10.0]', 470, 160),
        makeCell('[4.5-5.S]', 470, 195),
        makeCell('[<200]', 470, 230),
        makeCell('@4', 470, 265),
      ],
    },
  ];

  const columnMajorText = blocks.map(block => block.text).join('\n');
  const report = parseLabReport(columnMajorText, { blocks });
  assert.equal(report.suggestedTitle, 'Phiếu kết quả xét nghiệm máu');
  assert.equal(report.suggestedDate, '2023-10-20');
  assert.deepEqual(
    report.candidates.map(({ name, value, unit, referenceRange, confirmed }) => ({ name, value, unit, referenceRange, confirmed })),
    [
      { name: 'WBC', value: '6.8', unit: 'K/µL', referenceRange: '4.0–10.0', confirmed: false },
      { name: 'RBC', value: '4.8', unit: 'M/µL', referenceRange: '4.5–5.5', confirmed: false },
      { name: 'Cholesterol', value: '180', unit: 'mg/dL', referenceRange: '< 200', confirmed: false },
      { name: 'Creatinine', value: '1.9', unit: 'U/L', referenceRange: '', confirmed: false },
    ],
  );
});
