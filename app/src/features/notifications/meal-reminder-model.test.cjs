'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_MEAL_REMINDER_SETTINGS,
  buildMealReminderNotification,
  formatTimeParts,
  getDueMealReminders,
  getNextReminderDelayMs,
  isValidReminderTime,
  normalizeMealReminderSettings,
  parseTimeParts,
} = require('./meal-reminder-model.cjs');

test('validates and normalizes meal reminder settings with defaults for all 4 meals', () => {
  assert.equal(isValidReminderTime('08:30'), true);
  assert.equal(isValidReminderTime('23:59'), true);
  assert.equal(isValidReminderTime('24:00'), false);
  assert.equal(isValidReminderTime('8:30'), false);

  const normalized = normalizeMealReminderSettings({
    enabled: false,
    meals: {
      BREAKFAST: { enabled: false, time: '07:15' },
      LUNCH: { enabled: true, time: 'invalid' },
    },
  });

  assert.equal(normalized.enabled, false);
  assert.deepEqual(normalized.meals.BREAKFAST, { enabled: false, time: '07:15' });
  assert.deepEqual(normalized.meals.LUNCH, { enabled: true, time: DEFAULT_MEAL_REMINDER_SETTINGS.meals.LUNCH.time });
  assert.deepEqual(normalized.meals.SNACK, DEFAULT_MEAL_REMINDER_SETTINGS.meals.SNACK);
  assert.deepEqual(normalized.meals.DINNER, DEFAULT_MEAL_REMINDER_SETTINGS.meals.DINNER);
});

test('formats and parses time parts safely', () => {
  assert.equal(formatTimeParts(24, 0), '00:00');
  assert.equal(formatTimeParts(-1, -5), '23:55');
  assert.deepEqual(parseTimeParts('18:45'), { hour: 18, minute: 45 });
});

test('triggers due meal reminders on time and skips disabled or already delivered ones', () => {
  const settings = normalizeMealReminderSettings({
    enabled: true,
    meals: {
      BREAKFAST: { enabled: true, time: '08:30' },
      LUNCH: { enabled: false, time: '12:00' },
      SNACK: { enabled: true, time: '15:30' },
      DINNER: { enabled: true, time: '18:30' },
    },
  });

  const atBreakfast = new Date(2026, 11, 9, 8, 30, 5);
  const dueBreakfast = getDueMealReminders(settings, atBreakfast, []);
  assert.equal(dueBreakfast.length, 1);
  assert.equal(dueBreakfast[0].mealType, 'BREAKFAST');
  assert.equal(dueBreakfast[0].deliveryKey, '2026-12-09:BREAKFAST');

  // Already delivered today -> skipped
  assert.deepEqual(getDueMealReminders(settings, atBreakfast, ['2026-12-09:BREAKFAST']), []);

  // Disabled meal -> skipped
  const atLunch = new Date(2026, 11, 9, 12, 0, 0);
  assert.deepEqual(getDueMealReminders(settings, atLunch, []), []);

  // Master switch off -> nothing due
  assert.deepEqual(getDueMealReminders({ ...settings, enabled: false }, atBreakfast, []), []);
});

test('computes exact millisecond delay to the next scheduled meal reminder', () => {
  const settings = normalizeMealReminderSettings({
    enabled: true,
    meals: {
      BREAKFAST: { enabled: true, time: '08:30' },
      LUNCH: { enabled: true, time: '12:00' },
      SNACK: { enabled: false, time: '15:30' },
      DINNER: { enabled: false, time: '18:30' },
    },
  });

  const now = new Date(2026, 11, 9, 8, 29, 30, 0);
  assert.equal(getNextReminderDelayMs(settings, now, []), 30000);

  // If today's 08:30 was already delivered, next is 12:00 (3h 30m 30s)
  const expectedToLunch = (3 * 3600 + 30 * 60 + 30) * 1000;
  assert.equal(getNextReminderDelayMs(settings, now, ['2026-12-09:BREAKFAST']), expectedToLunch);
});

test('builds a meal reminder notification targeting the planner route', () => {
  const item = buildMealReminderNotification('DINNER', '18:30', new Date('2026-12-09T18:30:00.000Z'));
  assert.equal(item.kind, 'nutrition');
  assert.equal(item.mealType, 'DINNER');
  assert.equal(item.actionRoute, 'planner');
  assert.equal(item.actionLabel, 'Xem thực đơn');
  assert.equal(item.source, 'local-meal-reminder');
  assert.match(item.title, /Bữa tối/);
  assert.match(item.body, /18:30/);
});
