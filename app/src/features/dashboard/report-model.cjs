'use strict';

function parseMonth(value) {
  const match = /^(\d{4})-(\d{2})/.exec(String(value ?? ''));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1 || month < 1 || month > 12) return null;
  return { year, month };
}

function monthKey(year, month) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

function getMonthOptions(accountCreatedAt, today = new Date()) {
  const current = { year: today.getFullYear(), month: today.getMonth() + 1 };
  let start = parseMonth(accountCreatedAt) || current;
  if (typeof accountCreatedAt === 'string' && accountCreatedAt.includes('T')) {
    const registrationDate = new Date(accountCreatedAt);
    if (Number.isFinite(registrationDate.getTime())) start = { year: registrationDate.getFullYear(), month: registrationDate.getMonth() + 1 };
  }
  if (start.year > current.year || (start.year === current.year && start.month > current.month)) start = current;

  const options = [];
  for (let year = start.year, month = start.month; year < current.year || (year === current.year && month <= current.month);) {
    options.push({ value: monthKey(year, month), label: `Tháng ${month}/${year}` });
    if (month === 12) { year += 1; month = 1; }
    else month += 1;
  }
  return options;
}

function getPreviousMonth(value) {
  const parsed = parseMonth(value);
  if (!parsed) return null;
  return parsed.month === 1 ? monthKey(parsed.year - 1, 12) : monthKey(parsed.year, parsed.month - 1);
}

function niceStep(value) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const fraction = value / power;
  const multiplier = [1, 2, 2.5, 5, 7.5, 10].find(candidate => candidate >= fraction) || 10;
  return multiplier * power;
}

function getNiceChartScale(values) {
  const maximumValue = Math.max(0, ...values.filter(value => Number.isFinite(value)));
  const step = niceStep(maximumValue / 4);
  const maximum = step * 4;
  return { maximum, ticks: Array.from({ length: 5 }, (_, index) => maximum - step * index) };
}

function getBudgetAllocation(monthlyBudgetVnd, month) {
  const parsed = parseMonth(month);
  if (!parsed || !/^\d{4}-\d{2}$/.test(String(month)) || !Number.isSafeInteger(monthlyBudgetVnd) || monthlyBudgetVnd <= 0) return null;
  const daysInMonth = new Date(parsed.year, parsed.month, 0).getDate();
  const dailyVnd = Math.floor(monthlyBudgetVnd / daysInMonth);
  return { dailyVnd, perMealVnd: Math.floor(dailyVnd / 3), daysInMonth };
}

function aggregateMonthlySpending(days) {
  const totals = { totalVnd: 0, eatOutVnd: 0, homeCookedVnd: 0, pricedEntries: 0, maxDailyVnd: 0, spendingDays: 0 };
  for (const day of Array.isArray(days) ? days : []) {
    const spending = day?.spending;
    if (!['totalVnd', 'eatOutVnd', 'homeCookedVnd', 'pricedEntries'].every(key => Number.isSafeInteger(spending?.[key]) && spending[key] >= 0)
      || spending.totalVnd !== spending.eatOutVnd + spending.homeCookedVnd) continue;
    for (const key of ['totalVnd', 'eatOutVnd', 'homeCookedVnd', 'pricedEntries']) totals[key] += spending[key];
    if (spending.totalVnd > 0) {
      totals.maxDailyVnd = Math.max(totals.maxDailyVnd, spending.totalVnd);
      totals.spendingDays += 1;
    }
  }
  return totals;
}

function validateMonthlyReport(report, month) {
  const parsed = parseMonth(month);
  if (!parsed || !Array.isArray(report?.days)) return false;
  const lastDay = new Date(0);
  lastDay.setUTCHours(0, 0, 0, 0);
  lastDay.setUTCFullYear(parsed.year, parsed.month, 0);
  if (report.days.length !== lastDay.getUTCDate()) return false;
  return report.days.every((day, index) => {
    const spending = day?.spending;
    return day.date === `${month}-${String(index + 1).padStart(2, '0')}`
      && ['totalVnd', 'eatOutVnd', 'homeCookedVnd', 'pricedEntries'].every(key => Number.isSafeInteger(spending?.[key]) && spending[key] >= 0)
      && spending.totalVnd === spending.eatOutVnd + spending.homeCookedVnd;
  });
}

function compareAmounts(current, previous) {
  if (!Number.isSafeInteger(current) || current < 0 || !Number.isSafeInteger(previous) || previous < 0) return null;
  const difference = current - previous;
  const percent = previous === 0 ? (current === 0 ? 0 : null) : Math.round((difference / previous) * 1000) / 10;
  return { difference, percent };
}

module.exports = { aggregateMonthlySpending, compareAmounts, getBudgetAllocation, getMonthOptions, getNiceChartScale, getPreviousMonth, validateMonthlyReport };
