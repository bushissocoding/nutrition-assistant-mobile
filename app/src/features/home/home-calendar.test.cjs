const test = require('node:test');
const assert = require('node:assert/strict');
const { formatDateLabel, formatWeekdayLabel, getAccountMonthOptions, getDateInMonth, getMonthDateOptions, monthLabel } = require('./home-calendar.cjs');

test('lists account months through the current month with the year in every label', () => {
  const options = getAccountMonthOptions('2024-03-18T08:30:00.000Z', new Date(2026, 10, 25));

  assert.equal(options[0].value, '2024-03');
  assert.equal(options[0].label, 'tháng 3 năm 2024');
  assert.equal(options.at(-1).value, '2026-11');
  assert.equal(options.at(-1).label, 'tháng 11 năm 2026');
  assert.equal(options.length, 33);
});

test('formats Home calendar dates and weekdays in Vietnamese', () => {
  const date = new Date(2026, 10, 25, 12);

  assert.equal(monthLabel('2026-11'), 'tháng 11 năm 2026');
  assert.equal(formatWeekdayLabel(date), 'Thứ 4');
  assert.equal(formatWeekdayLabel(date, 'long'), 'Thứ Tư');
  assert.equal(formatDateLabel('2026-11-25'), '25 tháng 11 năm 2026');
});

test('limits selectable dates to account creation and today at the month boundaries', () => {
  assert.deepEqual(getMonthDateOptions('2024-03', '2024-03-18T08:30:00.000Z', new Date(2026, 10, 25)).slice(0, 2), ['2024-03-18', '2024-03-19']);
  const currentDates = getMonthDateOptions('2026-11', '2024-03-18T08:30:00.000Z', new Date(2026, 10, 25));
  assert.equal(currentDates.at(-1), '2026-11-25');
});

test('keeps the selected day when possible and clamps to account and current-date bounds', () => {
  const today = new Date(2026, 10, 25);
  assert.equal(getDateInMonth('2024-03', '2026-11-01', '2024-03-18', today), '2024-03-18');
  assert.equal(getDateInMonth('2025-02', '2026-10-31', '2024-03-18', today), '2025-02-28');
  assert.equal(getDateInMonth('2026-11', '2024-03-01', '2024-03-18', today), '2026-11-01');
});
