
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import MealPlanScreen from './MealPlanScreen';
import { api } from '../../services/api';
import { dateInWeek, weekdayIndex, toDateKey } from './menu-week-model.cjs';

jest.mock('../../services/api', () => ({
  api: {
    createMyMealPlan: jest.fn(),
    getMyMealPlans: jest.fn(),
    getMyPersonalization: jest.fn(),
  },
}));

const profile = { mode: 'healthy', allergies: [], redFlags: [] };
const generatedPlan = {
  contractVersion: 1,
  status: 'feasible',
  planFeasible: true,
  plan: [
    {
      id: 'breakfast',
      slot: 'Bữa sáng',
      name: 'Cơm trứng và bắp cải',
      instructions: ['Dùng cơm đã nấu chín.'],
      portions: [{ foodId: 'rice-steamed', food: 'Cơm trắng', grams: 100 }],
      nutrients: { energyKcal: 130, proteinG: 2.7, carbohydrateG: 28.2, fatG: 0.3 },
    },
    {
      id: 'lunch',
      slot: 'Bữa trưa',
      name: 'Tô salad',
      instructions: ['Trộn các nguyên liệu vừa đủ cho một phần ăn.'],
      portions: [{ foodId: 'tomato', food: 'Cà chua', grams: 80 }],
      nutrients: { energyKcal: 300, proteinG: 10, carbohydrateG: 45, fatG: 8 },
    },
  ],
  dailyTotals: { energyKcal: 430, proteinG: 12.7, carbohydrateG: 73.2, fatG: 8.3 },
  limitations: ['Gợi ý demo; không phải tư vấn điều trị.'],
  metadata: { catalogVersion: 'catalog-1', algorithmVersion: 'meal-planner-v2' },
};
const persistedPlan = {
  ...generatedPlan,
  savedPlan: { id: 'saved-plan-1', createdAt: '2026-11-24T00:00:00.000Z', catalogVersion: 'synthetic-test-v1' },
};

beforeEach(() => {
  jest.clearAllMocks();
  api.getMyMealPlans.mockResolvedValue({ items: [] });
  api.getMyPersonalization.mockResolvedValue({
    preferences: { dietaryVariety: 'varied', foodPreferences: ['Vietnamese', 'easy_cook'] },
  });
});

afterEach(() => {
  jest.useRealTimers();
});

test('matches the meal reference and opens the food detail layout', async () => {
  const screen = render(<MealPlanScreen profile={profile} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  expect(screen.getByRole('header', { name: 'Thực Đơn' })).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Thực Đơn' }).props.style).toEqual(expect.objectContaining({
    position: 'absolute',
    left: 0,
    right: 0,
  }));
  expect(screen.getByRole('button', { name: 'Hiện tại' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByText('Trứng và bánh mì')).toBeTruthy();
  expect(screen.getByText('Tô salad')).toBeTruthy();
  expect(screen.getByText('Calories Tracker')).toBeTruthy();
  expect(screen.getByText('Macronutrient tracking')).toBeTruthy();
  expect(screen.getByText('Thực đơn mẫu minh họa')).toBeTruthy();

  fireEvent.press(screen.getByRole('button', { name: 'Xem công thức Trứng và bánh mì' }));
  expect(screen.getByRole('header', { name: 'FOOD' })).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Nguyên liệu' })).toBeTruthy();
  expect(screen.getByText('Trứng gà')).toBeTruthy();
  expect(screen.getByText('Bánh mì')).toBeTruthy();
  expect(screen.getByText('Cà chua')).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Mô tả chi tiết' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại lịch ăn' }));
  expect(screen.getByRole('header', { name: 'Thực Đơn' })).toBeTruthy();
});

test('switches between the current and next week while preserving the weekday', async () => {
  const today = new Date();
  const nextDate = dateInWeek(today, 'next', weekdayIndex(today));
  const screen = render(<MealPlanScreen profile={profile} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  fireEvent.press(screen.getByRole('button', { name: 'Tuần tới' }));
  expect(screen.getByRole('button', { name: 'Tuần tới' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('button', { name: 'Hiện tại' }).props.accessibilityState.selected).toBe(false);
  expect(screen.getByText('TUẦN TỚI')).toBeTruthy();
  expect(screen.getByText('Chưa có thực đơn cho ngày này')).toBeTruthy();

  const selectedDay = screen.getAllByRole('button').find(button =>
    button.props.accessibilityState?.selected
    && button.props.accessibilityLabel?.includes(String(nextDate.getDate()))
    && button.props.accessibilityLabel?.includes('tháng'));
  expect(selectedDay).toBeTruthy();

  fireEvent.press(screen.getByRole('button', { name: 'Hiện tại' }));
  expect(screen.getByText('TUẦN HIỆN TẠI')).toBeTruthy();
  expect(screen.getByText('Trứng và bánh mì')).toBeTruthy();
});

test('keeps a past current-week menu readable and disables create and delete actions', () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 11, 2, 12));
  const pastDate = new Date(2026, 11, 1);
  const pastKey = toDateKey(pastDate);
  const pastLabel = pastDate.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }) + ', đã qua, chỉ xem';
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={{ [pastKey]: generatedPlan }} />);

  fireEvent.press(screen.getByRole('button', { name: pastLabel }));

  expect(screen.getByText('Ngày đã qua — chỉ xem, không thể chỉnh sửa thực đơn.')).toBeTruthy();
  expect(screen.getByText('Cơm trứng và bắp cải')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Tạo lại thực đơn cho ngày này' }).props.accessibilityState.disabled).toBe(true);
  expect(screen.getByRole('button', { name: 'Xóa món trong ngày' }).props.accessibilityState.disabled).toBe(true);
});

test('delete confirmation lists meals and removes only the checked items', async () => {
  const onWeeklyMenusChange = jest.fn();
  const screen = render(
    <MealPlanScreen profile={profile} initialPlan={generatedPlan} onWeeklyMenusChange={onWeeklyMenusChange} />,
  );

  fireEvent.press(screen.getByRole('button', { name: 'Xóa món trong ngày' }));
  expect(screen.getByRole('header', { name: 'Xóa món khỏi thực đơn?' })).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: 'Bữa sáng · Cơm trứng và bắp cải' }).props.accessibilityState.checked).toBe(false);
  expect(screen.getByRole('checkbox', { name: 'Bữa trưa · Tô salad' })).toBeTruthy();

  fireEvent.press(screen.getByRole('checkbox', { name: 'Bữa sáng · Cơm trứng và bắp cải' }));
  expect(screen.getByRole('checkbox', { name: 'Bữa sáng · Cơm trứng và bắp cải' }).props.accessibilityState.checked).toBe(true);
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Xóa 1 món đã chọn' }));
  });

  expect(screen.queryByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Xem công thức Tô salad' })).toBeTruthy();
  expect(screen.getAllByText('300 kcal').length).toBeGreaterThan(0);
  await waitFor(() => expect(onWeeklyMenusChange).toHaveBeenCalled());
});

test('restores the latest saved plan into today when the screen opens', async () => {
  api.getMyMealPlans.mockResolvedValue({
    items: [{ ...persistedPlan.savedPlan, plan: generatedPlan }],
  });
  const screen = render(<MealPlanScreen profile={profile} />);

  await waitFor(() => expect(screen.getByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeTruthy());
  expect(api.getMyMealPlans).toHaveBeenCalledWith({ limit: 20, offset: 0 });
  expect(screen.queryByText('Thực đơn mẫu minh họa')).toBeNull();
});

test('updates the home plan when a menu is generated for today', async () => {
  api.createMyMealPlan.mockResolvedValue(persistedPlan);
  const onPlanGenerated = jest.fn();
  const screen = render(<MealPlanScreen profile={profile} onPlanGenerated={onPlanGenerated} />);

  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Tạo lại thực đơn cho ngày này' }));
  });

  await waitFor(() => expect(onPlanGenerated).toHaveBeenCalledWith(persistedPlan));
});

test('creates and associates a menu with the selected next-week day', async () => {
  api.createMyMealPlan.mockResolvedValue(persistedPlan);
  const onPlanGenerated = jest.fn();
  const onWeeklyMenusChange = jest.fn();
  const today = new Date();
  const nextKey = toDateKey(dateInWeek(today, 'next', weekdayIndex(today)));
  const screen = render(
    <MealPlanScreen
      profile={profile}
      onPlanGenerated={onPlanGenerated}
      onWeeklyMenusChange={onWeeklyMenusChange}
    />,
  );

  fireEvent.press(screen.getByRole('button', { name: 'Tuần tới' }));
  await act(async () => {
    fireEvent.press(screen.getAllByRole('button', { name: 'Tạo thực đơn cho ngày này' })[0]);
  });

  await waitFor(() => expect(api.createMyMealPlan).toHaveBeenCalledTimes(1));
  expect(api.createMyMealPlan.mock.calls[0][0]).toEqual({
    contractVersion: 1,
    dietaryVariety: expect.any(String),
    preferences: expect.any(String),
  });
  expect(api.createMyMealPlan.mock.calls[0][0]).not.toHaveProperty('allergies');
  expect(api.createMyMealPlan.mock.calls[0][0]).not.toHaveProperty('hardLimits');
  expect(onPlanGenerated).not.toHaveBeenCalled();
  await waitFor(() => {
    expect(onWeeklyMenusChange).toHaveBeenCalledWith(expect.objectContaining({
      [nextKey]: persistedPlan,
    }));
  });

  screen.rerender(
    <MealPlanScreen
      profile={profile}
      initialPlan={persistedPlan}
      weeklyMenus={{ [nextKey]: persistedPlan }}
      onWeeklyMenusChange={onWeeklyMenusChange}
    />,
  );
  fireEvent.press(screen.getByRole('button', { name: 'Hiện tại' }));
  await waitFor(() => expect(screen.getByText('Thực đơn mẫu minh họa')).toBeTruthy());
});

test('keeps an infeasible result out of the menu and reports why', async () => {
  api.createMyMealPlan.mockResolvedValue({
    status: 'infeasible',
    planFeasible: false,
    plan: [],
    infeasibility: { message: 'Không có món an toàn cho Bữa tối.' },
  });
  const screen = render(<MealPlanScreen profile={profile} />);

  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Tạo lại thực đơn cho ngày này' }));
  });
  expect(screen.getByText('Không có món an toàn cho Bữa tối.')).toBeTruthy();
  expect(screen.getByText('Trứng và bánh mì')).toBeTruthy();
});
