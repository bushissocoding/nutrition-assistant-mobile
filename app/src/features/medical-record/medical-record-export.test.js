import { buildRecordHtml, createAndShareMedicalRecord } from './medical-record-export';

test('escapes profile text before building a standalone PDF document', () => {
  const html = buildRecordHtml('Demo <profile> & "record"\nIt\'s local.');

  expect(html).toContain('<!DOCTYPE html>');
  expect(html).toContain('lang="vi"');
  expect(html).toContain('&lt;profile&gt; &amp; &quot;record&quot;');
  expect(html).toContain('It&#39;s local.');
  expect(html).toContain('Không phải hồ sơ bệnh án');
  expect(html).not.toContain('<profile>');
});

test('renders a structured, HTML-escaped medical record PDF layout when given structured data', () => {
  const html = buildRecordHtml({
    personName: 'Nguyen <An>',
    exportedAt: '07/12/2026',
    metrics: { height: '170 cm', weight: '70 kg', age: '30 tuổi', bmi: '24.2 kg/m²' },
    conditionLabel: 'Tiểu đường',
    hospitalDietCode: 'DD01-X',
    conditionEntries: [{ name: 'Tiểu đường type 2', status: 'Ổn định' }],
    dynamicNutrients: ['Năng lượng: 1800–2000 kcal'],
    fixedNutrients: ['Natri: ≤ 2000 mg'],
    appliedHardLimits: ['Tinh bột (Glucid): 150–210 g'],
    allergies: ['Tôm'],
    labRecords: [{ title: 'Xét nghiệm máu', sourceDate: '2026-12-06', results: [{ name: '<Glucose>', value: '7.5', unit: 'mmol/L', referenceRange: '3.9–5.5' }] }],
  });

  expect(html).toContain('Nguyen &lt;An&gt;');
  expect(html).toContain('&lt;Glucose&gt;');
  expect(html).toContain('7.5 mmol/L');
  expect(html).toContain('DD01-X');
  expect(html).toContain('1. Chỉ số nhân trắc');
  expect(html).toContain('lab-table');
  expect(html).not.toContain('<Glucose>');
});

test('generates a local PDF and opens the share sheet with PDF metadata', async () => {
  const printToFileAsync = jest.fn().mockResolvedValue({ uri: 'file:///cache/record.pdf' });
  const isSharingAvailable = jest.fn().mockResolvedValue(true);
  const shareAsync = jest.fn().mockResolvedValue(undefined);

  await createAndShareMedicalRecord('Demo profile', { printToFileAsync, isSharingAvailable, shareAsync });

  expect(printToFileAsync).toHaveBeenCalledWith(expect.objectContaining({ html: expect.stringContaining('Demo profile') }));
  expect(shareAsync).toHaveBeenCalledWith('file:///cache/record.pdf', expect.objectContaining({ mimeType: 'application/pdf' }));
});

test('does not create a file when the device cannot share files', async () => {
  const printToFileAsync = jest.fn();
  const isSharingAvailable = jest.fn().mockResolvedValue(false);
  const shareAsync = jest.fn();

  await expect(createAndShareMedicalRecord('Demo profile', { printToFileAsync, isSharingAvailable, shareAsync }))
    .rejects.toMatchObject({ code: 'SHARING_UNAVAILABLE' });

  expect(printToFileAsync).not.toHaveBeenCalled();
  expect(shareAsync).not.toHaveBeenCalled();
});

test('reports PDF generation and share failures without logging profile content', async () => {
  const isSharingAvailable = jest.fn().mockResolvedValue(true);
  const shareAsync = jest.fn();
  await expect(createAndShareMedicalRecord('Sensitive demo value', {
    printToFileAsync: jest.fn().mockResolvedValue({ uri: '' }), isSharingAvailable, shareAsync,
  })).rejects.toMatchObject({ code: 'PDF_GENERATION_FAILED' });
  expect(shareAsync).not.toHaveBeenCalled();

  await expect(createAndShareMedicalRecord('Sensitive demo value', {
    printToFileAsync: jest.fn().mockResolvedValue({ uri: 'file:///cache/record.pdf' }),
    isSharingAvailable,
    shareAsync: jest.fn().mockRejectedValue(new Error('native failure')),
  })).rejects.toMatchObject({ code: 'SHARING_FAILED' });
});
