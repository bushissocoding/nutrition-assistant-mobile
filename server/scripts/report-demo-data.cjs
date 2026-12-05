'use strict';

const { createHash } = require('node:crypto');

const SOURCE = Object.freeze({
  id: 'synthetic-report-demo',
  label: 'Dữ liệu mô phỏng báo cáo · không phải nguồn dinh dưỡng thật',
  edition: 'demo-v1',
});
const CATALOG_VERSION = 'synthetic-report-demo-v1';
const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const NUTRIENTS = Object.freeze([
  ['energyKcal', 'kcal'],
  ['proteinG', 'g'],
  ['carbohydrateG', 'g'],
  ['fatG', 'g'],
  ['fiberG', 'g'],
  ['sodiumMg', 'mg'],
]);
const MEALS = Object.freeze([
  { type: 'BREAKFAST', key: 'breakfast', name: 'Món mô phỏng · bữa sáng', nutrients: [500, 18, 65, 15, 7, 420] },
  { type: 'LUNCH', key: 'lunch', name: 'Món mô phỏng · bữa trưa', nutrients: [750, 28, 95, 24, 10, 700] },
  { type: 'DINNER', key: 'dinner', name: 'Món mô phỏng · bữa tối', nutrients: [700, 26, 80, 23, 9, 650] },
]);
const COMPLETENESS_BY_WEEKDAY = Object.freeze([1, 0.6, 0.45, 0.9, 0.4, 0.8, 0.3]);
const PRICE_SCHEDULE = Object.freeze([
  { monthsBack: 0, prices: [30_000, 90_000, 30_000] },
  { monthsBack: 1, prices: [25_000, 80_000, 25_000] },
  { monthsBack: 2, prices: [20_000, 50_000, 25_000] },
]);
const DEMO_MONTHLY_BUDGET_VND = 650_000;
const DEMO_WINDOW_DAYS = 60;

function parseDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Ngày cần có dạng YYYY-MM-DD.');
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error('Ngày không hợp lệ.');
  return date;
}

function getLocalDateKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function getMonthIndex(date) {
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

function getMealPriceVnd(date, mealIndex, asOfDate) {
  const monthsBack = getMonthIndex(asOfDate) - getMonthIndex(date);
  const schedule = PRICE_SCHEDULE.find(item => item.monthsBack === monthsBack) || PRICE_SCHEDULE.at(-1);
  return schedule.prices[mealIndex];
}

function createFoodSnapshot(meal, nutrients) {
  const foodId = `${SOURCE.id}:${meal.key}`;
  const source = { ...SOURCE, recordId: meal.key };
  return {
    id: foodId,
    name: meal.name,
    version: CATALOG_VERSION,
    category: 'demo-only',
    tags: ['synthetic', 'report-demo'],
    preparation: { state: 'synthetic', description: 'Giá trị được tạo để thử giao diện báo cáo.' },
    serving: { amount: 100, unit: 'g', household: 'khẩu phần mô phỏng' },
    nutrition: {
      basis: { amount: 100, unit: 'g', ediblePortion: true },
      values: Object.fromEntries(NUTRIENTS.map(([key, unit], index) => [key, { value: nutrients[key], unit, status: 'synthetic' }])),
    },
    source,
  };
}

function buildReportDemoRows({ userId, asOfDate = getLocalDateKey() }) {
  if (typeof userId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    throw new Error('Cần user ID dạng UUID của tài khoản Supabase local.');
  }
  const lastDate = parseDateKey(asOfDate);
  const rows = [];
  for (let offset = DEMO_WINDOW_DAYS - 1; offset >= 0; offset -= 1) {
    const date = new Date(lastDate);
    date.setUTCDate(date.getUTCDate() - offset);
    const dateKey = date.toISOString().slice(0, 10);
    const factor = COMPLETENESS_BY_WEEKDAY[date.getUTCDay()];
    MEALS.forEach((meal, mealIndex) => {
      const nutrients = Object.fromEntries(NUTRIENTS.map(([key], index) => [key, Math.round(meal.nutrients[index] * factor * 10) / 10]));
      const requestKey = `report-demo-v1:${dateKey}:${meal.key}`;
      const foodId = `${SOURCE.id}:${meal.key}`;
      const mealSource = meal.key === 'lunch' ? 'eat_out' : 'home_cooked';
      rows.push({
        user_id: userId,
        request_key: requestKey,
        intent_hash: createHash('sha256').update(`${requestKey}|${factor}|${getMealPriceVnd(date, mealIndex, lastDate)}`).digest('hex'),
        food_id: foodId,
        food_name: meal.name,
        portion_grams: 100,
        meal_type: meal.type,
        food_price_vnd: getMealPriceVnd(date, mealIndex, lastDate),
        meal_source: mealSource,
        consumed_at: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 5)).toISOString(),
        time_zone: TIME_ZONE,
        notes: 'DỮ LIỆU DEMO · chỉ để xem giao diện, không phải thông tin dinh dưỡng thật.',
        nutrients,
        source: { ...SOURCE, recordId: meal.key },
        food_snapshot: createFoodSnapshot(meal, nutrients),
        catalog_version: CATALOG_VERSION,
      });
    });
  }
  return rows;
}

function summarizeMonthlySpending(rows) {
  const months = {};
  for (const row of rows) {
    const month = row.consumed_at.slice(0, 7);
    const spending = months[month] || (months[month] = { totalVnd: 0, eatOutVnd: 0, homeCookedVnd: 0, entries: 0 });
    spending.totalVnd += row.food_price_vnd;
    spending[row.meal_source === 'eat_out' ? 'eatOutVnd' : 'homeCookedVnd'] += row.food_price_vnd;
    spending.entries += 1;
  }
  return months;
}

module.exports = {
  CATALOG_VERSION,
  DEMO_MONTHLY_BUDGET_VND,
  DEMO_WINDOW_DAYS,
  SOURCE,
  TIME_ZONE,
  buildReportDemoRows,
  getLocalDateKey,
  summarizeMonthlySpending,
};
