'use strict';

const MAX_DAILY_BUDGET_VND = 10000000;

function getDailyMealBudgetVnd(monthlyBudgetVnd, date = new Date()) {
  if (!Number.isSafeInteger(monthlyBudgetVnd) || monthlyBudgetVnd < 100000 || !Number.isFinite(date?.getTime?.())) return null;
  const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const dailyBudgetVnd = Math.floor(monthlyBudgetVnd / daysInMonth);
  return dailyBudgetVnd > 0 && dailyBudgetVnd <= MAX_DAILY_BUDGET_VND ? dailyBudgetVnd : null;
}

module.exports = { MAX_DAILY_BUDGET_VND, getDailyMealBudgetVnd };
