'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { formatLocalDateKey, getRecentLocalDays, getLocalWeek, getMondayWeek, isFutureLocalDate, loadDiaryHistory } = require('./diary-history.cjs');

test('identifies valid local calendar dates after today', () => {
  const today = new Date(2026, 11, 4, 12);

  assert.equal(isFutureLocalDate('2026-12-03', today), false);
  assert.equal(isFutureLocalDate('2026-12-04', today), false);
  assert.equal(isFutureLocalDate('2026-12-05', today), true);
  assert.equal(isFutureLocalDate('2026-02-30', today), false);
});

test('builds seven local dates across month and year boundaries in chronological order', () => {
  const days = getRecentLocalDays(new Date(2026, 0, 3, 23, 45), 7);

  assert.deepEqual(days.map(day => day.date), [
    '2025-12-28', '2025-12-29', '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03',
  ]);
  assert.equal(days.at(-1).current, true);
  assert.equal(days[0].dateObject.getHours(), 12);
});

test('builds a local Sunday to Saturday calendar week across a month boundary', () => {
  const week = getLocalWeek(new Date(2026, 2, 1, 1));

  assert.deepEqual(week.map(day => day.date), [
    '2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07',
  ]);
  assert.equal(formatLocalDateKey(new Date(2026, 2, 1, 0)), '2026-03-01');
});

test('builds diary weeks from Monday through Sunday across a month boundary', () => {
  const week = getMondayWeek(new Date(2026, 11, 4, 13));

  assert.deepEqual(week.map(day => day.date), [
    '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06',
  ]);
  assert.equal(week[0].label, 'Thứ 2');
  assert.equal(week[6].label, 'CN');
});

test('steps through the daylight-saving transition without skipping a local date', () => {
  const previousTimeZone = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    const days = getRecentLocalDays(new Date(2026, 2, 9, 12), 4);
    assert.deepEqual(days.map(day => day.date), ['2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09']);
  } finally {
    if (previousTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousTimeZone;
  }
});

test('loads unique report dates in one authenticated request with the supplied timezone', async () => {
  const totals = { energyKcal: 100, proteinG: 10, carbohydrateG: 20, fatG: 3, fiberG: 4, sodiumMg: 5 };
  const calls = [];
  const api = { getMyNutritionReport: query => {
    calls.push(query);
    return Promise.resolve({ days: [
      { date: '2026-05-31', hasEntries: true, totals },
      { date: '2026-06-01', hasEntries: false, totals: null },
    ] });
  } };

  const history = await loadDiaryHistory(api, ['2026-05-31', '2026-06-01', '2026-05-31'], 'Asia/Ho_Chi_Minh');

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { date: '2026-06-01', timeZone: 'Asia/Ho_Chi_Minh', days: 2 });
  assert.deepEqual(history.byDate['2026-05-31'].totals, totals);
  assert.deepEqual(history.byDate['2026-06-01'], { hasEntries: false, totals: null });
  assert.deepEqual(history.errorsByDate, {});
});

test('rejects malformed report totals but preserves legitimate unknown nutrient values', async () => {
  const history = await loadDiaryHistory({
    getMyNutritionReport: async () => ({ days: [{ date: '2026-06-01', hasEntries: true, totals: { energyKcal: null } }] }),
  }, ['2026-06-01'], 'UTC');

  assert.equal(history.byDate['2026-06-01'], undefined);
  assert.match(history.errorsByDate['2026-06-01'], /không đúng định dạng/i);
  const unknown = await loadDiaryHistory({
    getMyNutritionReport: async () => ({ days: [{ date: '2026-06-01', hasEntries: true, totals: { energyKcal: null, proteinG: 2, carbohydrateG: 3, fatG: 1, fiberG: null, sodiumMg: 5 } }] }),
  }, ['2026-06-01'], 'UTC');
  assert.equal(unknown.byDate['2026-06-01'].totals.energyKcal, null);
});
