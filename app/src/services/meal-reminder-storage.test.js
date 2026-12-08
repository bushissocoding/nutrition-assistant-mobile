import * as SecureStore from './secure-storage';
import {
  appendMealReminderItems,
  clearDeliveredMealKey,
  loadMealReminderSettings,
  loadMealReminderState,
  markAllMealRemindersRead,
  markMealReminderRead,
  saveMealReminderSettings,
} from './meal-reminder-storage';

jest.mock('./secure-storage', () => {
  const store = new Map();
  return {
    getItemAsync: jest.fn(async key => (store.has(key) ? store.get(key) : null)),
    setItemAsync: jest.fn(async (key, value) => { store.set(key, value); }),
    deleteItemAsync: jest.fn(async key => { store.delete(key); }),
    __reset: () => store.clear(),
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  SecureStore.__reset();
});

test('loads defaults and saves normalized meal reminder settings per account', async () => {
  const initial = await loadMealReminderSettings('acc-1');
  expect(initial.enabled).toBe(true);
  expect(initial.meals.BREAKFAST.time).toBe('08:30');

  const saved = await saveMealReminderSettings('acc-1', {
    enabled: true,
    meals: {
      BREAKFAST: { enabled: true, time: '07:00' },
      LUNCH: { enabled: false, time: '12:30' },
    },
  });
  expect(saved.meals.BREAKFAST.time).toBe('07:00');
  expect(saved.meals.LUNCH.enabled).toBe(false);

  const reloaded = await loadMealReminderSettings('acc-1');
  expect(reloaded).toEqual(saved);
});

test('stores triggered meal reminders, marks read, and clears rescheduled keys', async () => {
  const item1 = {
    id: 'meal-reminder-2026-12-09-BREAKFAST-1',
    kind: 'nutrition',
    actionRoute: 'planner',
    actionLabel: 'Xem thực đơn',
    title: 'Đến giờ Bữa sáng',
    body: 'Đã đến 08:30',
    readAt: null,
    createdAt: '2026-12-09T08:30:00.000Z',
    source: 'local-meal-reminder',
  };

  await appendMealReminderItems('acc-1', [item1], ['2026-12-09:BREAKFAST']);
  let state = await loadMealReminderState('acc-1');
  expect(state.items).toHaveLength(1);
  expect(state.deliveredKeys).toEqual(['2026-12-09:BREAKFAST']);

  await markMealReminderRead('acc-1', item1.id);
  state = await loadMealReminderState('acc-1');
  expect(state.items[0].readAt).toBeTruthy();

  await clearDeliveredMealKey('acc-1', '2026-12-09:BREAKFAST');
  state = await loadMealReminderState('acc-1');
  expect(state.deliveredKeys).toEqual([]);

  await appendMealReminderItems('acc-1', [{ ...item1, id: 'meal-reminder-2' }], []);
  await markAllMealRemindersRead('acc-1');
  state = await loadMealReminderState('acc-1');
  expect(state.items.every(entry => Boolean(entry.readAt))).toBe(true);
});
