
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import MealPlanScreen from './MealPlanScreen';
import { api } from '../../services/api';
import { dateInWeek, getWeekDates, weekdayIndex, toDateKey } from './menu-week-model.cjs';

jest.mock('../../services/api', () => ({
  api: {
    createMyMealPlan: jest.fn(),
    createMyMealPlanWeek: jest.fn(),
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
      nutrients: { energyKcal: 130, proteinG: 2.7, carbohydrateG: 28.2, fatG: 0.3, fiberG: 1.2 },
    },
    {
      id: 'lunch',
      slot: 'Bữa trưa',
      name: 'Tô salad',
      instructions: ['Trộn các nguyên liệu vừa đủ cho một phần ăn.'],
      portions: [{ foodId: 'tomato', food: 'Cà chua', grams: 80 }],
      nutrients: { energyKcal: 300, proteinG: 10, carbohydrateG: 45, fatG: 8, fiberG: 4.3 },
    },
  ],
  dailyTotals: { energyKcal: 430, proteinG: 12.7, carbohydrateG: 73.2, fatG: 8.3, fiberG: 5.5 },
  limitations: ['Gợi ý demo; không phải tư vấn điều trị.'],
  metadata: { catalogVersion: 'catalog-1', algorithmVersion: 'meal-planner-milp-v1' },
};
const persistedPlan = {
  ...generatedPlan,
  savedPlan: { id: 'saved-plan-1', createdAt: '2026-11-24T00:00:00.000Z', catalogVersion: 'synthetic-test-v1' },
};

function savedPlanForDate(date) {
  return {
    ...generatedPlan,
    plan: [
      ...generatedPlan.plan.map((meal, index) => ({
        ...meal,
        id: `${date}-meal-${index}`,
        name: `${meal.name} ${date}`,
        portions: [{ foodId: `food-${date}-${index}`, food: `Thực phẩm ${date} ${index}`, grams: 100 }],
      })),
      {
        id: `${date}-dinner`,
        slot: 'Bữa tối',
        name: `Bữa tối ${date}`,
        portions: [{ foodId: `food-${date}-dinner`, food: `Thực phẩm tối ${date}`, grams: 100 }],
        nutrients: { energyKcal: 200, proteinG: 10, carbohydrateG: 20, fatG: 5, fiberG: 3 },
      },
    ],
    metadata: { ...generatedPlan.metadata, scheduledDate: date },
    savedPlan: { id: `saved-${date}`, createdAt: '2026-12-01T00:00:00.000Z', catalogVersion: 'catalog-1' },
  };
}

function savedWeekResponse(mode = 'next') {
  const dates = getWeekDates(new Date(), mode).map(toDateKey);
  return {
    status: 'feasible',
    planFeasible: true,
    weekStart: dates[0],
    days: dates.map(date => ({ date, ...savedPlanForDate(date) })),
  };
}

function savedWeekMenus(mode = 'current', overrides = {}) {
  const menus = Object.fromEntries(getWeekDates(new Date(), mode).map(date => {
    const key = toDateKey(date);
    return [key, savedPlanForDate(key)];
  }));
  return { ...menus, ...overrides };
}

function replacementPlanForDate(date) {
  const replacement = savedPlanForDate(date);
  return {
    ...replacement,
    savedPlan: { ...replacement.savedPlan, id: `replanned-${date}` },
    plan: replacement.plan.map((meal, index) => ({
      ...meal,
      id: `replanned-meal-${index}`,
      name: `Món mới ${index + 1}`,
      portions: [{ foodId: `replacement-food-${date}-${index}`, food: `Nguyên liệu mới ${index + 1}`, grams: 90 }],
    })),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  api.getMyMealPlans.mockResolvedValue({ items: [] });
  api.createMyMealPlanWeek.mockRejectedValue(new Error('Week fixture was not configured.'));
  api.getMyPersonalization.mockResolvedValue({ preferences: { monthlyBudgetVnd: null } });
});

afterEach(() => {
  jest.useRealTimers();
});

async function pressButton(screen, label) {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: label }));
    await Promise.resolve();
  });
}

test('matches the meal reference and opens the food detail layout', async () => {
  const screen = render(<MealPlanScreen profile={profile} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  expect(screen.getByRole('header', { name: 'Thực Đơn' })).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Thực Đơn' }).props.style).toEqual(expect.objectContaining({
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
  }));
  const weekdayStrip = screen.getByTestId('weekday-strip');
  expect(weekdayStrip.props.style).toEqual(expect.objectContaining({ flexDirection: 'row', width: '100%' }));
  expect(weekdayStrip.props.children).toHaveLength(7);
  expect(weekdayStrip.props.children[0].props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({ flex: 1 }),
  ]));
  expect(screen.getByRole('button', { name: 'Tuần này' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByText('Trứng và bánh mì')).toBeTruthy();
  expect(screen.getByText('Tô salad')).toBeTruthy();
  expect(screen.getByText('Tổng quan dinh dưỡng')).toBeTruthy();
  expect(screen.getByText('Dưỡng chất chính')).toBeTruthy();
  expect(screen.getByText('Chất đạm')).toBeTruthy();
  expect(screen.getByText('43 g')).toBeTruthy();
  expect(screen.getByText('Chất béo')).toBeTruthy();
  expect(screen.getByText('41 g')).toBeTruthy();
  expect(screen.getByText('Chất xơ')).toBeTruthy();
  expect(screen.getByText('5 g')).toBeTruthy();
  expect(screen.getByText('Tinh bột')).toBeTruthy();
  expect(screen.getByText('115 g')).toBeTruthy();
  expect(screen.queryByText('Thực đơn mẫu minh họa')).toBeNull();
  expect(screen.queryByText(/Các thanh chỉ dùng mốc/)).toBeNull();
  expect(screen.queryByText(/Số liệu minh họa,/)).toBeNull();
  expect(screen.queryByText(/Thông tin dinh dưỡng chỉ mang tính tham khảo/)).toBeNull();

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

test('shows the saved hospital diet code as a read-only profile reference', async () => {
  const screen = render(<MealPlanScreen profile={{ ...profile, hospitalDietCode: 'DD01-X' }} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(screen.getByText(/Mã tham khảo hồ sơ: DD01-X/)).toBeTruthy();
});

test('switches between the current and next week while preserving the weekday', async () => {
  const today = new Date();
  const nextDate = dateInWeek(today, 'next', weekdayIndex(today));
  const onWeeklyMenusChange = jest.fn();
  const currentWeek = savedWeekResponse('current');
  const nextWeek = savedWeekResponse('next');
  api.createMyMealPlanWeek.mockResolvedValueOnce(currentWeek)
    .mockResolvedValueOnce(nextWeek);
  const screen = render(<MealPlanScreen onWeeklyMenusChange={onWeeklyMenusChange} />);
  await waitFor(() => expect(api.createMyMealPlanWeek).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByText('Đã tạo và lưu đề xuất cho cả tuần.')).toBeTruthy());

  const nextWeekKeys = getWeekDates(today, 'next').map(toDateKey);
  await pressButton(screen, 'Tuần sau');
  await waitFor(() => expect(screen.getByText('Đã tạo và lưu đề xuất cho cả tuần.')).toBeTruthy());
  expect(screen.getByRole('button', { name: 'Tuần sau' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('button', { name: 'Tuần này' }).props.accessibilityState.selected).toBe(false);
  expect(screen.getByText('TUẦN SAU')).toBeTruthy();
  expect(screen.getByText(savedPlanForDate(toDateKey(nextDate)).plan[0].name)).toBeTruthy();
  expect(screen.queryByText('Thực đơn mẫu minh họa')).toBeNull();
  expect(screen.queryByText('Chưa có thực đơn cho ngày này')).toBeNull();
  expect(screen.queryByText('Tạo thực đơn')).toBeNull();
  expect(api.createMyMealPlan).not.toHaveBeenCalled();
  expect(api.createMyMealPlanWeek).toHaveBeenCalledTimes(2);
  const nextWeekRequest = api.createMyMealPlanWeek.mock.calls[1];
  expect(nextWeekRequest[0].weekStart).toBe(nextWeek.weekStart);
  expect(nextWeekRequest[0].recentDays).toHaveLength(13);
  expect(nextWeekRequest[0].recentDays.filter(day => day.meals.length === 3)).toHaveLength(7);

  for (const date of getWeekDates(today, 'next')) {
    const accessibleDate = date.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' });
    await pressButton(screen, accessibleDate);
    const dateKey = toDateKey(date);
    expect(screen.getByRole('button', { name: 'Xem công thức ' + savedPlanForDate(dateKey).plan[0].name })).toBeTruthy();
  }

  fireEvent.press(screen.getByRole('button', {
    name: nextDate.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }),
  }));
  const selectedDay = screen.getAllByRole('button').find(button =>
    button.props.accessibilityState?.selected
    && button.props.accessibilityLabel?.includes(String(nextDate.getDate()))
    && button.props.accessibilityLabel?.includes('tháng'));
  expect(selectedDay).toBeTruthy();

  await pressButton(screen, 'Tuần này');
  expect(screen.getByText('TUẦN NÀY')).toBeTruthy();
  expect(screen.getByText(savedPlanForDate(toDateKey(dateInWeek(today, 'current', weekdayIndex(today)))).plan[0].name)).toBeTruthy();
  await pressButton(screen, 'Tuần sau');
  expect(api.createMyMealPlanWeek).toHaveBeenCalledTimes(2);
});

test('keeps a past current-week menu readable and disables editing', () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 11, 2, 12));
  const pastDate = new Date(2026, 11, 1);
  const pastKey = toDateKey(pastDate);
  const pastLabel = pastDate.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }) + ', đã qua, chỉ xem';
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={{ [pastKey]: generatedPlan }} />);

  fireEvent.press(screen.getByRole('button', { name: pastLabel }));

  expect(screen.getByText('Ngày đã qua — chỉ xem, không thể chỉnh sửa thực đơn.')).toBeTruthy();
  expect(screen.getByText('Cơm trứng và bắp cải')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }).props.accessibilityState.disabled).toBe(true);
  expect(screen.queryByRole('checkbox')).toBeNull();
});

test('normal menu actions enter an edit mode with meal checkboxes, counted deletion and grocery navigation', async () => {
  const onWeeklyMenusChange = jest.fn();
  const onOpenGrocery = jest.fn();
  const todayKey = toDateKey(new Date());
  const replacement = replacementPlanForDate(todayKey);
  api.createMyMealPlan.mockResolvedValue(replacement);
  const screen = render(
    <MealPlanScreen
      profile={profile}
      initialPlan={generatedPlan}
      weeklyMenus={savedWeekMenus('current', { [todayKey]: persistedPlan })}
      onWeeklyMenusChange={onWeeklyMenusChange}
      onOpenGrocery={onOpenGrocery}
    />,
  );

  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Đi chợ' }));
  expect(onOpenGrocery).toHaveBeenCalledTimes(1);

  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));
  expect(screen.getByRole('button', { name: 'Quay lại, hủy thay đổi' })).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Cơm trứng và bắp cải' }).props.accessibilityState.checked).toBe(false);
  expect(screen.getByRole('button', { name: 'Xóa (0)' }).props.accessibilityState.disabled).toBe(true);
  expect(screen.getByRole('button', { name: 'Xác nhận thực đơn' })).toBeTruthy();
  expect(screen.getByTestId('edit-actions').props.children.map(button => button.props.accessibilityLabel)).toEqual([
    'Quay lại, hủy thay đổi', 'Xóa (0)', 'Xác nhận thực đơn',
  ]);

  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Cơm trứng và bắp cải' }));
  expect(screen.getByRole('button', { name: 'Xóa (1)' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
  expect(screen.getByRole('header', { name: 'Lập lại thực đơn ngày này?' })).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: 'Bữa sáng · Cơm trứng và bắp cải' }).props.accessibilityState.checked).toBe(true);
  expect(screen.getByRole('checkbox', { name: 'Bữa trưa · Tô salad' })).toBeTruthy();
  await pressButton(screen, 'Lập lại thực đơn ngày này');

  await waitFor(() => expect(screen.getByText('Đã lập lại và lưu thực đơn cho ngày đã chọn.')).toBeTruthy());
  expect(screen.getByRole('button', { name: 'Xem công thức Món mới 1' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Xem công thức Món mới 2' })).toBeTruthy();
  expect(api.createMyMealPlan).toHaveBeenCalledTimes(1);
  expect(api.createMyMealPlan.mock.calls[0][0].scheduledDate).toBe(todayKey);
  expect(api.createMyMealPlan.mock.calls[0][0].recentDaySignatures.length).toBe(6);
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' })).toBeTruthy();
  await waitFor(() => expect(onWeeklyMenusChange.mock.calls.some(([menus]) => menus?.[todayKey]?.savedPlan?.id === replacement.savedPlan.id)).toBe(true));
});

test('header back remains pressable after entering edit mode', () => {
  const onBack = jest.fn();
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus()} onBack={onBack} />);

  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));

  expect(screen.getByRole('header', { name: 'Thực Đơn' }).props.pointerEvents).toBe('none');
  expect(screen.getByRole('header', { name: 'Thực Đơn' }).props.style.position).not.toBe('absolute');
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại trang chủ' }));

  expect(onBack).toHaveBeenCalledTimes(1);
});

test('back cancels a pending delete before any day plan is generated', async () => {
  const onWeeklyMenusChange = jest.fn();
  const todayKey = toDateKey(new Date());
  const screen = render(<MealPlanScreen
    profile={profile}
    weeklyMenus={savedWeekMenus('current', { [todayKey]: persistedPlan })}
    onWeeklyMenusChange={onWeeklyMenusChange}
  />);
  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));
  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Cơm trứng và bắp cải' }));
  fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
  fireEvent.press(screen.getByRole('button', { name: 'Hủy xóa món' }));
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại, hủy thay đổi' }));
  expect(screen.getByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' })).toBeTruthy();
  expect(api.createMyMealPlan).not.toHaveBeenCalled();
  expect(onWeeklyMenusChange.mock.calls.some(([menus]) => menus?.[todayKey]?.savedPlan?.id === 'saved-plan-1')).toBe(true);
});

test.each([
  ['allergies', { ...profile, allergies: ['sữa'] }],
  ['patient mode', { ...profile, mode: 'patient' }],
  ['hard limits', { ...profile, hardLimits: { energyKcal: { max: 500 } } }],
])('reruns the server planner and preserves the day when %s cannot be satisfied', async (_constraint, constrainedProfile) => {
  const todayKey = toDateKey(new Date());
  api.createMyMealPlan.mockResolvedValue({
    status: 'infeasible',
    planFeasible: false,
    plan: [],
    infeasibility: { code: 'HARD_CONSTRAINTS_UNSATISFIABLE', message: 'Không có tổ hợp món phù hợp với giới hạn.' },
  });
  const screen = render(<MealPlanScreen
    profile={constrainedProfile}
    weeklyMenus={savedWeekMenus('current', { [todayKey]: persistedPlan })}
  />);
  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));
  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Cơm trứng và bắp cải' }));
  fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
  await pressButton(screen, 'Lập lại thực đơn ngày này');

  expect(screen.getByRole('alert')).toHaveTextContent('Không có tổ hợp món phù hợp với giới hạn.');
  expect(screen.getByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeTruthy();
  expect(api.createMyMealPlan).toHaveBeenCalledTimes(1);
  expect(api.createMyMealPlan.mock.calls[0][0].scheduledDate).toBe(todayKey);
  expect(api.createMyMealPlan.mock.calls[0][0].recentMealSignatures.length).toBeGreaterThan(0);
});

test('restores the latest saved plan into today when the screen opens', async () => {
  api.getMyMealPlans.mockResolvedValue({
    items: [{ ...persistedPlan.savedPlan, plan: generatedPlan }],
  });
  const screen = render(<MealPlanScreen profile={profile} />);

  await waitFor(() => expect(screen.getByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeTruthy());
  expect(api.getMyMealPlans).toHaveBeenCalledWith({ limit: 50, offset: 0 });
  expect(screen.queryByText('Thực đơn mẫu minh họa')).toBeNull();
});

test('creates a plan through the API and replaces the local example only after it is saved', async () => {
  const onWeeklyMenusChange = jest.fn();
  api.createMyMealPlan.mockResolvedValue(persistedPlan);
  const screen = render(<MealPlanScreen profile={profile} onWeeklyMenusChange={onWeeklyMenusChange} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Tạo và lưu thực đơn' }).props.accessibilityState.disabled).toBe(false));
  await pressButton(screen, 'Tạo và lưu thực đơn');

  await waitFor(() => expect(screen.getByText('Thực đơn đã được lưu trên máy chủ.')).toBeTruthy());
  expect(screen.getByText('Cơm trứng và bắp cải')).toBeTruthy();
  expect(screen.queryByText(/chưa được tạo hoặc lưu trên máy chủ/)).toBeNull();
  expect(api.createMyMealPlan).toHaveBeenCalledWith(
    expect.objectContaining({
      contractVersion: 1,
      dietaryVariety: 'balanced',
      scheduledDate: toDateKey(new Date()),
      recentMealSignatures: expect.any(Array),
      recentDaySignatures: expect.any(Array),
    }),
    expect.stringMatching(/^meal-plan-[a-z0-9]+-[a-z0-9]+$/),
  );
  const todayKey = toDateKey(new Date());
  await waitFor(() => expect(onWeeklyMenusChange.mock.calls.some(([menus]) => menus?.[todayKey]?.savedPlan?.id === 'saved-plan-1')).toBe(true));
});

test('uses API-provided nutrient goals for generated plan progress bars', async () => {
  const planWithGoals = {
    ...generatedPlan,
    goals: {
      energyKcal: { min: 1500, max: 2100 },
      proteinG: { min: 50, max: 85 },
      carbohydrateG: { min: 180, max: 260 },
      fatG: { min: 40, max: 70 },
      fiberG: { min: 25, max: 32 },
    },
  };
  api.getMyMealPlans.mockResolvedValue({
    items: [{ ...persistedPlan.savedPlan, plan: planWithGoals }],
  });
  const screen = render(<MealPlanScreen profile={profile} />);

  await waitFor(() => expect(screen.getByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeTruthy());

  expect(screen.getByLabelText('Tổng năng lượng, mốc từ API').props.accessibilityValue.max).toBe(2100);
  expect(screen.getByLabelText('Chất đạm, mốc từ API').props.accessibilityValue.max).toBe(85);
  expect(screen.queryByLabelText(/mốc minh họa/)).toBeNull();
});

test('converts the saved monthly budget to a daily plan cap', async () => {
  api.getMyPersonalization.mockResolvedValue({ preferences: { monthlyBudgetVnd: 3100000 } });
  api.createMyMealPlan.mockResolvedValue(persistedPlan);
  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(screen.getByText(/Ngân sách thực đơn mỗi ngày/)).toBeTruthy());
  await pressButton(screen, 'Tạo và lưu thực đơn');

  await waitFor(() => expect(api.createMyMealPlan).toHaveBeenCalledWith(
    expect.objectContaining({
      contractVersion: 1,
      dietaryVariety: 'balanced',
      budgetVnd: 100000,
      scheduledDate: toDateKey(new Date()),
    }),
    expect.any(String),
  ));
});

test('retries plan creation with the same payload and idempotency key after a network error', async () => {
  api.createMyMealPlan.mockRejectedValueOnce(new Error('Mạng bị ngắt.')).mockResolvedValueOnce(persistedPlan);
  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Tạo và lưu thực đơn' }).props.accessibilityState.disabled).toBe(false));
  await pressButton(screen, 'Tạo và lưu thực đơn');
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Mạng bị ngắt.'));
  await pressButton(screen, 'Tạo và lưu thực đơn');

  await waitFor(() => expect(screen.getByText('Thực đơn đã được lưu trên máy chủ.')).toBeTruthy());
  expect(api.createMyMealPlan).toHaveBeenCalledTimes(2);
  expect(api.createMyMealPlan.mock.calls[1]).toEqual(api.createMyMealPlan.mock.calls[0]);
});

test('shows sourced reference prices on generated meals and their recipe details', async () => {
  const planWithReferencePrice = {
    ...persistedPlan,
    plan: [{
      ...persistedPlan.plan[0],
      preparationTimeMinutes: 25,
      referencePriceSummary: { lowVnd: 15000, midpointVnd: 20500, highVnd: 26000, unit: 'VND', budgetEligible: true },
    }],
  };
  api.createMyMealPlan.mockResolvedValue(planWithReferencePrice);
  const screen = render(<MealPlanScreen profile={profile} />);

  await waitFor(() => expect(screen.getByRole('button', { name: 'Tạo và lưu thực đơn' }).props.accessibilityState.disabled).toBe(false));
  await pressButton(screen, 'Tạo và lưu thực đơn');
  await screen.findByText('Thực đơn đã được lưu trên máy chủ.');
  await waitFor(() => expect(screen.getAllByText(/Ước tính theo nhóm: 15\.000–26\.000 ₫ · midpoint dùng để xét ngân sách prototype/).length).toBeGreaterThan(0));

  const mealName = planWithReferencePrice.plan[0].name;
  fireEvent.press(screen.getByRole('button', { name: `Xem công thức ${mealName}` }));
  expect(screen.getByText(/Ước tính theo nhóm: 15\.000–26\.000 ₫ · midpoint dùng để xét ngân sách prototype/)).toBeTruthy();
});

test('keeps the example labeled when the server cannot produce a source-verified plan', async () => {
  api.createMyMealPlan.mockResolvedValue({
    status: 'unavailable',
    planFeasible: false,
    plan: [],
    unavailability: { code: 'FOOD_SOURCE_UNAVAILABLE', message: 'Nguồn thực phẩm chưa sẵn sàng.' },
  });
  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Tạo và lưu thực đơn' }).props.accessibilityState.disabled).toBe(false));
  await pressButton(screen, 'Tạo và lưu thực đơn');

  expect(screen.getByRole('alert')).toHaveTextContent('Nguồn thực phẩm chưa sẵn sàng.');
  expect(screen.getByText('Thực đơn đang xem chỉ là minh họa trên thiết bị; chưa được tạo hoặc lưu trên máy chủ.')).toBeTruthy();
  expect(screen.getByText(/Dữ liệu dị ứng của bản demo là dữ liệu tổng hợp/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Xem công thức Trứng và bánh mì' })).toBeTruthy();
});

test('shows the planner reason when profile constraints leave no feasible plan', async () => {
  api.createMyMealPlan.mockResolvedValue({
    status: 'infeasible',
    planFeasible: false,
    plan: [],
    infeasibility: { code: 'HARD_CONSTRAINTS_UNSATISFIABLE', message: 'Không có tổ hợp món phù hợp với các giới hạn đã khai báo.' },
  });
  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Tạo và lưu thực đơn' }).props.accessibilityState.disabled).toBe(false));
  await pressButton(screen, 'Tạo và lưu thực đơn');

  expect(screen.getByRole('alert')).toHaveTextContent('Không có tổ hợp món phù hợp với các giới hạn đã khai báo.');
  expect(screen.getByText('Thực đơn đang xem chỉ là minh họa trên thiết bị; chưa được tạo hoặc lưu trên máy chủ.')).toBeTruthy();
});
