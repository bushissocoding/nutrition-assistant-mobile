#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DATASET_PATH = path.resolve(__dirname, '../..', 'database/data/hospital-diets/hospital_diets.json');
const CONDITION_TYPES = new Set([
  'heart-failure-stage-1-2', 'heart-failure-stage-3', 'heart-failure-stage-4',
  'acute-kidney-disease', 'chronic-kidney-disease-stage-1-2',
  'chronic-kidney-disease-stage-3-4', 'diabetes', 'hypertension', 'other',
]);
const NUTRIENT_UNITS = Object.freeze({
  energyKcal: 'kcal', proteinG: 'g', carbohydrateG: 'g', fatG: 'g', fiberG: 'g', sodiumMg: 'mg',
});
const MACRO_UNITS = new Set(['% energy', 'g/kg/day', 'g/day']);

function fail(message) {
  throw new Error(`Hospital diet dataset: ${message}`);
}

function validateRange(value, expectedUnit, label, { optional = false } = {}) {
  if (value === null && optional) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be a numeric range.`);
  if (value.unit !== expectedUnit) fail(`${label} unit must be ${expectedUnit}.`);
  const hasMin = value.min !== null && value.min !== undefined;
  const hasMax = value.max !== null && value.max !== undefined;
  if (!hasMin && !hasMax) {
    if (value.min === null && value.max === null) return;
    fail(`${label} must have at least one numeric bound.`);
  }
  for (const key of ['min', 'max']) {
    if (value[key] === null || value[key] === undefined) continue;
    if (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || value[key] < 0) fail(`${label}.${key} must be a non-negative finite number.`);
    if (expectedUnit === '% energy' && value[key] > 100) fail(`${label}.${key} must be in the 0..100 percent range.`);
  }
  if (value.comparator !== undefined && !['<', '<=', '>', '>=', '≤', '≥'].includes(value.comparator)) fail(`${label}.comparator is invalid.`);
  if (hasMin && hasMax && value.min > value.max) fail(`${label} minimum cannot exceed maximum.`);
}

function validateSuggestionMap(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object.`);
  for (const [nutrient, range] of Object.entries(value)) {
    const unit = NUTRIENT_UNITS[nutrient];
    if (!unit) fail(`${label} has unsupported nutrient ${nutrient}.`);
    validateRange(range, unit, `${label}.${nutrient}`);
  }
}

/** Validate the hospital diet catalog without reading files or invoking the CLI. */
function validateHospitalDietDataset(dataset) {
  if (!dataset || typeof dataset !== 'object' || Array.isArray(dataset)) fail('root must be an object.');
  if (dataset.schemaVersion !== 1 || dataset.catalogScope !== 'hospital-diet-guidelines'
    || !Number.isInteger(dataset.expectedTotalCodes) || dataset.expectedTotalCodes <= 0
    || !['starter-chronic-subset', 'partial-2879-pdf', 'complete-2879-pdf'].includes(dataset.coverageStatus)) fail('root metadata is invalid.');
  if (!dataset.sourceDocument || dataset.sourceDocument.title !== 'Quyết định 2879/QĐ-BYT'
    || dataset.sourceDocument.decisionNumber !== '2879/QĐ-BYT'
    || dataset.sourceDocument.issuedDate !== '2006-08-10'
    || dataset.sourceDocument.relatedRegulation !== '18/2020/TT-BYT'
    || !['pending-verification', 'permitted'].includes(dataset.sourceDocument.rightsStatus)) fail('sourceDocument metadata is invalid.');
  if (dataset.coverageStatus === 'complete-2879-pdf' && dataset.expectedTotalCodes !== dataset.records?.length) fail('complete PDF count must match expectedTotalCodes.');
  if (dataset.review && !['pending-source-verification', 'source-verified-awaiting-clinical', 'clinically-reviewed'].includes(dataset.review.status)) fail('root review status is invalid.');
  if (!Array.isArray(dataset.records) || dataset.records.length === 0) fail('records must be a non-empty array.');

  const ids = new Set();
  const codes = new Set();
  for (const [index, record] of dataset.records.entries()) {
    const label = `records[${index}]`;
    if (!record || typeof record !== 'object' || Array.isArray(record)) fail(`${label} must be an object.`);
    if (typeof record.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(record.id)) fail(`${label}.id must be kebab-case.`);
    if (ids.has(record.id)) fail(`duplicate id ${record.id}.`);
    ids.add(record.id);
    if (record.code === null) {
      if (record.codeStatus !== 'provisional-pending-2879-pdf') fail(`${label} null code must be provisional.`);
    } else {
      if (typeof record.code !== 'string' || !record.code.trim()) fail(`${label}.code must be a non-empty string or null.`);
      if (codes.has(record.code)) fail(`duplicate code ${record.code}.`);
      codes.add(record.code);
    }
    if (!['verified-code', 'provisional-pending-2879-pdf'].includes(record.codeStatus)) fail(`${label}.codeStatus is invalid.`);
    if (record.codeStatus === 'verified-code' && record.code === null) fail(`${label} verified code is missing.`);
    if (typeof record.name !== 'string' || !record.name.trim() || typeof record.diseaseGroup !== 'string'
      || !record.diseaseGroup || typeof record.diseaseGroupLabel !== 'string' || !record.diseaseGroupLabel) fail(`${label} names and disease group are required.`);
    for (const field of ['ageGroup', 'feedingRoute', 'dietConsistency']) {
      if (typeof record[field] !== 'string' || !record[field].trim()) fail(`${label}.${field} is required.`);
    }
    if (!['oral', 'enteral-tube', 'parenteral', 'mixed'].includes(record.feedingRoute)) fail(`${label}.feedingRoute is invalid.`);
    if (!['liquid', 'soft', 'normal', 'unspecified'].includes(record.dietConsistency)) fail(`${label}.dietConsistency is invalid.`);
    if (!Array.isArray(record.conditionTypes)
      || record.conditionTypes.some(condition => !CONDITION_TYPES.has(condition))) fail(`${label}.conditionTypes contains an invalid or unspecified condition.`);
    if (!record.provenance || record.provenance.documentNumber !== '2879/QĐ-BYT'
      || !('page' in record.provenance) || !('section' in record.provenance) || !('tableRef' in record.provenance)
      || !('extractedBy' in record.provenance) || typeof record.provenance.note !== 'string') fail(`${label}.provenance is incomplete.`);
    if (record.provenance.page !== null && (!Number.isInteger(record.provenance.page) || record.provenance.page < 1)) fail(`${label}.provenance.page must be a positive integer or null.`);
    for (const field of ['sourceCodeRaw', 'sourceCodeAnomaly']) {
      if (record.provenance[field] !== undefined && typeof record.provenance[field] !== 'string') fail(`${label}.provenance.${field} must be a string.`);
    }
    if (!record.review || !['pending-source-verification', 'source-verified-awaiting-clinical', 'clinically-reviewed'].includes(record.review.status)
      || !('reviewedBy' in record.review) || !('reviewedOn' in record.review)
      || typeof record.review.plannerEligible !== 'boolean') fail(`${label}.review is invalid.`);
    if (record.review.plannerEligible !== false) fail(`${label}.review.plannerEligible must remain false.`);

    const guidelines = record.guidelines;
    if (!guidelines || typeof guidelines !== 'object' || Array.isArray(guidelines)) fail(`${label}.guidelines is required.`);
    for (const [field, unit] of [['energyKcal', 'kcal'], ['fiberG', 'g'], ['sodiumMg', 'mg'], ['fluidMl', 'ml'], ['kaliMg', 'mg'], ['phosphatMg', 'mg'], ['cholesterolMg', 'mg']]) {
      if (guidelines[field] !== undefined) validateRange(guidelines[field], unit, `${label}.guidelines.${field}`, { optional: true });
    }
    if (guidelines.mealsPerDay !== undefined && guidelines.mealsPerDay !== null) {
      if (typeof guidelines.mealsPerDay === 'number') {
        if (!Number.isFinite(guidelines.mealsPerDay) || guidelines.mealsPerDay < 0) fail(`${label}.guidelines.mealsPerDay must be a non-negative number or range.`);
      } else if (typeof guidelines.mealsPerDay === 'object' && !Array.isArray(guidelines.mealsPerDay)) {
        const { min, max } = guidelines.mealsPerDay;
        if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || min > max) fail(`${label}.guidelines.mealsPerDay range is invalid.`);
      } else fail(`${label}.guidelines.mealsPerDay must be a number, range, or null.`);
    }
    if (guidelines.weightBasisNote !== undefined && guidelines.weightBasisNote !== null && typeof guidelines.weightBasisNote !== 'string') fail(`${label}.guidelines.weightBasisNote must be a string or null.`);
    if (!guidelines.macros || typeof guidelines.macros !== 'object' || Array.isArray(guidelines.macros)) fail(`${label}.guidelines.macros is required.`);
    for (const macro of ['protein', 'carbohydrate', 'fat']) {
      const range = guidelines.macros[macro];
      if (!range || !MACRO_UNITS.has(range.unit)) fail(`${label}.guidelines.macros.${macro} has an invalid unit.`);
      validateRange(range, range.unit, `${label}.guidelines.macros.${macro}`);
    }
    for (const field of ['allowedFoods', 'restrictedOrAvoidedFoods', 'contraindicationsOrExceptions']) {
      if (!Array.isArray(guidelines[field]) || guidelines[field].some(item => typeof item !== 'string' || !item.trim())) fail(`${label}.guidelines.${field} must be an array of non-empty strings.`);
    }
    if (guidelines.macroPrinciples !== undefined && (!Array.isArray(guidelines.macroPrinciples)
      || guidelines.macroPrinciples.some(item => typeof item !== 'string' || !item.trim()))) fail(`${label}.guidelines.macroPrinciples must be an array of non-empty strings.`);
    if (guidelines.mealDistributionNote !== null && typeof guidelines.mealDistributionNote !== 'string') fail(`${label}.guidelines.mealDistributionNote must be a string or null.`);
    validateSuggestionMap(record.appHardLimitSuggestions, `${label}.appHardLimitSuggestions`);
    if (Object.keys(record.appHardLimitSuggestions).length !== 0) fail(`${label}.appHardLimitSuggestions must be empty.`);
    if (record.demoPrefillExample !== undefined) {
      if (!record.demoPrefillExample || typeof record.demoPrefillExample.disclaimer !== 'string'
        || !record.demoPrefillExample.disclaimer.trim() || !/demo|illustrat|synthetic|minh họa/i.test(record.demoPrefillExample.disclaimer)) {
        fail(`${label}.demoPrefillExample needs a clear demonstration disclaimer.`);
      }
      validateSuggestionMap(record.demoPrefillExample.limits, `${label}.demoPrefillExample.limits`);
    }
  }
  return true;
}

function main() {
  const dataset = JSON.parse(fs.readFileSync(DATASET_PATH, 'utf8'));
  validateHospitalDietDataset(dataset);
  process.stdout.write(`Valid hospital diet dataset: ${dataset.records.length} records; expected ${dataset.expectedTotalCodes}.\n`);
}

if (require.main === module) {
  try { main(); }
  catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
}

module.exports = { validateHospitalDietDataset };
