export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function buildStructuredRecordBody(data) {
  const personName = escapeHtml(data.personName || 'Hồ sơ cá nhân');
  const exportedAt = escapeHtml(data.exportedAt || '');
  const metrics = data.metrics || {};
  const conditionLabel = escapeHtml(data.conditionLabel || 'Chưa khai báo');
  const hospitalDietCode = data.hospitalDietCode ? escapeHtml(data.hospitalDietCode) : '';
  const conditionEntries = Array.isArray(data.conditionEntries) ? data.conditionEntries : [];
  const dynamicNutrients = Array.isArray(data.dynamicNutrients) ? data.dynamicNutrients : [];
  const fixedNutrients = Array.isArray(data.fixedNutrients) ? data.fixedNutrients : [];
  const appliedHardLimits = Array.isArray(data.appliedHardLimits) ? data.appliedHardLimits : [];
  const allergies = Array.isArray(data.allergies) ? data.allergies : [];
  const labRecords = Array.isArray(data.labRecords) ? data.labRecords : [];

  const conditionListHtml = conditionEntries.length
    ? `<ul class="item-list">${conditionEntries.map(item => `<li><strong>${escapeHtml(item.name)}</strong>${item.status ? `<span class="badge">${escapeHtml(item.status)}</span>` : ''}</li>`).join('')}</ul>`
    : '';

  const nutrientRowsHtml = (items, title) => (items.length
    ? `<div class="sub-group"><div class="sub-title">${escapeHtml(title)}</div><div class="pill-grid">${items.map(line => `<div class="nutrient-pill">${escapeHtml(line)}</div>`).join('')}</div></div>`
    : '');

  const hasNutrition = dynamicNutrients.length > 0 || fixedNutrients.length > 0 || appliedHardLimits.length > 0;

  const allergyHtml = allergies.length
    ? `<div class="chip-row">${allergies.map(item => `<span class="chip">${escapeHtml(item)}</span>`).join('')}</div>`
    : '<p class="muted">Chưa khai báo dị ứng thực phẩm.</p>';

  const labsHtml = labRecords.length
    ? labRecords.map(record => {
      const rows = Array.isArray(record.results) && record.results.length
        ? `<table class="lab-table">
            <thead><tr><th>Chỉ số</th><th>Kết quả</th><th>Khoảng tham chiếu</th></tr></thead>
            <tbody>${record.results.map(result => {
              const val = `${result.value}${result.unit ? ` ${result.unit}` : ''}`;
              return `<tr><td><strong>${escapeHtml(result.name)}</strong></td><td>${escapeHtml(val)}</td><td>${escapeHtml(result.referenceRange || '—')}</td></tr>`;
            }).join('')}</tbody>
          </table>`
        : '<p class="muted">Chưa có dòng chỉ số.</p>';
      return `<div class="lab-card">
        <div class="lab-head">
          <span class="lab-title">${escapeHtml(record.title || 'Hồ sơ xét nghiệm')}</span>
          <span class="lab-date">${escapeHtml(record.sourceDate || 'Chưa ghi ngày')}</span>
        </div>
        ${rows}
      </div>`;
    }).join('')
    : '<p class="muted">Chưa có kết quả xét nghiệm đã lưu.</p>';

  return `
    <header class="doc-header">
      <div>
        <div class="doc-kicker">HỒ SƠ Y TẾ CÁ NHÂN</div>
        <h1>${personName}</h1>
      </div>
      ${exportedAt ? `<div class="doc-date">Ngày xuất: ${exportedAt}</div>` : ''}
    </header>

    <section class="card">
      <h2>1. Chỉ số nhân trắc</h2>
      <div class="metrics-grid">
        <div class="metric-box"><div class="metric-label">Chiều cao</div><div class="metric-val">${escapeHtml(metrics.height || 'Chưa nhập')}</div></div>
        <div class="metric-box"><div class="metric-label">Cân nặng</div><div class="metric-val">${escapeHtml(metrics.weight || 'Chưa nhập')}</div></div>
        <div class="metric-box"><div class="metric-label">Tuổi</div><div class="metric-val">${escapeHtml(metrics.age || 'Chưa nhập')}</div></div>
        <div class="metric-box"><div class="metric-label">BMI</div><div class="metric-val">${escapeHtml(metrics.bmi || '—')}</div></div>
      </div>
    </section>

    <section class="card">
      <h2>2. Bệnh lý &amp; tình trạng</h2>
      <div class="primary-condition">${conditionLabel}</div>
      ${hospitalDietCode ? `<p class="meta-line">Mã chế độ ăn tham khảo: <strong>${hospitalDietCode}</strong></p>` : ''}
      ${conditionListHtml}
    </section>

    ${hasNutrition ? `<section class="card">
      <h2>3. Chỉ số dinh dưỡng</h2>
      ${nutrientRowsHtml(dynamicNutrients, 'Chỉ số động (quy đổi theo cân nặng · QĐ 2879)')}
      ${nutrientRowsHtml(fixedNutrients, 'Chỉ số cố định (QĐ 2879)')}
      ${nutrientRowsHtml(appliedHardLimits, 'Ràng buộc dinh dưỡng đang áp dụng')}
    </section>` : ''}

    <section class="card">
      <h2>${hasNutrition ? '4' : '3'}. Dị ứng thực phẩm</h2>
      ${allergyHtml}
    </section>

    <section class="card">
      <h2>${hasNutrition ? '5' : '4'}. Kết quả xét nghiệm</h2>
      ${labsHtml}
    </section>

    <footer class="doc-footer">
      Dữ liệu do người dùng cung cấp và xác nhận phiên âm, chưa được kiểm tra y tế. Không phải hồ sơ bệnh án, chẩn đoán hoặc chỉ định điều trị.
    </footer>`;
}

export function buildRecordHtml(content) {
  const isStructured = content && typeof content === 'object' && !Array.isArray(content);
  const bodyContent = isStructured
    ? buildStructuredRecordBody(content)
    : `<h1>Tóm tắt hồ sơ sức khỏe cá nhân</h1>
      <p class="notice">Dữ liệu do người dùng cung cấp; kết quả phiên âm chưa được kiểm tra y tế. Không phải hồ sơ bệnh án, chẩn đoán hoặc điều trị.</p>
      <section>${String(content ?? '').split(/\r?\n/).map(line => `<p>${escapeHtml(line) || '&nbsp;'}</p>`).join('')}</section>`;

  return `<!DOCTYPE html>
<html lang="vi">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Hồ sơ y tế cá nhân</title>
    <style>
      @page { margin: 18mm 16mm; }
      * { box-sizing: border-box; }
      body { color: #1e293b; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 10.5pt; line-height: 1.5; margin: 0; background: #ffffff; }
      h1 { color: #0f172a; font-size: 17pt; margin: 2pt 0 0; }
      h2 { color: #1d4ed8; font-size: 11.5pt; margin: 0 0 10pt; border-bottom: 1px solid #e2e8f0; padding-bottom: 5pt; }
      p { margin: 0 0 7pt; overflow-wrap: anywhere; }
      .notice { color: #52617b; font-size: 9.5pt; margin: 0 0 14pt; }
      .doc-header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #245cff; padding-bottom: 10pt; margin-bottom: 14pt; }
      .doc-kicker { color: #245cff; font-size: 8.5pt; font-weight: 800; letter-spacing: 0.8pt; }
      .doc-date { color: #64748b; font-size: 9.5pt; font-weight: 600; }
      .card { border: 1px solid #e2e8f0; border-radius: 10pt; padding: 12pt 14pt; margin-bottom: 12pt; page-break-inside: avoid; }
      .metrics-grid { display: flex; gap: 8pt; }
      .metric-box { flex: 1; background: #f1f5ff; border-radius: 8pt; padding: 8pt 10pt; }
      .metric-label { color: #64748b; font-size: 8.5pt; font-weight: 600; }
      .metric-val { color: #1e3a8a; font-size: 12pt; font-weight: 800; margin-top: 3pt; }
      .primary-condition { background: #eef4ff; color: #1e3a8a; font-weight: 700; font-size: 11pt; padding: 8pt 10pt; border-radius: 7pt; }
      .meta-line { color: #475569; font-size: 9.5pt; margin: 7pt 0 0; }
      .item-list { list-style: none; padding: 0; margin: 8pt 0 0; }
      .item-list li { display: flex; justify-content: space-between; align-items: center; padding: 6pt 9pt; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6pt; margin-bottom: 5pt; }
      .badge { background: #e0ecff; color: #1d4ed8; font-size: 8.5pt; font-weight: 700; padding: 2pt 8pt; border-radius: 999pt; }
      .sub-group { margin-top: 8pt; }
      .sub-title { color: #475569; font-size: 9pt; font-weight: 700; margin-bottom: 5pt; }
      .pill-grid { display: flex; flex-wrap: wrap; gap: 6pt; }
      .nutrient-pill { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6pt; padding: 5pt 8pt; font-size: 9.5pt; }
      .chip-row { display: flex; flex-wrap: wrap; gap: 6pt; }
      .chip { background: #eef4ff; color: #1e3a8a; font-weight: 700; font-size: 9.5pt; padding: 4pt 10pt; border-radius: 999pt; }
      .lab-card { border: 1px solid #e2e8f0; border-radius: 8pt; padding: 10pt; margin-bottom: 8pt; background: #fbfdff; }
      .lab-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8pt; }
      .lab-title { font-weight: 800; color: #0f172a; font-size: 10.5pt; }
      .lab-date { color: #64748b; font-size: 9pt; font-weight: 600; }
      .lab-table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
      .lab-table th { text-align: left; background: #eef4ff; color: #1e3a8a; padding: 6pt 8pt; border-bottom: 1px solid #cbd5e1; font-weight: 700; }
      .lab-table td { padding: 6pt 8pt; border-bottom: 1px solid #e2e8f0; }
      .muted { color: #64748b; font-size: 9.5pt; margin: 0; }
      .doc-footer { color: #64748b; font-size: 8.5pt; border-top: 1px solid #e2e8f0; padding-top: 8pt; margin-top: 14pt; text-align: center; }
    </style>
  </head>
  <body>
    ${bodyContent}
  </body>
</html>`;
}

function exportError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

export async function createAndShareMedicalRecord(content, { printToFileAsync, isSharingAvailable, shareAsync }) {
  let shareAvailable = false;
  try {
    shareAvailable = await isSharingAvailable();
  } catch {
    throw exportError('SHARING_UNAVAILABLE', 'Chia sẻ tệp chưa khả dụng trên thiết bị này.');
  }
  if (!shareAvailable) {
    throw exportError('SHARING_UNAVAILABLE', 'Chia sẻ tệp chưa khả dụng trên thiết bị này.');
  }

  let file;
  try {
    file = await printToFileAsync({ html: buildRecordHtml(content) });
  } catch {
    throw exportError('PDF_GENERATION_FAILED', 'Không tạo được PDF cục bộ. Hãy thử lại.');
  }
  if (typeof file?.uri !== 'string' || !file.uri.startsWith('file://')) {
    throw exportError('PDF_GENERATION_FAILED', 'Không tạo được tệp PDF cục bộ. Hãy thử lại.');
  }

  try {
    await shareAsync(file.uri, {
      mimeType: 'application/pdf',
      UTI: '.pdf',
      dialogTitle: 'Chia sẻ hồ sơ sức khỏe',
    });
  } catch {
    throw exportError('SHARING_FAILED', 'PDF đã được tạo cục bộ nhưng không mở được bảng chia sẻ. Bạn có thể thử lại.');
  }
}
