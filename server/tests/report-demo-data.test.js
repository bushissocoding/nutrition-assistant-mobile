'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildReportDemoRows, DEMO_WINDOW_DAYS, SOURCE, summarizeMonthlySpending } = require('../scripts/report-demo-data.cjs');

const userId = '00000000-0000-4000-8000-000000000001';

test('report demo data stays within the two-month window and has full-to-low nutrient days', () => {
  const rows = buildReportDemoRows({ userId, asOfDate: '2026-12-05' });
  assert.equal(rows.length, DEMO_WINDOW_DAYS * 3);
  assert.equal(rows[0].consumed_at.slice(0, 10), '2026-10-07');
  assert.equal(rows.at(-1).consumed_at.slice(0, 10), '2026-12-05');
  assert.ok(rows.every(row => row.source.id === SOURCE.id && row.notes.includes('DỮ LIỆU DEMO')));

  const dayTotal = date => rows.filter(row => row.consumed_at.startsWith(date)).reduce((totals, row) => {
    for (const [key, value] of Object.entries(row.nutrients)) totals[key] += value;
    return totals;
  }, { energyKcal: 0, proteinG: 0, carbohydrateG: 0, fatG: 0, fiberG: 0, sodiumMg: 0 });
  assert.equal(dayTotal('2026-11-29').energyKcal, 1950);
  assert.equal(dayTotal('2026-12-05').energyKcal, 585);
  assert.equal(dayTotal('2026-11-29').proteinG, 72);
  assert.equal(dayTotal('2026-12-05').proteinG, 21.6);
});

test('report demo expenses support pie slices and over-under month comparisons', () => {
  const rows = buildReportDemoRows({ userId, asOfDate: '2026-12-05' });
  const monthly = summarizeMonthlySpending(rows);
  assert.deepEqual(monthly['2026-10'], { totalVnd: 2375000, eatOutVnd: 1250000, homeCookedVnd: 1125000, entries: 75 });
  assert.deepEqual(monthly['2026-11'], { totalVnd: 3900000, eatOutVnd: 2400000, homeCookedVnd: 1500000, entries: 90 });
  assert.deepEqual(monthly['2026-12'], { totalVnd: 750000, eatOutVnd: 450000, homeCookedVnd: 300000, entries: 15 });
});

test('report demo seed requires an account UUID and a valid fixed date', () => {
  assert.throws(() => buildReportDemoRows({ userId: 'not-an-id', asOfDate: '2026-12-05' }), /UUID/);
  assert.throws(() => buildReportDemoRows({ userId, asOfDate: '2026-02-30' }), /Ngày không hợp lệ/);
});
