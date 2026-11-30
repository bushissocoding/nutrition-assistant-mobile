const { createHash } = require('node:crypto');
const { NUTRIENTS, validateFoodCatalog } = require('./food-catalog');

// Only unambiguous keys are automatic. Other spellings need an explicit reviewed mapping.
const COMPONENTS = {
  'nang-luong': 'energyKcal', 'chat-dam': 'proteinG', 'chat-beo': 'fatG',
  'chat-bot-duong': 'carbohydrateG', xo: 'fiberG', natri: 'sodiumMg',
};
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const text = value => typeof value === 'string' && value.trim().length > 0;

function componentValue(component, nutrientKey) {
  const unit = component.unit_name === 'Kcal' ? 'kcal' : component.unit_name;
  const target = NUTRIENTS[nutrientKey].unit;
  const mass = { g: 1, mg: 0.001, 'μg': 0.000001, 'µg': 0.000001 };
  const factor = unit === target ? 1 : mass[unit] && mass[target] ? mass[unit] / mass[target] : null;
  if (factor === null) throw new Error(`Unsupported unit ${unit} for ${nutrientKey}.`);
  const raw = component.amount;
  if (raw === null || raw === undefined || raw === '') {
    return { value: null, unit: target, status: 'missing', reason: 'Source component is blank or null.' };
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) throw new Error(`Invalid numeric amount for ${nutrientKey}.`);
  const value = raw * factor;
  if (!Number.isFinite(value) || value > NUTRIENTS[nutrientKey].max) throw new Error(`Out-of-range ${nutrientKey}.`);
  return { value, unit: target, status: 'reported' };
}

function auditNutrition(rows) {
  if (!Array.isArray(rows)) throw new Error('Nutrition input must be an array.');
  const report = { records: rows.length, duplicateIds: 0, duplicateCodes: 0, missingIdentity: 0,
    missingComponents: 0, blankAmounts: 0, invalidAmounts: 0, duplicateNutrients: 0,
    invalidUnitsOrRanges: 0, unmappedComponentKeys: {}, componentUnits: {}, absentNutrients: {}, issues: [] };
  const ids = new Set();
  const codes = new Set();
  for (const [rowIndex, row] of rows.entries()) {
    if (!row || !text(row._id) || !text(row.code) || !text(row.name_vi)) report.missingIdentity++;
    for (const [field, seen, count] of [['_id', ids, 'duplicateIds'], ['code', codes, 'duplicateCodes']]) {
      if (text(row?.[field])) { if (seen.has(row[field])) { report[count]++; report.issues.push({ rowIndex, field, code: 'duplicate-identity' }); } seen.add(row[field]); }
    }
    if (!Array.isArray(row?.nutritional_components)) report.missingComponents++;
    const seenNutrients = new Set();
    for (const [componentIndex, component] of (Array.isArray(row?.nutritional_components) ? row.nutritional_components : []).entries()) {
      const key = component?.key || '(missing)';
      const unitKey = `${key}:${component?.unit_name || '(missing)'}`;
      report.componentUnits[unitKey] = (report.componentUnits[unitKey] || 0) + 1;
      if (component?.amount === '' || component?.amount == null) report.blankAmounts++;
      else if (typeof component.amount !== 'number' || !Number.isFinite(component.amount) || component.amount < 0) report.invalidAmounts++;
      const nutrient = Object.hasOwn(COMPONENTS, key) ? COMPONENTS[key] : null;
      if (!nutrient) { report.unmappedComponentKeys[key] = (report.unmappedComponentKeys[key] || 0) + 1; continue; }
      if (seenNutrients.has(nutrient)) { report.duplicateNutrients++; report.issues.push({ rowIndex, componentIndex, code: 'duplicate-nutrient' }); }
      seenNutrients.add(nutrient);
      try { componentValue(component, nutrient); } catch { report.invalidUnitsOrRanges++; report.issues.push({ rowIndex, componentIndex, code: 'unit-or-range-under-100g-schema' }); }
    }
    for (const key of Object.keys(NUTRIENTS)) if (!seenNutrients.has(key)) report.absentNutrients[key] = (report.absentNutrients[key] || 0) + 1;
  }
  return report;
}

function buildDatabaseCatalog(bytes, manifest, sourceRegistry) {
  if (!manifest || manifest.schemaVersion !== 1 || manifest.inputSha256 !== sha256(bytes)) throw new Error('Manifest schema or input SHA-256 does not match.');
  for (const field of ['sourceId', 'edition', 'accessedOn', 'version']) if (!text(manifest[field])) throw new Error(`Manifest ${field} is required.`);
  const source = sourceRegistry?.records?.find(item => item.id === manifest.sourceId);
  if (!source || source.kind !== 'external' || source.rights?.redistributionStatus !== 'permitted') throw new Error('Written redistribution permission must be recorded before converting data.');
  if (!source.rights.permittedEditions?.includes(manifest.edition)
    || !source.rights.permittedInputSha256?.includes(manifest.inputSha256)) {
    throw new Error('Edition and input SHA-256 must fall within the recorded permission scope.');
  }
  if (manifest.basis?.amount !== 100 || manifest.basis?.unit !== 'g' || manifest.basis?.ediblePortion !== true || !text(manifest.basisEvidence)) {
    throw new Error('Confirmed 100 g edible-portion basis and evidence are required; do not infer a serving basis.');
  }
  const rows = JSON.parse(bytes.toString('utf8'));
  if (!Array.isArray(rows) || !rows.length) throw new Error('Nutrition input must be a non-empty array.');
  const rowIds = new Set();
  const rowCodes = new Set();
  const foods = rows.map((row, index) => {
    if (!text(row?._id) || !text(row.code) || !text(row.name_vi) || rowIds.has(row._id) || rowCodes.has(row.code)) throw new Error(`Missing/duplicate source identity at row ${index}.`);
    rowIds.add(row._id); rowCodes.add(row.code);
    const mapping = manifest.records?.[row.code];
    if (!mapping || !text(mapping.interpretationMethod)) throw new Error(`Reviewed identity, preparation, serving and interpretation mapping required for ${row.code}.`);
    if (!Array.isArray(row.nutritional_components)) throw new Error(`Missing nutritional_components for ${row.code}.`);
    const values = Object.fromEntries(Object.entries(NUTRIENTS).map(([key, spec]) => [key,
      { value: null, unit: spec.unit, status: 'missing', reason: 'Component not supplied by source.' }]));
    const mapped = new Set();
    for (const [componentIndex, component] of row.nutritional_components.entries()) {
      const key = component?.key;
      const nutrient = Object.hasOwn(mapping.componentMap || {}, key) ? mapping.componentMap[key] : Object.hasOwn(COMPONENTS, key) ? COMPONENTS[key] : null;
      if (nutrient === null) {
        if (!mapping.ignoredComponentKeys?.includes(key)) throw new Error(`Unmapped component ${key} in ${row.code}; record its reviewed disposition.`);
        continue;
      }
      if (!Object.hasOwn(NUTRIENTS, nutrient) || mapped.has(nutrient)) throw new Error(`Invalid/duplicate nutrient mapping ${nutrient} in ${row.code}.`);
      mapped.add(nutrient);
      values[nutrient] = { ...componentValue(component, nutrient), sourceReference: `sha256:${manifest.inputSha256}#/${index}/nutritional_components/${componentIndex}`,
        originalUnit: component.unit_name, method: `Unit conversion to ${NUTRIENTS[nutrient].unit}; ${manifest.basisEvidence}` };
    }
    const provenance = { sourceId: source.id, sourceRecordId: row._id, edition: manifest.edition,
      accessedOn: manifest.accessedOn, sourceReference: `sha256:${manifest.inputSha256}#/${index}`,
      method: `Source code ${row.code}; ${mapping.interpretationMethod}; basis: ${manifest.basisEvidence}` };
    return { id: mapping.id, version: mapping.version, name: row.name_vi,
      originalName: { vi: row.name_vi, en: row.name_en || null }, aliases: mapping.aliases,
      category: mapping.category, allergens: mapping.allergens, tags: mapping.tags,
      preparation: mapping.preparation, serving: mapping.serving, review: mapping.review,
      nutrition: { basis: manifest.basis, values },
      provenance: { groups: {
        identity: { ...provenance, method: 'Original source name preserved; aliases are internal interpretations.' },
        nutrition: { ...provenance, method: `Component mapping and explicit unit conversion; basis: ${manifest.basisEvidence}` },
        preparation: { sourceId: 'project-curated-labels', sourceRecordId: row.code,
          edition: mapping.version, sourceReference: `manifest#/records/${row.code}/preparation`, method: mapping.interpretationMethod },
        serving: { sourceId: 'project-estimated-portions', sourceRecordId: row.code,
          edition: mapping.version, sourceReference: `manifest#/records/${row.code}/serving`, method: mapping.interpretationMethod },
      } },
      interpretation: { sourceId: 'project-curated-labels', method: mapping.interpretationMethod, ignoredComponentKeys: mapping.ignoredComponentKeys || [] },
    };
  });
  const catalog = { schemaVersion: 1, version: manifest.version, status: 'licensed',
    notice: 'Dữ liệu đã qua bước kiểm tra quyền và rà soát; không dùng để chẩn đoán hoặc điều trị.',
    limitations: manifest.limitations, foods };
  if (!Array.isArray(manifest.limitations) || !manifest.limitations.length || manifest.limitations.some(item => !text(item))) throw new Error('Reviewed comparison limitations are required.');
  const validation = validateFoodCatalog(catalog, { sourceRegistry, strictImport: true, requireApprovedReview: true });
  if (validation.errors.length) throw new Error(validation.errors.join('\n'));
  return catalog;
}

module.exports = { auditNutrition, buildDatabaseCatalog, componentValue, sha256 };
