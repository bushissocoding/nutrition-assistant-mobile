'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { aggregateMonthlySpending, getBudgetAllocation, getMonthOptions, getNiceChartScale, getPreviousMonth, compareAmounts, validateMonthlyReport } = require('./report-model.cjs');

test('month options begin at the account registration month and end at the current month', () => {
  const boundaryRegistrationDate = new Date('2024-11-30T18:00:00.000Z');
  const boundaryRegistrationMonth = `${boundaryRegistrationDate.getFullYear()}-${String(boundaryRegistrationDate.getMonth() + 1).padStart(2, '0')}`;
  const expectedBoundaryMonths = boundaryRegistrationMonth === '2024-11'
    ? ['2024-11', '2024-12', '2025-01', '2025-02']
    : ['2024-12', '2025-01', '2025-02'];

  assert.deepEqual(getMonthOptions('2024-11-30T10:00:00Z', new Date(2025, 1, 14)).map(option => option.value), [
    '2024-11', '2024-12', '2025-01', '2025-02',
  ]);
  assert.deepEqual(getMonthOptions('2026-12-01T00:00:00Z', new Date(2025, 1, 14)).map(option => option.value), ['2025-02']);
  assert.deepEqual(getMonthOptions('2024-11-30T18:00:00.000Z', new Date(2025, 1, 14)).map(option => option.value), expectedBoundaryMonths);
});

test('previous month handles January and leap February boundaries', () => {
  assert.equal(getPreviousMonth('2025-01'), '2024-12');
  assert.equal(getPreviousMonth('2024-03'), '2024-02');
  assert.equal(getPreviousMonth('bad-month'), null);
});

test('splits a monthly budget into daily and three-meal guidance', () => {
  assert.deepEqual(getBudgetAllocation(2700000, '2024-02'), {
    dailyVnd: 93103,
    perMealVnd: 31034,
    daysInMonth: 29,
  });
  assert.equal(getBudgetAllocation(null, '2024-02'), null);
  assert.equal(getBudgetAllocation(0, '2024-02'), null);
  assert.equal(getBudgetAllocation(2700000, 'invalid'), null);
});

test('builds readable five-step chart scales from the selected nutrient values', () => {
  assert.deepEqual(getNiceChartScale([62, 0, null]), { maximum: 80, ticks: [80, 60, 40, 20, 0] });
  assert.deepEqual(getNiceChartScale([2300, 400, 1800]).ticks, [3000, 2250, 1500, 750, 0]);
  assert.deepEqual(getNiceChartScale([null, 0]), { maximum: 4, ticks: [4, 3, 2, 1, 0] });
});

test('monthly spending totals include only valid integer totals from report days', () => {
  assert.deepEqual(aggregateMonthlySpending([
    { spending: { totalVnd: 1000, eatOutVnd: 400, homeCookedVnd: 600, pricedEntries: 2 } },
    { spending: { totalVnd: 300, eatOutVnd: 0, homeCookedVnd: 300, pricedEntries: 1 } },
    { spending: { totalVnd: -1, eatOutVnd: 2.5, homeCookedVnd: 0, pricedEntries: 1 } },
  ]), { totalVnd: 1300, eatOutVnd: 400, homeCookedVnd: 900, pricedEntries: 3, maxDailyVnd: 1000, spendingDays: 2 });
});

test('monthly report validation requires every calendar day and consistent price totals', () => {
  const spending = { totalVnd: 1200, eatOutVnd: 500, homeCookedVnd: 700, pricedEntries: 2 };
  const report = { days: Array.from({ length: 29 }, (_, index) => ({ date: `2024-02-${String(index + 1).padStart(2, '0')}`, spending })) };
  assert.equal(validateMonthlyReport(report, '2024-02'), true);
  assert.equal(validateMonthlyReport({ days: report.days.slice(1) }, '2024-02'), false);
  assert.equal(validateMonthlyReport({ days: [{ ...report.days[0], spending: { ...spending, totalVnd: 1500 } }, ...report.days.slice(1)] }, '2024-02'), false);
});

test('percentage comparisons handle increases, decreases, and zero baselines', () => {
  assert.deepEqual(compareAmounts(150, 100), { difference: 50, percent: 50 });
  assert.deepEqual(compareAmounts(50, 100), { difference: -50, percent: -50 });
  assert.deepEqual(compareAmounts(0, 0), { difference: 0, percent: 0 });
  assert.deepEqual(compareAmounts(50, 0), { difference: 50, percent: null });
});
