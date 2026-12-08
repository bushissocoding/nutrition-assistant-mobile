'use strict';

const MEAL_REMINDER_TYPES = Object.freeze(['BREAKFAST', 'LUNCH', 'SNACK', 'DINNER']);

const MEAL_REMINDER_META = Object.freeze({
  BREAKFAST: Object.freeze({ label: 'Bữa sáng', defaultTime: '08:30', icon: 'sun' }),
  LUNCH: Object.freeze({ label: 'Bữa trưa', defaultTime: '12:00', icon: 'salad' }),
  SNACK: Object.freeze({ label: 'Bữa phụ', defaultTime: '15:30', icon: 'apple' }),
  DINNER: Object.freeze({ label: 'Bữa tối', defaultTime: '18:30', icon: 'moon' }),
});

const DEFAULT_MEAL_REMINDER_SETTINGS = Object.freeze({
  enabled: true,
  meals: Object.freeze({
    BREAKFAST: Object.freeze({ enabled: true, time: '08:30' }),
    LUNCH: Object.freeze({ enabled: true, time: '12:00' }),
    SNACK: Object.freeze({ enabled: true, time: '15:30' }),
    DINNER: Object.freeze({ enabled: true, time: '18:30' }),
  }),
});

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

function isValidReminderTime(value) {
  return typeof value === 'string' && TIME_PATTERN.test(value);
}

function formatTimeParts(hour, minute) {
  const safeHour = ((Number(hour) % 24) + 24) % 24;
  const safeMinute = ((Number(minute) % 60) + 60) % 60;
  return `${String(safeHour).padStart(2, '0')}:${String(safeMinute).padStart(2, '0')}`;
}

function parseTimeParts(value, fallback = '08:30') {
  const match = TIME_PATTERN.exec(isValidReminderTime(value) ? value : fallback);
  if (!match) return { hour: 8, minute: 30 };
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function parseTimeToMinutes(value) {
  const match = TIME_PATTERN.exec(String(value || ''));
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function normalizeMealReminderSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const rawMeals = source.meals && typeof source.meals === 'object' ? source.meals : {};
  const meals = {};
  for (const type of MEAL_REMINDER_TYPES) {
    const defaults = DEFAULT_MEAL_REMINDER_SETTINGS.meals[type];
    const entry = rawMeals[type] && typeof rawMeals[type] === 'object' ? rawMeals[type] : {};
    meals[type] = {
      enabled: typeof entry.enabled === 'boolean' ? entry.enabled : defaults.enabled,
      time: isValidReminderTime(entry.time) ? entry.time : defaults.time,
    };
  }
  return {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_MEAL_REMINDER_SETTINGS.enabled,
    meals,
  };
}

function formatLocalDateKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = value => String(value).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function reminderDeliveryKey(dateKey, mealType) {
  return `${dateKey}:${mealType}`;
}

function getDueMealReminders(settings, now = new Date(), deliveredKeys = []) {
  const normalized = normalizeMealReminderSettings(settings);
  if (!normalized.enabled) return [];
  const currentDate = now instanceof Date ? now : new Date(now);
  const dateKey = formatLocalDateKey(currentDate);
  const nowMinutes = currentDate.getHours() * 60 + currentDate.getMinutes();
  const deliveredSet = new Set(Array.isArray(deliveredKeys) ? deliveredKeys : []);
  const due = [];

  for (const mealType of MEAL_REMINDER_TYPES) {
    const config = normalized.meals[mealType];
    if (!config.enabled) continue;
    const scheduledMinutes = parseTimeToMinutes(config.time);
    if (scheduledMinutes === null) continue;
    const key = reminderDeliveryKey(dateKey, mealType);
    if (deliveredSet.has(key)) continue;
    // Trigger on exact minute match (or within 1 minute grace window for timer/resume jitter)
    if (nowMinutes >= scheduledMinutes && nowMinutes - scheduledMinutes <= 1) {
      due.push({ mealType, time: config.time, dateKey, deliveryKey: key });
    }
  }
  return due;
}

function getNextReminderDelayMs(settings, now = new Date(), deliveredKeys = []) {
  const normalized = normalizeMealReminderSettings(settings);
  if (!normalized.enabled) return null;
  const currentDate = now instanceof Date ? now : new Date(now);
  const dateKey = formatLocalDateKey(currentDate);
  const deliveredSet = new Set(Array.isArray(deliveredKeys) ? deliveredKeys : []);
  let minDelayMs = null;

  for (const mealType of MEAL_REMINDER_TYPES) {
    const config = normalized.meals[mealType];
    if (!config.enabled) continue;
    const { hour, minute } = parseTimeParts(config.time, MEAL_REMINDER_META[mealType].defaultTime);

    const todayTarget = new Date(
      currentDate.getFullYear(),
      currentDate.getMonth(),
      currentDate.getDate(),
      hour,
      minute,
      0,
      0,
    );
    const todayKey = reminderDeliveryKey(dateKey, mealType);
    let target = todayTarget;
    if (deliveredSet.has(todayKey) || todayTarget.getTime() <= currentDate.getTime()) {
      target = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth(),
        currentDate.getDate() + 1,
        hour,
        minute,
        0,
        0,
      );
    }
    const delay = Math.max(1000, target.getTime() - currentDate.getTime());
    if (minDelayMs === null || delay < minDelayMs) minDelayMs = delay;
  }

  return minDelayMs;
}

function buildMealReminderNotification(mealType, time, now = new Date()) {
  const meta = MEAL_REMINDER_META[mealType] || { label: 'Bữa ăn', icon: 'bell' };
  const currentDate = now instanceof Date ? now : new Date(now);
  const dateKey = formatLocalDateKey(currentDate);
  return {
    id: `meal-reminder-${dateKey}-${mealType}-${currentDate.getTime()}`,
    kind: 'nutrition',
    mealType,
    actionRoute: 'planner',
    actionLabel: 'Xem thực đơn',
    title: `Đến giờ ${meta.label}`,
    body: `Đã đến ${time} – giờ ${meta.label.toLowerCase()}. Hãy xem thực đơn gợi ý cho bữa ăn này.`,
    readAt: null,
    createdAt: currentDate.toISOString(),
    source: 'local-meal-reminder',
  };
}

module.exports = {
  DEFAULT_MEAL_REMINDER_SETTINGS,
  MEAL_REMINDER_META,
  MEAL_REMINDER_TYPES,
  buildMealReminderNotification,
  formatLocalDateKey,
  formatTimeParts,
  getDueMealReminders,
  getNextReminderDelayMs,
  isValidReminderTime,
  normalizeMealReminderSettings,
  parseTimeParts,
  parseTimeToMinutes,
  reminderDeliveryKey,
};
